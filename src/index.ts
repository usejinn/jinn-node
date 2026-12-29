// @usejinn/sdk: the TypeScript client for Jinn's API (https://api.usejinn.com/v1).
// It uses fetch and Web Crypto only, so it runs in Node 20+, Deno, Bun and browsers.
//
// A function with an agent takes a prompt and returns a folder:
//
//   const jinn = new Jinn({ key: process.env.JINN_KEY! });
//   const input = await jinn.upload(await pack({ "ticket.json": JSON.stringify(ticket) }));
//   let run = await jinn.startRun("fnc_…", { prompt: "Answer this ticket.", input });
//   run = await jinn.wait(run.id);
//   const files = await unpack(await jinn.output(run)); // { "reply.md": Uint8Array, … }
//
// A function without one is a VM you drive with commands:
//
//   const run = await jinn.startRun("fnc_…", {});
//   const res = await jinn.exec(run.id, { command: "npm test" });
//   await jinn.finish(run.id, { state: "succeeded" });

export const DEFAULT_BASE_URL = "https://api.usejinn.com";

/** max_bytes left out is the limit. */
export interface ManifestEntry { path: string; description?: string; max_bytes?: number }
export interface CustomTool {
  name: string; description: string; parameters: Record<string, unknown>; url: string;
  /** Sent once; later versions send the secret_id Jinn returned. */
  secret?: string; secret_id?: string; /** 30 if left out. */ timeout_seconds?: number;
}
export interface EnvVar { name: string; value?: string; secret?: string; secret_id?: string }
export type Size = "s" | "m" | "l" | "xl";
export type StandardTool = "bash" | "read" | "write" | "edit" | "screenshot" | "web_search";
/** Jinn's agent: a model with tools, working until it calls complete (the run succeeds) or give_up (it fails). */
export interface Agent {
  /** openai (its latest version), openai@3, prv_…@3 or prv_…@latest. Publishing stores a name as the id. Left out: the account's only provider. */
  provider?: string;
  system_prompt: string;
  /** Left out: all of them. [] is none. complete and give_up are always there. */
  tools?: StandardTool[];
  custom_tools?: CustomTool[];
}
/**
 * A function's definition. Every field is optional; publishing fills in what
 * is left out, and the version stores it: image the newest base, size "m",
 * lists empty, no timeout. A definition with an agent is agentic: its runs
 * take a prompt.
 */
export interface Definition {
  /** The disk a run boots: an img_… or a base's name (images()). */
  image?: string;
  /** Run as root at the start of every run, each in bash -euo pipefail -c. They must be safe to repeat. */
  setup?: string[];
  environment?: EnvVar[];
  size?: Size;
  /** 1 to 1440, setup included. Left out: none. */
  timeout_minutes?: number;
  input_manifest?: ManifestEntry[];
  /** What /workspace/out must hold when the run finishes succeeded. */
  output_manifest?: ManifestEntry[];
  /** Save the run's disk as an image when it succeeds, and when Jinn stops it. */
  output_image?: boolean;
  /** Optional BYO host pool name; omit for Jinn-managed compute. */
  pool?: string;
  agent?: Agent;
  /** What the caller calls this published version. */
  external_reference?: string;
}
/** A published version: every default filled in. */
export interface Version extends Definition {
  image: string; size: Size;
  function: string; version: number; external_reference?: string; created_at: string; created_by: string;
}
export interface FunctionHead { id: string; name: string; latest: number; updated_at: string }
export interface FunctionSummary extends FunctionHead { definition: Version; last: Run | null }

export type Failure = "input" | "incomplete" | "timeout" | "provider" | "infrastructure" | "setup" | "suspended" | "credit" | "maintenance";
export interface Run {
  id: string; account: string; function?: string; version?: number; machine?: string;
  /** The disk the run booted. */
  image: string; size: Size; agent: boolean; provider?: string;
  prompt?: string; input?: string; webhook?: string; external_reference?: string; pool?: string;
  state: "queued" | "running" | "succeeded" | "failed";
  created_at: string; created_by: string; started_at?: string; ready_at?: string; finishing_at?: string; ended_at?: string;
  failure?: Failure; detail?: string; message?: string;
  /** What the run returned: its output folder as one .tar.gz (url works for 15 minutes), and the image it saved. */
  output?: { sha256?: string; bytes?: number; file_count?: number; url?: string; files?: { path: string; bytes: number; dir?: boolean }[]; image?: string };
  usage?: {
    compute: { size: Size; seconds: number; bytes_in: number; bytes_out: number };
    model: { calls: number; input_tokens: number; cache_read_tokens: number; cache_write_tokens: number; output_tokens: number; web_searches: number };
  };
  /** Counts the run's changes, its commands' included. */
  sequence: number;
  /** When Jinn will end the run to replace its host. */
  maintenance_at?: string;
}
export interface RunRequest {
  version?: number;
  /** Required for a function with an agent; refused for one without. */
  prompt?: string;
  /** The disk to boot instead of the function's. */
  image?: string;
  /** Optional BYO host pool name overriding the function's pool. */
  pool?: string;
  /** Added to the function's variables; a name the function has takes this value. */
  environment?: EnvVar[];
  input?: string; webhook?: string; external_reference?: string;
  /** Sent as the Idempotency-Key header, not in the body: a start of the same function with the same key in the last 24 hours returns that run instead of a new one. */
  idempotency_key?: string;
}
export interface Model { provider: "openai" | "anthropic" | "xai"; model: string; reasoning_effort?: string; compact_at_tokens: number; max_output_tokens?: number }
export interface CatalogModel { id: string; name: string; efforts?: string[]; default_effort?: string }
export interface ProviderVersion { id: string; version: number; name: string; model: Model; created_at: string; created_by: string }
export interface Provider { id: string; name: string; latest: number; versions: ProviderVersion[] }
export interface LogEvent { at: string; kind: string; [field: string]: unknown }

