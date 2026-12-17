# Jinn TypeScript SDK

The TypeScript client for the [Jinn](https://usejinn.com) API. A Jinn function says what a run is: the disk it boots, its setup, its size and, if you want one, an agent. A run with an agent takes a prompt and a folder and gives back the files you asked for. A run without one is a VM you drive with commands, and it can save its disk as an image for the next run.

It uses `fetch` and Web Crypto only. It runs in Node 20 and later, Deno, Bun and browsers, and has no dependencies. The command-line tool is [jinn-cli](https://github.com/usejinn/jinn-cli).

## Install

```sh
npm install github:usejinn/jinn-node
```

The package will also be on npm as `@usejinn/sdk`. Either way, you import it as `@usejinn/sdk`.

## Authenticate

An account owner makes an API key at [app.usejinn.com](https://app.usejinn.com) under **Account**:

```ts
import { Jinn } from "@usejinn/sdk";

const jinn = new Jinn({ key: process.env.JINN_KEY! });
```

## Run a function

```ts
import { Jinn, pack, unpack } from "@usejinn/sdk";

// Pack the input folder as a .tar.gz. It arrives in the run as /workspace/in.
const input = await jinn.upload(await pack({ "ticket.json": JSON.stringify(ticket) }));

let run = await jinn.startRun("fnc_5d2a91c07e4b38f6a1d0c2e9", {
  prompt: "Answer this ticket.",
  input,
  external_reference: "ticket-4812",
});

run = await jinn.wait(run.id); // reads the run every 5 seconds

if (run.state === "succeeded") {
  const files = await unpack(await jinn.output(run)); // checks the SHA-256
  console.log(new TextDecoder().decode(files["reply.md"]));
} else {
  console.error(run.failure, run.detail);
}
```

## Drive a run yourself

A function without an agent is a VM you act on with commands. Commands run side by side; each waits for the VM's setup.

```ts
const run = await jinn.startRun("fnc_…", { image: "img_…" }); // boot an image a run saved
const res = await jinn.exec(run.id, { command: "npm test", workdir: "/workspace/app" });
console.log(res.exit_code, res.output);

await jinn.put(run.id, new TextEncoder().encode("{}"), "/workspace/app/fixture.json");
const { data } = await jinn.get(run.id, "/workspace/app/coverage"); // a folder comes as a .tar.gz

// Succeeded: /workspace/out is delivered and, if the function saves its
// disk, the run's output names the new image.
await jinn.finish(run.id, { state: "succeeded" });
```

`openTerminal(run, req?)` and `openMachineTerminal(machine, req?)` request a single-use 60-second WebSocket terminal ticket (default user `jinn`; pass `{ user }` to override): connect a WebSocket to `terminalURL(ticket, rows, cols)` and use `encodeTerminalFrame`, `encodeResizeFrame`, and `decodeTerminalFrame` (docs: Commands, Open a terminal).

## Persistent SSH machines

```ts
await jinn.addSSHKey({ name: "laptop", public_key: pubKey });
const machine = await jinn.createMachine({ name: "dev", size: "m", idle_minutes: 10 });
console.log("ssh", machine.ssh);
```

`tools()` returns the standard tools' schemas, as Jinn's agent shows them to its model. A loop of your own can show its model the same tools and send each call as the command of the same kind.

## Get the result by webhook

Start the run with a `webhook` address. Jinn posts its events there: `run.running`, `run.maintenance`, `run.succeeded`, `run.failed` and `command.finished`. Check the signature with your account's public key (`whpk_…`, in the console):

```ts
import { verifyWebhook } from "@usejinn/sdk";

export async function POST(request: Request) {
  const body = await request.text();
  const event = await verifyWebhook(process.env.JINN_WEBHOOK_KEY!, request.headers, body); // throws if it does not match
  console.log(event.type, event.data.id); // run.succeeded run_… (command.finished: cmd_…)
  return new Response("ok");
}
```

## Reference

| Call | What it does |
|---|---|
| `startRun(fn, { prompt?, image?, environment?, input?, version?, webhook?, external_reference?, idempotency_key? })` | Start a run. Each call is a new run, unless it repeats `idempotency_key` (sent as the `Idempotency-Key` header): then it returns the first run. |
| `run(id)` / `wait(id)` / `waitReady(id)` | Read a run; read it until it ends, or until its setup has finished. |
| `sendCommand(run, kind, args)` | Send a command: `bash`, `read`, `write`, `edit`, `list`, `put`, `get` or `finish`. |
| `command(run, id, wait?)` / `waitCommand(run, id)` | Read a command; read it until it ends. |
| `commands(run, since?, wait?)` | The run's commands that changed after a sequence. |
| `commandOutput(run, id, after?, wait?)` | What a bash command has written so far. |
| `cancelCommand(run, id)` | Cancel a command. |
| `exec`, `put`, `get`, `finish` | Send a command of that kind and wait for its result. |
| `openTerminal(run, req?)` / `openMachineTerminal(machine, req?)` | Request a single-use 60-second WebSocket terminal ticket (`terminalURL`, `encodeTerminalFrame`, `encodeResizeFrame`, `decodeTerminalFrame`). |
| `runFiles(run, req?)` / `machineFiles(machine, req?)` / `openFiles*` / `openMachineFiles*` | Open a direct SFTP-backed `FilesClient` (`list`, `listAll`, `read`, `readStream`, `write`, `archive`, `close`) or mint a single-use files ticket for `ssh.usejinn.com/files`. |
| `machines()`, `createMachine(req?)`, `machine(id)`, `updateMachine(id, req)`, `deleteMachine(id)` | Manage persistent SSH machines (`setup`, `environment`, `webhook`, `external_reference`, `timeout_minutes`). |
| `startMachine(id, req?)`, `stopMachine(id)`, `waitMachine(id, states?)`, `snapshotMachine(id)` | Start (with optional per-wake `environment`, `webhook`, `external_reference`), stop, wait for a target state, and snapshot machines. |
| `heartbeatMachine(id, req?)` | Acquire, extend or release an activity lease (`lease_id`, `ttl_seconds`, `release`) on a running machine. |
| `sshKeys()`, `addSSHKey(req)`, `deleteSSHKey(id)` | Manage authorised account SSH public keys. |
| `images()`, `image(id)`, `deleteImage(id)` | The account's images and Jinn's bases. |
| `tools()` | The standard tools' schemas. |
| `runs({ function?, state?, before? })` | List runs, newest first, a page at a time. |
| `log(id)` | The run's log so far: setup, commands, the agent's messages and tool calls. |
| `logSince(id, read)` | The events of the log's parts that the set `read` does not name yet; it adds them to `read`. Keep `read` to follow a run and read each part once. |
| `upload(bytes)` / `pack(files)` | Upload a file, or an input folder as one `.tar.gz`. Returns a `file_…` id. |
| `output(run)` / `unpack(bytes)` | Download a succeeded run's output `.tar.gz` and read its files. |
| `functions()`, `function(id)`, `createFunction(name, def)`, `publish(id, def)`, `deleteFunction(id)` | Read, publish and delete functions. Each publish is a new version. |
| `providers()`, `catalog(provider, key)`, `createProvider(…)`, `publishProvider(…)`, `deleteProvider(id)` | List vendor models, and manage model providers and their keys. |
| `webhookPublicKeys()` / `verifyWebhook(publicKey, headers, body)` | Read the account's webhook signing key(s) and check a webhook's signature. |

A refused request throws a `JinnError` with the HTTP `status`, a stable `code` and the API's message. Switch on `code`: for example `no_credit`, `suspended` or `not_found`. The [API docs](https://docs.usejinn.com/api#errors) list every code.

## Links

- [Docs](https://docs.usejinn.com): functions, runs, commands, images, webhooks and examples.
- [API](https://docs.usejinn.com/api) and [OpenAPI](https://docs.usejinn.com/openapi.json).
- Licence: MIT.

This repository is published from Jinn's main source. Open issues here.
