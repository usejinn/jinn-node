import { test } from "node:test";
import assert from "node:assert/strict";
import { pack, unpack, verifyWebhook } from "../dist/index.js";
import { gunzipSync } from "node:zlib";

test("pack and unpack round-trip through a real .tar.gz", async () => {
  const packed = await pack({ "a.txt": "hello", "deep/b.bin": new Uint8Array([1, 2, 3]) });
  assert.equal(gunzipSync(packed).subarray(257, 262).toString(), "ustar");
  const files = await unpack(packed);
  assert.equal(new TextDecoder().decode(files["a.txt"]), "hello");
  assert.deepEqual([...files["deep/b.bin"]], [1, 2, 3]);
});

test("verifyWebhook accepts its key's signature and refuses another's", async () => {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const pub = "whpk_" + btoa(String.fromCharCode(...raw));
  const body = JSON.stringify({ id: "evt_1", type: "run.succeeded", created: "2026-10-06T00:00:00Z", data: { id: "run_1" } });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, new TextEncoder().encode(`evt_1.${ts}.${body}`)));
  const headers = { "webhook-id": "evt_1", "webhook-timestamp": ts, "webhook-signature": "v1a," + btoa(String.fromCharCode(...sig)) };
  assert.equal((await verifyWebhook(pub, headers, body)).data.id, "run_1");
  await assert.rejects(verifyWebhook(pub, headers, body.replace("run_1", "run_2")));
});

test("exec sends a bash command and long-polls its result", async () => {
  const { Jinn } = await import("../dist/index.js");
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "POST" && u.pathname === "/v1/runs/run_1/commands") {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "cmd_1", state: "queued" }));
    }
    if (u.pathname === "/v1/runs/run_1/commands/cmd_1" && u.searchParams.get("wait") === "25") {
      return new Response(JSON.stringify({ id: "cmd_1", state: "succeeded", result: { exit_code: 0, output: "ok", output_bytes: 2 } }));
    }
    return new Response(JSON.stringify({ code: "not_found", error: "no" }), { status: 404 });
  };
  try {
    const jinn = new Jinn({ key: "k", baseURL: "https://api.test" });
    const res = await jinn.exec("run_1", { command: "make", env: { CI: "1" } });
    assert.equal(res.output, "ok");
    assert.deepEqual(sent[0], { kind: "bash", arguments: { command: "make", env: { CI: "1" } } });
    await assert.rejects(jinn.run("run_x"), (e) => e.code === "not_found");
  } finally {
    globalThis.fetch = real;
  }
});

test("startRun sends idempotency_key as the Idempotency-Key header, not in the body", async () => {
  const { Jinn } = await import("../dist/index.js");
  const seen = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ key: init.headers["Idempotency-Key"], body: init.body });
    return new Response(JSON.stringify({ id: "run_1", state: "queued" }), { status: 201 });
  };
  try {
    const jinn = new Jinn({ key: "jinn_test", baseURL: "https://api.test" });
    await jinn.startRun("fnc_1", { prompt: "x", idempotency_key: "evt_1" });
    await jinn.startRun("fnc_1", { prompt: "x" });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(seen[0].key, "evt_1");
  assert.deepEqual(JSON.parse(seen[0].body), { prompt: "x" });
  assert.equal(seen[1].key, undefined);
});

test("logSince reads each part once, eight at a time, wherever a new part is listed", async () => {
  const { Jinn } = await import("../dist/index.js");
  const real = globalThis.fetch;
  let listed = ["0001-host", "0003-agent"], open = 0, most = 0;
  const reads = {};
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname === "/v1/runs/run_1/log") {
      return new Response(JSON.stringify({ parts: listed.map((p) => `https://s3.test/log/${p}.ndjson?X-Amz-Signature=${Math.random()}`) }));
    }
    const name = u.pathname.replace(/^\/log\/|\.ndjson$/g, "");
    reads[name] = (reads[name] || 0) + 1;
    most = Math.max(most, ++open);
    await new Promise((r) => setTimeout(r, 5));
    open--;
    return new Response(JSON.stringify({ at: "2026-10-26T13:00:0" + name.slice(3, 4) + "Z", kind: name }) + "\n");
  };
  try {
    const jinn = new Jinn({ key: "k", baseURL: "https://api.test" });
    const read = new Set();
    assert.deepEqual((await jinn.logSince("run_1", read)).map((e) => e.kind), ["0001-host", "0003-agent"]);
    listed = ["0001-host", "0002-host", "0003-agent", "0004-agent"];
    assert.deepEqual((await jinn.logSince("run_1", read)).map((e) => e.kind), ["0002-host", "0004-agent"]);
    assert.ok(Object.values(reads).every((n) => n === 1), JSON.stringify(reads));
    listed = Array.from({ length: 40 }, (_, i) => String(1000 + i).padStart(4, "0") + "-agent");
    await jinn.log("run_1");
    assert.equal(most, 8);
  } finally {
    globalThis.fetch = real;
  }
});