export type CommandKind = "bash" | "read" | "write" | "edit" | "list" | "put" | "get" | "finish";
export interface BashArgs { command: string; workdir?: string; timeout_ms?: number; env?: Record<string, string> }
export interface BashResult { exit_code: number; output: string; output_bytes: number; truncated?: boolean; timed_out?: boolean; oom_killed?: boolean; error?: string }
export interface FinishArgs { state: "succeeded" | "failed"; detail?: string }
export interface FinishResult { accepted: boolean; problems?: string[] }
export interface Command {
  id: string; run: string; kind: CommandKind; arguments: Record<string, unknown>;
  /** caller, or agent for Jinn's agent's commands. */
  source: "caller" | "agent"; call_id?: string;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  result?: Record<string, unknown>; error?: string;
  output_bytes: number; sequence: number;
  created_at: string; created_by: string; started_at?: string; ended_at?: string;
  /** What a get delivered; the image a read showed. Links work for 15 minutes. */
  download_url?: string; image_url?: string;
}
export interface Image {
  id: string; base?: boolean; run?: string; function?: string; external_reference?: string;
  storage?: "managed" | "zero_knowledge"; arch?: string; pool?: string; last_host?: string;
  sha256: string; bytes: number; disk_bytes: number; created_at: string;
}
export interface SSHKey {
  id: string; name: string; fingerprint: string; public_key: string; created_at: string; created_by: string;
}
export interface SSHKeyRequest { name: string; public_key: string }
export interface Machine {
  id: string; account: string; slug: string; name?: string; pool?: string; size: Size; image: string;
  image_deleted?: boolean; setup?: string[]; environment?: EnvVar[]; webhook?: string;
  external_reference?: string; timeout_minutes?: number; idle_minutes: number;
  state: "stopped" | "starting" | "running" | "stopping";
  active_run?: string; idle_since?: string; ssh?: string; active_connections: number;
  created_at: string; created_by: string;
}
export interface MachineRequest {
  name?: string; pool?: string; size?: Size; image?: string; idle_minutes?: number;
  setup?: string[]; environment?: EnvVar[]; webhook?: string;
  external_reference?: string; timeout_minutes?: number;
}
export interface MachineUpdateRequest {
  name?: string; pool?: string; size?: Size; idle_minutes?: number;
  setup?: string[]; environment?: EnvVar[]; webhook?: string;
  external_reference?: string; timeout_minutes?: number;
}
export interface Pool {
  account: string; name: string; arch: string; storage: "managed" | "zero_knowledge";
  fallback?: "" | "managed"; online_hosts: number; total_hosts: number;
  memory_mib: number; free_memory_mib: number; vcpus: number;
  created_at: string; created_by: string;
}
export interface PoolDetail extends Pool { hosts: Host[] }
export interface PoolRequest { name: string; arch?: string; storage?: "managed" | "zero_knowledge"; fallback?: "" | "managed" }
export interface PoolUpdateRequest { fallback?: "" | "managed" }
export interface Host {
  id: string; account?: string; pool: string; name?: string; arch?: string;
  memory_mib?: number; free_memory_mib?: number; vcpus?: number;
  draining?: boolean; admin_draining?: boolean; online?: boolean;
  last_seen_at?: string; created_at: string; revoked_at?: string;
}
export interface HostRequest { pool: string; name?: string }
export interface HostCreated { host: Host; token: string; runner_url: string; relay_url: string }
export interface MachineStartRequest {
  environment?: EnvVar[]; webhook?: string; external_reference?: string;
}
export interface MachineHeartbeatRequest {
  lease_id?: string; ttl_seconds?: number; release?: boolean;
}
export interface Tool { name: string; description: string; parameters: Record<string, unknown> }

/** The API's answer to a request it refused. `code` is stable (no_credit, suspended, not_found, …); the message is for people. */
export class JinnError extends Error {
  constructor(readonly status: number, message: string, readonly code = "") { super(`jinn: ${status} ${code}: ${message}`); }
}

export class Jinn {
  readonly key: string;
  readonly baseURL: string;
  constructor(opts: { key: string; baseURL?: string }) {
    this.key = opts.key;
    this.baseURL = (opts.baseURL ?? DEFAULT_BASE_URL).replace(/\/$/, "");
  }

