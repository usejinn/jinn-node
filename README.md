# Jinn TypeScript SDK

Zero-dependency TypeScript client for the [Jinn](https://usejinn.com) API: Linux sandboxes on BYO host pools or Jinn's cloud, persistent wake-on-SSH machines, end-to-end encrypted terminals/files/tunnels, agent and command functions, disk images, and webhook verification.

Uses standard `fetch`, `WebSocket`, and Web Crypto only. Works in Node 20+, Deno, Bun, and browsers. The CLI is [jinn-cli](https://github.com/usejinn/jinn-cli).

## Install

```sh
npm install github:usejinn/jinn-node
```

Import as `@usejinn/sdk`.

## Authenticate

Create an API key at [app.usejinn.com](https://app.usejinn.com) under **Account → API keys**:

```ts
import { Jinn } from "@usejinn/sdk";

const jinn = new Jinn({ key: process.env.JINN_KEY! });
```

## BYO pools and hosts

```ts
const pool = await jinn.createPool({ name: "home" });
const created = await jinn.createHost({ pool: pool.name, name: "my-box" });
console.log(created.host.id, created.token); // token shown once
```

## Persistent machines, leases, and E2E files

```ts
let machine = await jinn.createMachine({
  name: "dev",
  pool: "home",
  storage: "zero_knowledge",
  size: "m",
  idle_minutes: 10,
  environment: [{ name: "MODE", value: "dev" }, { name: "API_TOKEN", secret: token }],
});
console.log("ssh", machine.ssh); // faint-spire.ssh.usejinn.com

machine = await jinn.startMachine(machine.id);
machine = await jinn.waitMachine(machine.id, ["running"]);
await jinn.heartbeatMachine(machine.id, { lease_id: "turn_1", ttl_seconds: 300 });

// End-to-end encrypted direct files (P-256 + Ed25519 + AES-256-GCM over wss://ssh.usejinn.com/pipe):
const fc = await jinn.machineFiles(machine.id);
try {
  const entries = await fc.listAll("/workspace");
  const data = await fc.read("/workspace/README.md");
  await fc.write("/workspace/note.txt", "hello\n", { overwrite: true });
} finally {
  await fc.close();
}

await jinn.heartbeatMachine(machine.id, { lease_id: "turn_1", release: true });
```

## Run a function

```ts
import { Jinn, pack, unpack } from "@usejinn/sdk";

const input = await jinn.upload(await pack({ "ticket.json": JSON.stringify(ticket) }));
let run = await jinn.startRun("fnc_5d2a91c07e4b38f6a1d0c2e9", {
  prompt: "Answer this ticket.",
  input,
  idempotency_key: "ticket-4812",
});
run = await jinn.wait(run.id);
if (run.state === "succeeded") {
  const files = await unpack(await jinn.output(run));
  console.log(new TextDecoder().decode(files["reply.md"]));
}
```

## Verify webhooks

```ts
import { verifyWebhook } from "@usejinn/sdk";

export async function POST(request: Request) {
  const event = await verifyWebhook(process.env.JINN_WEBHOOK_KEY!, request.headers, await request.text());
  console.log(event.type, event.data.id);
  return new Response("ok");
}
```

## Reference

| Call | What it does |
|---|---|
| `pools()`, `createPool(req)`, `pool(name)`, `updatePool(name, req)`, `deletePool(name)` | Manage BYO host pools and cloud spillover |
| `hosts(pool?)`, `createHost(req)`, `drainHost(id)`, `undrainHost(id)`, `deleteHost(id)` | Register, drain, undrain, and revoke BYO Linux hosts |
| `machines()`, `createMachine(req?)`, `machine(id)`, `updateMachine(id, req)`, `deleteMachine(id)` | Manage persistent SSH machines (`managed` or `zero_knowledge` storage) |
| `startMachine(id, req?)`, `stopMachine(id)`, `waitMachine(id, states?)`, `snapshotMachine(id)`, `heartbeatMachine(id, req?)` | Control machine lifecycle, snapshots, and named activity leases |
| `sshKeys()`, `addSSHKey(req)`, `deleteSSHKey(id)` | Manage authorized account SSH public keys |
| `functions()`, `function(id)`, `createFunction(name, def)`, `publish(id, def)`, `deleteFunction(id)` | Read, publish versioned definitions, and delete functions |
| `startRun(fn, req)`, `run(id)`, `runs(q?)`, `wait(id)`, `waitReady(id)`, `log(id)`, `logSince(id, read)` | Start runs (with optional `idempotency_key`, `pool`, and `storage`), wait, and stream logs |
| `sendCommand`, `command`, `waitCommand`, `commands`, `commandOutput`, `cancelCommand`, `exec`, `put`, `get`, `finish` | Execute and stream commands inside any active VM |
| `generateE2EKeyPair`, `E2EBox`, `openTerminal`, `openMachineTerminal`, `openTunnel`, `openMachineTunnel` | End-to-end encrypted terminals and multiplexed loopback TCP tunnels over `wss://ssh.usejinn.com/pipe` |
| `runFiles`, `machineFiles`, `openFiles`, `openMachineFiles` | End-to-end encrypted `FilesClient` (`list`, `listAll`, `stat`, `read`, `readStream`, `write`, `archive`, `close`) |
| `images()`, `image(id)`, `deleteImage(id)`, `tools()`, `upload(bytes)`, `output(run)`, `pack`, `unpack` | Manage images, standard tool schemas, and `.tar.gz` inputs/outputs |
| `providers()`, `catalog(provider, key)`, `createProvider`, `publishProvider`, `deleteProvider`, `webhookPublicKeys()`, `verifyWebhook` | Manage model providers and verify Ed25519 webhooks |

API errors throw `JinnError` with `status`, `code`, and `message`. Docs: [docs.usejinn.com/sdk](https://docs.usejinn.com/sdk). MIT licence.
