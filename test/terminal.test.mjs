import test from "node:test";
import assert from "node:assert/strict";
import {
  TERMINAL_INPUT,
  TERMINAL_OUTPUT,
  decodeTunnelPayload,
  encodeResizePayload,
  encodeTunnelOpenPayload,
  encodeTunnelPayload,
  finishE2EHandshake,
  generateE2EKeyPair,
  pipeURL,
  terminalURL,
  tunnelURL,
} from "../dist/index.js";

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function bytesToHex(b) {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

test("E2E handshake and AES-256-GCM match Go deterministic vector byte-for-byte", async () => {
  const cPubB64 = "BAIX5hfwtkQ5KCePlpmeaaI6TywVK99tbN9m5bgCgtTtGUp968uXcS0t2jyoWqh2Wlb0X8dYWZZS8ol8ZTBuV5Q";
  const hostPubOpenSSH = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBfLefsrQSDysexl5BmNbgiyjoE/6wHkpACDm4XhgIDO";
  const helloHex = "04d65a93977caa3d1b081852ff57a79e465f1660577304baead505dd3a48589cf350185e895372df6221ea3a137557e473fddb6755f05bd507c3c533fce9c912857b15851065fcc55cf92000c7cbea9b7a8806f814d5a4143c72efcb1b80ee0e696723637b7ace41a52dfe9407d9fe8bb8fb11b27e382466206721e815445dad0d";
  const wantC2GHex = "010000000000000000570dc11de5519f647e383aa6299ca60b750ca8351c";
  const g2cHex = "0200000000000000000bb4822583067051e9d70c7bbb9148cf5e538fe242";

  const cPubRaw = Uint8Array.from(Buffer.from(cPubB64, "base64url"));
  const cPriv = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: Buffer.from(cPubRaw.subarray(1, 33)).toString("base64url"),
      y: Buffer.from(cPubRaw.subarray(33, 65)).toString("base64url"),
      d: Buffer.from(new Uint8Array(32).fill(0x11)).toString("base64url"),
    },
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  const kp = { privateKey: cPriv, publicKeyRaw: cPubRaw, publicKeyB64: cPubB64 };
  const ch = await finishE2EHandshake(
    kp,
    hostPubOpenSSH,
    "terminal",
    "run_0123456789abcdef01234567",
    "tkt_0123456789abcdef01234567",
    hexToBytes(helloHex),
  );
  assert.equal(bytesToHex(await ch.seal(TERMINAL_INPUT, new TextEncoder().encode("hello"))), wantC2GHex);
  const opened = await ch.open(hexToBytes(g2cHex));
  assert.equal(opened.kind, TERMINAL_OUTPUT);
  assert.equal(new TextDecoder().decode(opened.data), "world");

  const fresh = await generateE2EKeyPair();
  assert.equal(fresh.publicKeyRaw.byteLength, 65);
});

test("pipeURL, resize payload, and tunnel payload helpers", () => {
  const tkt = { ticket: "tkt_abc", relay_url: "wss://ssh.usejinn.com/pipe", host_pubkey: "ssh-ed25519 AAAA", run: "run_1" };
  assert.equal(pipeURL(tkt), "wss://ssh.usejinn.com/pipe?ticket=tkt_abc");
  assert.equal(terminalURL(tkt), "wss://ssh.usejinn.com/pipe?ticket=tkt_abc");
  assert.equal(tunnelURL(tkt), "wss://ssh.usejinn.com/pipe?ticket=tkt_abc");

  const resize = encodeResizePayload(40, 120);
  assert.equal(resize.byteLength, 4);
  const view = new DataView(resize.buffer);
  assert.equal(view.getUint16(0), 40);
  assert.equal(view.getUint16(2), 120);

  const open = encodeTunnelOpenPayload(7, 3000);
  const odec = decodeTunnelPayload(open);
  assert.equal(odec.streamID, 7);
  assert.equal(new DataView(odec.data.buffer, odec.data.byteOffset).getUint16(0), 3000);

  const data = encodeTunnelPayload(9, new TextEncoder().encode("ok"));
  const ddec = decodeTunnelPayload(data);
  assert.equal(ddec.streamID, 9);
  assert.equal(new TextDecoder().decode(ddec.data), "ok");
  assert.throws(() => decodeTunnelPayload(new Uint8Array([1, 2, 3])));
});