  private async call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const res = await fetch(this.baseURL + path, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text, code = "";
      try { const e = JSON.parse(text); msg = e.error ?? text; code = e.code ?? ""; } catch { /* not JSON */ }
      throw new JinnError(res.status, msg, code);
    }
    return JSON.parse(text) as T;
  }

  /** The account's images, newest first, then Jinn's bases. */
  async images(): Promise<Image[]> {
    return (await this.call<{ images: Image[] }>("GET", "/v1/images")).images;
  }
  image(id: string): Promise<Image> {
    return this.call("GET", `/v1/images/${encodeURIComponent(id)}`);
  }
  /** Delete one of the account's images. Runs that would boot it fail with image_not_found. */
  async deleteImage(id: string): Promise<void> {
    await this.call("DELETE", `/v1/images/${encodeURIComponent(id)}`);
  }
  /** The standard tools' schemas, as Jinn's agent shows them to its model. */
  async tools(): Promise<Tool[]> {
    return (await this.call<{ tools: Tool[] }>("GET", "/v1/tools")).tools;
  }
  async functions(): Promise<FunctionSummary[]> {
    return (await this.call<{ functions: FunctionSummary[] }>("GET", "/v1/functions")).functions;
  }
  /** A function and its versions, oldest first. */
  function(id: string): Promise<{ function: FunctionHead; versions: Version[] }> {
    return this.call("GET", `/v1/functions/${encodeURIComponent(id)}`);
  }
  createFunction(name: string, def: Definition): Promise<Version> {
    return this.call("POST", "/v1/functions", { name, ...def });
  }
  publish(id: string, def: Definition): Promise<Version> {
    return this.call("POST", `/v1/functions/${encodeURIComponent(id)}/versions`, def);
  }
  /** Delete a function, its versions and their secrets. Its runs and their images stay. While a run of it is queued or running, the API refuses with runs_active. */
  async deleteFunction(id: string): Promise<void> {
    await this.call("DELETE", `/v1/functions/${encodeURIComponent(id)}`);
  }

  /** Start a run. Each call is a new run, unless it repeats an idempotency_key. */
  startRun(fn: string, req: RunRequest): Promise<Run> {
    const { idempotency_key, ...body } = req;
    return this.call("POST", `/v1/functions/${encodeURIComponent(fn)}/runs`, body,
      idempotency_key === undefined ? {} : { "Idempotency-Key": idempotency_key });
  }
  run(id: string): Promise<Run> {
    return this.call("GET", `/v1/runs/${encodeURIComponent(id)}`);
  }
  /** Read the run every five seconds until it has its result. */
  async wait(id: string, signal?: AbortSignal): Promise<Run> {
    for (;;) {
      const r = await this.run(id);
      if (r.state === "succeeded" || r.state === "failed") return r;
      signal?.throwIfAborted();
      await new Promise((ok) => setTimeout(ok, 5000));
    }
  }
  /** Read the run every two seconds until its setup has finished, or it ended. */
  async waitReady(id: string, signal?: AbortSignal): Promise<Run> {
    for (;;) {
      const r = await this.run(id);
      if (r.ready_at || r.state === "succeeded" || r.state === "failed") return r;
      signal?.throwIfAborted();
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  }

  /** Send a command. Commands run side by side; one sent while the run is queued starts when its setup has finished. */
  sendCommand(run: string, kind: CommandKind, args: Record<string, unknown>): Promise<Command> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/commands`, { kind, arguments: args });
  }
  /** Read a command, waiting up to waitSeconds (at most 25) for it to end. */
  command(run: string, id: string, waitSeconds = 0): Promise<Command> {
    const w = waitSeconds > 0 ? `?wait=${Math.min(25, Math.floor(waitSeconds))}` : "";
    return this.call("GET", `/v1/runs/${encodeURIComponent(run)}/commands/${encodeURIComponent(id)}${w}`);
  }
  /** Read a command until it ends. */
  async waitCommand(run: string, id: string, signal?: AbortSignal): Promise<Command> {
    for (;;) {
      const c = await this.command(run, id, 25);
      if (c.state === "succeeded" || c.state === "failed" || c.state === "cancelled") return c;
      signal?.throwIfAborted();
    }
  }
  /** The run's commands that changed after a sequence, in order, about 4 MiB at most, and the sequence to send as the next since. */
  commands(run: string, since = 0, waitSeconds = 0): Promise<{ state: Run["state"]; sequence: number; commands: Command[] }> {
    const p = new URLSearchParams({ since: String(since) });
    if (waitSeconds > 0) p.set("wait", String(Math.min(25, Math.floor(waitSeconds))));
    return this.call("GET", `/v1/runs/${encodeURIComponent(run)}/commands?${p}`);
  }
  /** What a bash command wrote from an offset on, 512 KiB at most; next is where to read next, and done says this is the last. */
  commandOutput(run: string, id: string, after = 0, waitSeconds = 0): Promise<{ output: string; next: number; output_bytes: number; stored_bytes: number; done: boolean }> {
    const p = new URLSearchParams({ after: String(after) });
    if (waitSeconds > 0) p.set("wait", String(Math.min(25, Math.floor(waitSeconds))));
    return this.call("GET", `/v1/runs/${encodeURIComponent(run)}/commands/${encodeURIComponent(id)}/output?${p}`);
  }
  cancelCommand(run: string, id: string): Promise<Command> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/commands/${encodeURIComponent(id)}/cancel`);
  }
  /** Run a bash command and wait for its result. */
  async exec(run: string, args: BashArgs): Promise<BashResult> {
    const c = await this.waitCommand(run, (await this.sendCommand(run, "bash", { ...args })).id);
    if (c.state !== "succeeded") throw new Error(`jinn: the command ${c.state}: ${c.error ?? ""}`);
    return c.result as unknown as BashResult;
  }
  /** Copy bytes into a run at path. */
  async put(run: string, data: Uint8Array, path: string): Promise<void> {
    const file = await this.upload(data);
    const c = await this.waitCommand(run, (await this.sendCommand(run, "put", { file, path })).id);
    const err = c.state !== "succeeded" ? `the command ${c.state}: ${c.error ?? ""}` : (c.result?.error as string | undefined);
    if (err) throw new Error("jinn: " + err);
  }
  /** Copy a file, or a folder as a .tar.gz (see unpack()), out of a run. */
  async get(run: string, path: string): Promise<{ data: Uint8Array; folder: boolean }> {
    const c = await this.waitCommand(run, (await this.sendCommand(run, "get", { path })).id);
    const err = c.state !== "succeeded" ? `the command ${c.state}: ${c.error ?? ""}` : (c.result?.error as string | undefined);
    if (err) throw new Error("jinn: " + err);
    const folder = c.result?.folder === true;
    if (!c.download_url) return { data: new Uint8Array(), folder };
    const res = await fetch(c.download_url);
    if (!res.ok) throw new JinnError(res.status, "get");
    return { data: new Uint8Array(await res.arrayBuffer()), folder };
  }
  /** End a run: succeeded (its output checked and delivered), or failed with a detail. An output that misses its manifest is not accepted, and the run goes on. */
  async finish(run: string, args: FinishArgs): Promise<FinishResult> {
    const c = await this.waitCommand(run, (await this.sendCommand(run, "finish", { ...args })).id);
    if (c.state !== "succeeded") throw new Error(`jinn: the finish ${c.state}: ${c.error ?? ""}`);
    return c.result as unknown as FinishResult;
  }
  /**
   * Request a single-use WebSocket terminal ticket for a running run.
   * Connect a WebSocket to `terminalURL(ticket, rows, cols)` (binaryType "arraybuffer"),
   * send `encodeTerminalFrame(TERMINAL_INPUT, bytes)` and `encodeResizeFrame(rows, cols)`,
   * and decode each message with `decodeTerminalFrame`.
   */
  openTerminal(run: string, req?: TerminalRequest): Promise<TerminalTicket> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/terminal`, req);
  }
  /** Request a single-use WebSocket terminal ticket for a running machine. */
  openMachineTerminal(machine: string, req?: TerminalRequest): Promise<TerminalTicket> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(machine)}/terminal`, req);
  }
  /** Request a single-use files ticket for an active run. */
  openFiles(run: string, req?: FilesRequest): Promise<FilesTicket> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/files`, req);
  }
  /** Request a single-use files ticket for a running machine. */
  openMachineFiles(machine: string, req?: FilesRequest): Promise<FilesTicket> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(machine)}/files`, req);
  }
  /** Request a single-use tunnel ticket for an active run. */
  openTunnel(run: string, req?: TunnelRequest): Promise<TunnelTicket> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/tunnel`, req);
  }
  /** Request a single-use tunnel ticket for a running machine. */
  openMachineTunnel(machine: string, req?: TunnelRequest): Promise<TunnelTicket> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(machine)}/tunnel`, req);
  }
  /** Open a persistent direct SFTP-backed files session for an active run. */
  runFiles(run: string, req?: FilesRequest): Promise<FilesClient> {
    return FilesClient.connect(() => this.openFiles(run, req));
  }
  /** Open a persistent direct SFTP-backed files session for a running machine. */
  machineFiles(machine: string, req?: FilesRequest): Promise<FilesClient> {
    return FilesClient.connect(() => this.openMachineFiles(machine, req));
  }

  /** Authorised SSH public keys for this account. */
  async sshKeys(): Promise<SSHKey[]> {
    return (await this.call<{ ssh_keys: SSHKey[] }>("GET", "/v1/ssh-keys")).ssh_keys;
  }
  addSSHKey(req: SSHKeyRequest): Promise<SSHKey> {
    return this.call("POST", "/v1/ssh-keys", req);
  }
  async deleteSSHKey(id: string): Promise<void> {
    await this.call("DELETE", `/v1/ssh-keys/${encodeURIComponent(id)}`);
  }

  /** Persistent Linux machines backed by image lineages. */
  async machines(): Promise<Machine[]> {
    return (await this.call<{ machines: Machine[] }>("GET", "/v1/machines")).machines;
  }
  createMachine(req: MachineRequest = {}): Promise<Machine> {
    return this.call("POST", "/v1/machines", req);
  }
  machine(id: string): Promise<Machine> {
    return this.call("GET", `/v1/machines/${encodeURIComponent(id)}`);
  }
  updateMachine(id: string, req: MachineUpdateRequest): Promise<Machine> {
    return this.call("PATCH", `/v1/machines/${encodeURIComponent(id)}`, req);
  }
  async deleteMachine(id: string): Promise<void> {
    await this.call("DELETE", `/v1/machines/${encodeURIComponent(id)}`);
  }
  startMachine(id: string, req?: MachineStartRequest): Promise<Machine> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(id)}/start`, req);
  }
  stopMachine(id: string): Promise<Machine> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(id)}/stop`);
  }
  snapshotMachine(id: string): Promise<Image> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(id)}/snapshot`);
  }
  heartbeatMachine(id: string, req?: MachineHeartbeatRequest): Promise<Machine> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(id)}/heartbeat`, req);
  }
  /** BYO host pools and registered hosts. */
  async pools(): Promise<Pool[]> {
    return (await this.call<{ pools: Pool[] }>("GET", "/v1/pools")).pools;
  }
  createPool(req: PoolRequest): Promise<Pool> {
    return this.call("POST", "/v1/pools", req);
  }
  pool(name: string): Promise<PoolDetail> {
    return this.call("GET", `/v1/pools/${encodeURIComponent(name)}`);
  }
  updatePool(name: string, req: PoolUpdateRequest): Promise<Pool> {
    return this.call("PATCH", `/v1/pools/${encodeURIComponent(name)}`, req);
  }
  async deletePool(name: string): Promise<void> {
    await this.call("DELETE", `/v1/pools/${encodeURIComponent(name)}`);
  }
  async hosts(pool?: string): Promise<Host[]> {
    const q = pool ? `?pool=${encodeURIComponent(pool)}` : "";
    return (await this.call<{ hosts: Host[] }>("GET", `/v1/hosts${q}`)).hosts;
  }
  createHost(req: HostRequest): Promise<HostCreated> {
    return this.call("POST", "/v1/hosts", req);
  }
  drainHost(id: string): Promise<Host> {
    return this.call("POST", `/v1/hosts/${encodeURIComponent(id)}/drain`);
  }
  undrainHost(id: string): Promise<Host> {
    return this.call("POST", `/v1/hosts/${encodeURIComponent(id)}/undrain`);
  }
  async deleteHost(id: string): Promise<void> {
    await this.call("DELETE", `/v1/hosts/${encodeURIComponent(id)}`);
  }
  /** Poll a machine every two seconds until its state matches one of `states`, or until it settles (not starting or stopping) when `states` is omitted. */
  async waitMachine(id: string, states?: Machine["state"][], signal?: AbortSignal): Promise<Machine> {
    for (;;) {
      const m = await this.machine(id);
      if (!states?.length ? (m.state !== "starting" && m.state !== "stopping") : states.includes(m.state)) return m;
      signal?.throwIfAborted();
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  }
  /** Runs newest first, a page at a time. A run key must name a function. */
  runs(q: { function?: string; state?: "active" | "succeeded" | "failed"; before?: string } = {}): Promise<{ runs: Run[]; next?: string }> {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
    return this.call("GET", `/v1/runs?${p}`);
  }
  /** The run's log so far, in time order. A running run adds to it about every 30 seconds. */
  log(id: string): Promise<LogEvent[]> {
    return this.logSince(id, new Set());
  }
  /**
   * The events of the log's parts that `read` does not name yet, in time order; it adds them
   * to `read`. A part never changes once written, so a caller that keeps `read` to follow a
   * run reads each part once. Parts are named by their path: the host and the agent write
   * their own, so a new part can be listed before one already read. Eight are read at once,
   * because a long run's log is a thousand parts or more.
   */
  async logSince(id: string, read: Set<string>): Promise<LogEvent[]> {
    const { parts } = await this.call<{ parts: string[] }>("GET", `/v1/runs/${encodeURIComponent(id)}/log`);
    const todo = parts.map((url) => ({ url, name: new URL(url).pathname })).filter((p) => !read.has(p.name));
    const texts: string[] = new Array(todo.length);
    let next = 0;
    const reader = async () => {
      while (next < todo.length) {
        const i = next++;
        const res = await fetch(todo[i].url);
        if (!res.ok) throw new JinnError(res.status, "log part");
        texts[i] = await res.text();
      }
    };
    await Promise.all(Array.from({ length: 8 }, reader));
    const out: LogEvent[] = [];
    for (const text of texts) for (const line of text.split("\n")) if (line.trim()) out.push(JSON.parse(line));
    for (const p of todo) read.add(p.name);
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }

  /** Upload a run's input folder as one .tar.gz (see pack()), or a file for put(); returns its file id. */
  async upload(data: Uint8Array): Promise<string> {
    const sum = await sha256(data);
    const f = await this.call<{ id: string; url: string; method: string; headers: Record<string, string> }>("POST", "/v1/files", { bytes: data.byteLength, sha256: sum });
    const res = await fetch(f.url, { method: f.method, headers: f.headers, body: data as BodyInit });
    if (!res.ok) throw new JinnError(res.status, "upload: " + (await res.text()).slice(0, 500));
    return f.id;
  }
  /** Download a succeeded run's output .tar.gz (see unpack()), checked against its SHA-256. */
  async output(r: Run): Promise<Uint8Array> {
    if (!r.output?.url) throw new Error("jinn: the run has no output");
    const res = await fetch(r.output.url);
    if (!res.ok) throw new JinnError(res.status, "output");
    const data = new Uint8Array(await res.arrayBuffer());
    if ((await sha256(data)) !== r.output.sha256) throw new Error("jinn: the output does not match its SHA-256");
    return data;
  }

  async providers(): Promise<Provider[]> {
    return (await this.call<{ providers: Provider[] }>("GET", "/v1/providers")).providers;
  }
  createProvider(name: string, model: Model, key: string): Promise<ProviderVersion> {
    return this.call("POST", "/v1/providers", { name, model, key });
  }
  publishProvider(id: string, model: Model, key: string): Promise<ProviderVersion> {
    return this.call("POST", `/v1/providers/${encodeURIComponent(id)}/versions`, { model, key });
  }
  /** Delete a provider, its versions and their keys. While the latest version of a function names it, the API refuses with provider_in_use; while a run that uses it is queued or running, with runs_active. */
  async deleteProvider(id: string): Promise<void> {
    await this.call("DELETE", `/v1/providers/${encodeURIComponent(id)}`);
  }
  /** List the models a vendor API key can use; the key is not stored. */
  async catalog(provider: Model["provider"], key: string): Promise<CatalogModel[]> {
    return (await this.call<{ models: CatalogModel[] }>("POST", "/v1/catalog", { provider, key })).models;
  }
  /** Return the account's Ed25519 webhook verification keys (whpk_…). */
  async webhookPublicKeys(): Promise<string[]> {
    return (await this.call<{ keys: string[] }>("GET", "/v1/webhooks/public-key")).keys;
  }
}