test("FilesClient lists, reads ranges, writes with pipe-drop reconnect, archives, and closes", async () => {
  const { Jinn, FILE_FRAME_REQ, FILE_FRAME_RESP, FILE_FRAME_DATA, FILE_DATA_FLAG_EOF } = await import("../dist/index.js");
  const realFetch = globalThis.fetch;
  const realWS = globalThis.WebSocket;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  // Generate an Ed25519 VM host key pair in WebCrypto and format as OpenSSH ssh-ed25519.
  const hostKP = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const hostRaw = new Uint8Array(await crypto.subtle.exportKey("raw", hostKP.publicKey));
  const blob = new Uint8Array(4 + 11 + 4 + 32);
  const bdv = new DataView(blob.buffer);
  bdv.setUint32(0, 11);
  blob.set(enc.encode("ssh-ed25519"), 4);
  bdv.setUint32(15, 32);
  blob.set(hostRaw, 19);
  const hostPubStr = "ssh-ed25519 " + Buffer.from(blob).toString("base64");

  const runID = "run_0123456789abcdef01234567";
  let sessions = 0, dropNext = false;
  const tickets = new Map();
  const files = new Map([["/workspace/empty.txt", new Uint8Array()]]);

  // In-memory fake WebSocket speaking the real guest-side E2E protocol.
  class FakeE2EWebSocket extends EventTarget {
    constructor(url) {
      super();
      this.binaryType = "arraybuffer";
      this.closed = false;
      this._init(new URL(url));
    }
    async _init(u) {
      const tkt = u.searchParams.get("ticket");
      const clientPubRaw = Uint8Array.from(Buffer.from(tickets.get(tkt), "base64url"));
      const guestKP = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
      const guestPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", guestKP.publicKey));
      const zero = new Uint8Array([0]);
      const parts = [enc.encode("jinn-e2e-v1"), zero, enc.encode("files"), zero, enc.encode(runID), zero, enc.encode(tkt), zero, clientPubRaw, guestPubRaw];
      const transcript = Buffer.concat(parts);
      const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, hostKP.privateKey, transcript));
      const hello = Buffer.concat([guestPubRaw, sig]);

      const clientPub = await crypto.subtle.importKey("raw", clientPubRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
      const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: clientPub }, guestKP.privateKey, 256);
      const salt = new Uint8Array(await crypto.subtle.digest("SHA-256", transcript));
      const ikm = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]);
      const km = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("jinn-e2e-v1 keys") }, ikm, 512));
      this.recvKey = await crypto.subtle.importKey("raw", km.subarray(0, 32), { name: "AES-GCM" }, false, ["decrypt"]);
      this.sendKey = await crypto.subtle.importKey("raw", km.subarray(32, 64), { name: "AES-GCM" }, false, ["encrypt"]);
      this.recvSeq = 0n;
      this.sendSeq = 0n;
      this.pendingWrites = new Map();
      this._queue = Promise.resolve();
      this.dispatchEvent(new MessageEvent("message", { data: hello.buffer.slice(hello.byteOffset, hello.byteOffset + hello.byteLength) }));
    }
    async _emit(kind, reqID, body) {
      const plain = new Uint8Array(4 + body.byteLength);
      new DataView(plain.buffer).setUint32(0, reqID);
      plain.set(body, 4);
      const seq = this.sendSeq++;
      const aad = new Uint8Array(9);
      aad[0] = kind;
      new DataView(aad.buffer).setBigUint64(1, seq);
      const iv = new Uint8Array(12);
      new DataView(iv.buffer).setBigUint64(4, seq);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, this.sendKey, plain));
      const wire = Buffer.concat([aad, ct]);
      this.dispatchEvent(new MessageEvent("message", { data: wire.buffer.slice(wire.byteOffset, wire.byteOffset + wire.byteLength) }));
    }
    send(wire) {
      this._queue = this._queue.then(async () => {
        if (this.closed) return;
        const buf = new Uint8Array(wire);
        const kind = buf[0];
        const seq = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getBigUint64(1);
        assert.equal(seq, this.recvSeq++);
        const iv = new Uint8Array(12);
        new DataView(iv.buffer).setBigUint64(4, seq);
        const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: buf.subarray(0, 9) }, this.recvKey, buf.subarray(9)));
        const reqID = new DataView(pt.buffer, pt.byteOffset, pt.byteLength).getUint32(0);
        const body = pt.subarray(4);
        if (kind === FILE_FRAME_REQ) {
          if (dropNext) {
            dropNext = false;
            this.closed = true;
            this.dispatchEvent(new Event("close"));
            return;
          }
          const req = JSON.parse(dec.decode(body));
          if (req.op === "list") {
            const resp = req.cursor ? { ok: true, entries: [{ name: "b.txt", type: "file", size: 2 }] }
              : { ok: true, entries: [{ name: "a.txt", type: "file", size: 1 }], next_cursor: "p2" };
            await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify(resp)));
          } else if (req.op === "read") {
            const data = files.get(req.path);
            if (!data) {
              await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify({ status: 404, code: "not_found", error: "missing" })));
              return;
            }
            const off = req.offset || 0;
            const len = req.length || 0;
            if (len > 0 && data.byteLength === 0) {
              await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify({ status: 416, code: "range_not_satisfiable", error: "eof" })));
              return;
            }
            const end = len > 0 ? Math.min(off + len, data.byteLength) : data.byteLength;
            await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify({ ok: true, size: data.byteLength })));
            await this._emit(FILE_FRAME_DATA, reqID, Buffer.concat([new Uint8Array([FILE_DATA_FLAG_EOF]), data.subarray(off, end)]));
          } else if (req.op === "write") {
            if (files.has(req.path) && !req.overwrite) {
              await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify({ status: 409, code: "already_exists", error: "exists" })));
              return;
            }
            this.pendingWrites.set(reqID, { path: req.path, chunks: [] });
          } else if (req.op === "archive") {
            await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify({ ok: true, content_type: "application/zip" })));
            await this._emit(FILE_FRAME_DATA, reqID, Buffer.concat([new Uint8Array([FILE_DATA_FLAG_EOF]), new Uint8Array([0x50, 0x4b, 0x05, 0x06])]));
          }
        } else if (kind === FILE_FRAME_DATA) {
          const pw = this.pendingWrites.get(reqID);
          if (!pw) return;
          pw.chunks.push(body.subarray(1));
          if (body[0] & FILE_DATA_FLAG_EOF) {
            this.pendingWrites.delete(reqID);
            const full = Uint8Array.from(Buffer.concat(pw.chunks));
            files.set(pw.path, full);
            await this._emit(FILE_FRAME_RESP, reqID, enc.encode(JSON.stringify({ ok: true, path: pw.path, bytes: full.byteLength })));
          }
        }
      });
    }
    close() {
      this.closed = true;
    }
  }

  globalThis.WebSocket = FakeE2EWebSocket;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    if (method === "POST" && u.pathname === "/v1/machines/mch_1/files") {
      const body = JSON.parse(init.body);
      const tkt = `tkt_${String(++sessions).padStart(24, "0")}`;
      tickets.set(tkt, body.client_pubkey);
      return new Response(JSON.stringify({ ticket: tkt, relay_url: "wss://relay.test/pipe", host_pubkey: hostPubStr, run: runID }), { status: 201 });
    }
    if (method === "POST" && u.pathname === "/v1/catalog") {
      return new Response(JSON.stringify({ models: [{ id: "gpt-5", name: "GPT-5" }] }));
    }
    if (method === "GET" && u.pathname === "/v1/webhooks/public-key") {
      return new Response(JSON.stringify({ keys: ["whpk_test"] }));
    }
    if (method === "GET" && u.pathname === "/v1/machines/mch_1") {
      return new Response(JSON.stringify({ id: "mch_1", state: "running" }));
    }
    return new Response("not found", { status: 404 });
  };
  try {
    const jinn = new Jinn({ key: "k", baseURL: "https://api.test" });
    const fc = await jinn.machineFiles("mch_1", { user: "jinn" });
    const all = await fc.listAll("/workspace");
    assert.deepEqual(all.map((e) => e.name), ["a.txt", "b.txt"]);
    assert.equal((await fc.read("/workspace/empty.txt", { length: 1024 })).byteLength, 0);
    await fc.write("/workspace/note.txt", "hello world");
    await assert.rejects(fc.write("/workspace/note.txt", "dup"), (e) => e.code === "already_exists");
    dropNext = true;
    await fc.write("/workspace/note.txt", "rewound payload", { overwrite: true });
    assert.equal(sessions, 2);
    assert.equal(new TextDecoder().decode(await fc.read("/workspace/note.txt", { offset: 8, length: 7 })), "payload");
    assert.equal((await fc.archive("/workspace", ["note.txt"])).byteLength, 4);
    await fc.close();

    assert.deepEqual((await jinn.catalog("openai", "sk-x")).map((m) => m.id), ["gpt-5"]);
    assert.deepEqual(await jinn.webhookPublicKeys(), ["whpk_test"]);
    assert.equal((await jinn.waitMachine("mch_1", ["running"])).state, "running");
  } finally {
    globalThis.fetch = realFetch;
    globalThis.WebSocket = realWS;
  }
});