async function sha256(data: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

const enc = new TextEncoder(), dec = new TextDecoder();

/** pack makes a .tar.gz of files ({ "path/in/folder": bytes or text }) for upload(). */
export async function pack(files: Record<string, Uint8Array | string>): Promise<Uint8Array> {
  return gzip(tarOf(files), new CompressionStream("gzip"));
}

/** unpack reads a run's output .tar.gz into { path: bytes } (files only). */
export async function unpack(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return untarOf(await gzip(data, new DecompressionStream("gzip")));
}

async function gzip(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function tarOf(files: Record<string, Uint8Array | string>): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const [name, content] of Object.entries(files)) {
    const body = typeof content === "string" ? enc.encode(content) : content;
    const h = new Uint8Array(512);
    const put = (s: string, at: number, len: number) => h.set(enc.encode(s).subarray(0, len), at);
    if (enc.encode(name).length > 100) throw new Error(`jinn: ${name}: names over 100 bytes are not supported`);
    put(name, 0, 100);
    put("0000644\0", 100, 8); put("0000000\0", 108, 8); put("0000000\0", 116, 8);
    put(body.byteLength.toString(8).padStart(11, "0") + "\0", 124, 12);
    put("00000000000\0", 136, 12);
    put("        ", 148, 8);
    put("0", 156, 1);
    put("ustar\0" + "00", 257, 8);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
    blocks.push(h, body, new Uint8Array((512 - (body.byteLength % 512)) % 512));
  }
  blocks.push(new Uint8Array(1024));
  const out = new Uint8Array(blocks.reduce((n, b) => n + b.byteLength, 0));
  let at = 0;
  for (const b of blocks) { out.set(b, at); at += b.byteLength; }
  return out;
}

function untarOf(data: Uint8Array): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (let at = 0; at + 512 <= data.byteLength;) {
    const h = data.subarray(at, at + 512);
    if (h.every((b) => b === 0)) break;
    const str = (from: number, len: number) => dec.decode(h.subarray(from, from + len)).replace(/\0.*$/s, "");
    const prefix = str(345, 155);
    const name = (prefix ? prefix + "/" : "") + str(0, 100);
    const size = parseInt(str(124, 12).trim() || "0", 8);
    const type = str(156, 1) || "0";
    if (type === "0") files[name.replace(/^\.\//, "")] = data.slice(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** The body of a webhook: a run's event with the run, or command.finished with the command. sequence is the run's. */
export type WebhookEvent =
  | { id: string; type: "run.running" | "run.finishing" | "run.maintenance" | "run.succeeded" | "run.failed"; created: string; sequence: number; data: Run }
  | { id: string; type: "command.finished"; created: string; sequence: number; data: Command };

/**
 * verifyWebhook checks a webhook (Standard Webhooks, v1a, Ed25519) with your
 * account's public key (whpk_…) and returns its event. It refuses one
 * signed more than five minutes from now.
 */
export async function verifyWebhook(publicKey: string, headers: Headers | Record<string, string>, body: string, now = Date.now()): Promise<WebhookEvent> {
  const get = (k: string) => headers instanceof Headers ? headers.get(k) ?? "" : headers[k] ?? headers[k.toLowerCase()] ?? "";
  const id = get("webhook-id"), ts = get("webhook-timestamp");
  if (!ts || Math.abs(now / 1000 - Number(ts)) > 300) throw new Error("jinn: the webhook's timestamp is missing or too far from now");
  const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", b64(publicKey.replace(/^whpk_/, "")), { name: "Ed25519" }, false, ["verify"]);
  const signed = enc.encode(`${id}.${ts}.${body}`);
  for (const part of get("webhook-signature").split(" ")) {
    const [v, sig] = part.split(",");
    if (v === "v1a" && sig && (await crypto.subtle.verify("Ed25519", key, b64(sig), signed))) return JSON.parse(body);
  }
  throw new Error("jinn: no signature matches");
}

// ── Terminals ──
// Plain binary frames ([kind][payload]) over TLS WebSocket to wss://ssh.usejinn.com/terminal.

/** Terminal frame kinds. */
export const TERMINAL_INPUT = 1, TERMINAL_OUTPUT = 2, TERMINAL_RESIZE = 3, TERMINAL_EXIT = 4;

/** Optional parameters when requesting a WebSocket terminal ticket. */
export interface TerminalRequest { user?: string }

/** A single-use short-lived ticket for opening a WebSocket terminal session. */
export interface TerminalTicket { ticket: string; relay_url: string }

/** Optional parameters when requesting a direct files session ticket. */
export interface FilesRequest { user?: string }

/** A single-use short-lived ticket for opening a direct files session through ssh.usejinn.com. */
export interface FilesTicket { ticket: string; relay_url: string }

/** Tunnel frame kinds carried over wss://ssh.usejinn.com/tunnel. */
export const TUNNEL_OPEN = 1, TUNNEL_OPEN_OK = 2, TUNNEL_OPEN_ERR = 3, TUNNEL_DATA = 4, TUNNEL_CLOSE_WRITE = 5, TUNNEL_CLOSE = 6, TUNNEL_WINDOW = 7;

/** Optional parameters when requesting a multiplexed loopback TCP tunnel ticket. */
export interface TunnelRequest { user?: string }

/** A single-use short-lived ticket for opening a tunnel session through ssh.usejinn.com/tunnel. */
export interface TunnelTicket { ticket: string; relay_url: string }

/** One entry returned by the direct files relay (GET /files/list). */
export interface RemoteFileEntry { name: string; type: "file" | "directory" | "symlink"; size?: number; target?: string }

/** One page of a directory listing from the direct files relay. */
export interface RemoteFileList { entries: RemoteFileEntry[]; next_cursor?: string }

/**
 * Direct SFTP-backed files session against ssh.usejinn.com/files.
 * Deduplicates concurrent reconnects and retries once on HTTP 401 (idle expiry).
 * Call `close()` when done to release the VM's activity lease immediately.
 */
export class FilesClient {
  private relayURL = "";
  private token = "";
  private opening: Promise<{ relayURL: string; token: string }> | null = null;

  private constructor(private readonly openTicket: () => Promise<FilesTicket>) {}

  /** Open a new files session immediately from a ticket-minting function. */
  static async connect(openTicket: () => Promise<FilesTicket>): Promise<FilesClient> {
    const fc = new FilesClient(openTicket);
    await fc.ensureSession("");
    return fc;
  }

  private async ensureSession(staleToken: string): Promise<{ relayURL: string; token: string }> {
    if (this.token && this.token !== staleToken) return { relayURL: this.relayURL, token: this.token };
    if (this.opening) return this.opening;
    this.opening = (async () => {
      const t = await this.openTicket();
      const base = t.relay_url.replace(/\/+$/, "");
      const res = await fetch(`${base}/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: t.ticket }),
      });
      if (!res.ok) throw await parseFilesError(res);
      const data = (await res.json()) as { token?: string };
      if (!data.token) throw new Error("jinn: files relay returned no session token");
      this.relayURL = base;
      this.token = data.token;
      return { relayURL: base, token: data.token };
    })();
    try {
      return await this.opening;
    } finally {
      this.opening = null;
    }
  }

  private async request(pathAndQuery: string, init: RequestInit = {}): Promise<Response> {
    let stale = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const { relayURL, token } = await this.ensureSession(stale);
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${token}`);
      const res = await fetch(relayURL + pathAndQuery, { ...init, headers });
      if (res.status === 401 && attempt === 0) {
        stale = token;
        continue;
      }
      return res;
    }
    throw new JinnError(401, "files session expired", "session_expired");
  }

  /** List one page of entries in `path`. */
  async list(path: string, opts: { cursor?: string; limit?: number; signal?: AbortSignal } = {}): Promise<RemoteFileList> {
    const p = new URLSearchParams({ path });
    if (opts.cursor) p.set("cursor", opts.cursor);
    if (opts.limit && opts.limit > 0) p.set("limit", String(opts.limit));
    const res = await this.request(`/list?${p}`, { signal: opts.signal });
    if (!res.ok) throw await parseFilesError(res);
    return (await res.json()) as RemoteFileList;
  }

  /** List every entry in `path` across all pages. */
  async listAll(path: string, signal?: AbortSignal): Promise<RemoteFileEntry[]> {
    const all: RemoteFileEntry[] = [];
    let cursor = "";
    while (true) {
      const page = await this.list(path, { cursor, signal });
      all.push(...page.entries);
      if (!page.next_cursor) return all;
      cursor = page.next_cursor;
    }
  }

  /** Stream `path` directly as a Fetch Response (supports optional byte range). */
  async readStream(path: string, opts: { offset?: number; length?: number; signal?: AbortSignal } = {}): Promise<Response> {
    const p = new URLSearchParams({ path });
    const headers: Record<string, string> = {};
    const offset = opts.offset ?? 0;
    const length = opts.length ?? 0;
    if (length > 0) headers["Range"] = `bytes=${offset}-${offset + length - 1}`;
    else if (offset > 0) headers["Range"] = `bytes=${offset}-`;
    const res = await this.request(`/raw?${p}`, { headers, signal: opts.signal });
    if (res.status === 416 && headers["Range"]) return new Response(new Uint8Array(), { status: 200 });
    if (!res.ok) throw await parseFilesError(res);
    return res;
  }

  /** Read `path` (or a byte range of it) into a Uint8Array. */
  async read(path: string, opts: { offset?: number; length?: number; signal?: AbortSignal } = {}): Promise<Uint8Array> {
    const res = await this.readStream(path, opts);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Write bytes or UTF-8 text to `path`. Set `overwrite: true` to replace an existing file atomically. */
  async write(path: string, data: Uint8Array | string, opts: { overwrite?: boolean; signal?: AbortSignal } = {}): Promise<void> {
    const p = new URLSearchParams({ path });
    if (opts.overwrite) p.set("overwrite", "1");
    const body = typeof data === "string" ? enc.encode(data) : data;
    const res = await this.request(`/raw?${p}`, { method: "PUT", body: body as BodyInit, signal: opts.signal });
    if (!res.ok) throw await parseFilesError(res);
  }

  /** Download a zip archive of the named files in `dir`. */
  async archive(dir: string, files: string[], signal?: AbortSignal): Promise<Uint8Array> {
    const p = new URLSearchParams({ dir });
    for (const f of files) p.append("file", f);
    const res = await this.request(`/archive?${p}`, { signal });
    if (!res.ok) throw await parseFilesError(res);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Close the relay session and release the VM's activity lease. */
  async close(): Promise<void> {
    const base = this.relayURL, token = this.token;
    this.relayURL = "";
    this.token = "";
    if (!base || !token) return;
    await fetch(`${base}/sessions`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  }
}

async function parseFilesError(res: Response): Promise<JinnError> {
  const text = await res.text();
  try {
    const j = JSON.parse(text) as { error?: { code?: string; message?: string } | string; code?: string };
    if (j.error && typeof j.error === "object") return new JinnError(res.status, j.error.message || text, j.error.code || "");
    if (typeof j.error === "string") return new JinnError(res.status, j.error, j.code || "");
  } catch { /* non-JSON body */ }
  return new JinnError(res.status, text || res.statusText);
}

/** Build the WebSocket URL for a terminal ticket with initial rows and columns. */
export function terminalURL(t: TerminalTicket, rows: number, cols: number): string {
  const p = new URLSearchParams({ ticket: t.ticket, rows: String(rows), cols: String(cols) });
  return `${t.relay_url}?${p}`;
}

/** Encode one binary terminal frame: [kind][data]. */
export function encodeTerminalFrame(kind: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + data.byteLength);
  out[0] = kind;
  out.set(data, 1);
  return out;
}

/** Encode a terminal resize frame. */
export function encodeResizeFrame(rows: number, cols: number): Uint8Array {
  const out = new Uint8Array(5);
  out[0] = TERMINAL_RESIZE;
  const v = new DataView(out.buffer);
  v.setUint16(1, rows);
  v.setUint16(3, cols);
  return out;
}

/** Decode a binary terminal WebSocket message into kind and payload. */
export function decodeTerminalFrame(frame: ArrayBuffer | Uint8Array): { kind: number; data: Uint8Array } {
  const f = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (f.length === 0) throw new Error("jinn: empty terminal frame");
  return { kind: f[0], data: f.subarray(1) };
}

/** Build the WebSocket URL for a tunnel ticket. */
export function tunnelURL(t: TunnelTicket): string {
  const p = new URLSearchParams({ ticket: t.ticket });
  return `${t.relay_url}?${p}`;
}

/** Encode one binary tunnel frame: [kind:1][streamID:4][data...]. */
export function encodeTunnelFrame(kind: number, streamID: number, data?: Uint8Array): Uint8Array {
  const len = data ? data.byteLength : 0;
  const out = new Uint8Array(5 + len);
  out[0] = kind;
  new DataView(out.buffer).setUint32(1, streamID);
  if (data) out.set(data, 5);
  return out;
}

/** Encode a TUNNEL_OPEN frame targeting remotePort on the VM's loopback. */
export function encodeTunnelOpen(streamID: number, remotePort: number): Uint8Array {
  const p = new Uint8Array(2);
  new DataView(p.buffer).setUint16(0, remotePort);
  return encodeTunnelFrame(TUNNEL_OPEN, streamID, p);
}

/** Decode a binary tunnel WebSocket message into kind, streamID, and payload. */
export function decodeTunnelFrame(frame: ArrayBuffer | Uint8Array): { kind: number; streamID: number; data: Uint8Array } {
  const f = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (f.length < 5) throw new Error("jinn: short tunnel frame");
  const view = new DataView(f.buffer, f.byteOffset, f.byteLength);
  return { kind: f[0], streamID: view.getUint32(1), data: f.subarray(5) };
}
