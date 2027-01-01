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
  /** Output image storage mode when output_image is true: managed or zero_knowledge. */
  storage?: "managed" | "zero_knowledge";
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
  prompt?: string; input?: string; webhook?: string; external_reference?: string; pool?: string; storage?: "managed" | "zero_knowledge";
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
  /** Persistent Ed25519 host public key of the VM ("ssh-ed25519 AAAA..."). */
  ssh_host_public_key?: string;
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
  /** Output image storage mode override: managed or zero_knowledge. */
  storage?: "managed" | "zero_knowledge";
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
  id: string; account: string; slug: string; name?: string; pool?: string; storage?: "managed" | "zero_knowledge"; size: Size; image: string;
  image_deleted?: boolean; setup?: string[]; environment?: EnvVar[]; webhook?: string;
  external_reference?: string; timeout_minutes?: number; idle_minutes: number;
  state: "stopped" | "starting" | "running" | "stopping";
  active_run?: string; idle_since?: string; ssh?: string; ssh_host_public_key?: string; active_connections: number;
  created_at: string; created_by: string;
}
export interface MachineRequest {
  name?: string; pool?: string; storage?: "managed" | "zero_knowledge"; size?: Size; image?: string; idle_minutes?: number;
  setup?: string[]; environment?: EnvVar[]; webhook?: string;
  external_reference?: string; timeout_minutes?: number;
}
export interface MachineUpdateRequest {
  name?: string; pool?: string; size?: Size; idle_minutes?: number;
  setup?: string[]; environment?: EnvVar[]; webhook?: string;
  external_reference?: string; timeout_minutes?: number;
}
export interface Pool {
  account: string; name: string; arch: string;
  fallback?: "" | "managed"; online_hosts: number; total_hosts: number;
  memory_mib: number; free_memory_mib: number; vcpus: number;
  created_at: string; created_by: string;
}
export interface PoolDetail extends Pool { hosts: Host[] }
export interface PoolRequest { name: string; arch?: string; fallback?: "" | "managed" }
export interface PoolUpdateRequest { fallback?: "" | "managed" }
export interface Host {
  id: string; account?: string; pool: string; name?: string; arch?: string;
  memory_mib?: number; free_memory_mib?: number; vcpus?: number; has_zk_storage?: boolean;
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

  private async call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
    const res = await fetch(this.baseURL + path, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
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
  run(id: string, signal?: AbortSignal): Promise<Run> {
    return this.call("GET", `/v1/runs/${encodeURIComponent(id)}`, undefined, {}, signal);
  }
  /** Read the run every five seconds until it has its result. */
  async wait(id: string, signal?: AbortSignal): Promise<Run> {
    for (;;) {
      signal?.throwIfAborted();
      const r = await this.run(id, signal);
      if (r.state === "succeeded" || r.state === "failed") return r;
      await sleep(5000, signal);
    }
  }
  /** Read the run every two seconds until its setup has finished, or it ended. */
  async waitReady(id: string, signal?: AbortSignal): Promise<Run> {
    for (;;) {
      signal?.throwIfAborted();
      const r = await this.run(id, signal);
      if (r.ready_at || r.state === "succeeded" || r.state === "failed") return r;
      await sleep(2000, signal);
    }
  }

  /** Send a command. Commands run side by side; one sent while the run is queued starts when its setup has finished. */
  sendCommand(run: string, kind: CommandKind, args: Record<string, unknown>): Promise<Command> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/commands`, { kind, arguments: args });
  }
  /** Read a command, waiting up to waitSeconds (at most 25) for it to end. */
  command(run: string, id: string, waitSeconds = 0, signal?: AbortSignal): Promise<Command> {
    const w = waitSeconds > 0 ? `?wait=${Math.min(25, Math.floor(waitSeconds))}` : "";
    return this.call("GET", `/v1/runs/${encodeURIComponent(run)}/commands/${encodeURIComponent(id)}${w}`, undefined, {}, signal);
  }
  /** Read a command until it ends. */
  async waitCommand(run: string, id: string, signal?: AbortSignal): Promise<Command> {
    for (;;) {
      signal?.throwIfAborted();
      const c = await this.command(run, id, 25, signal);
      if (c.state === "succeeded" || c.state === "failed" || c.state === "cancelled") return c;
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
   * Request a single-use E2E encrypted WebSocket terminal ticket for a ready run.
   * Generate a keypair with `generateE2EKeyPair()`, send `{ client_pubkey: kp.publicKeyB64, rows, cols }`,
   * connect to `pipeURL(ticket)`, and verify Frame 0 with `finishE2EHandshake`.
   */
  openTerminal(run: string, req: TerminalRequest): Promise<TerminalTicket> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/terminal`, req);
  }
  /** Request a single-use E2E encrypted WebSocket terminal ticket for a running machine. */
  openMachineTerminal(machine: string, req: TerminalRequest): Promise<TerminalTicket> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(machine)}/terminal`, req);
  }
  /** Request a single-use E2E encrypted files ticket for a ready run. */
  openFiles(run: string, req: FilesRequest): Promise<FilesTicket> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/files`, req);
  }
  /** Request a single-use E2E encrypted files ticket for a running machine. */
  openMachineFiles(machine: string, req: FilesRequest): Promise<FilesTicket> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(machine)}/files`, req);
  }
  /** Request a single-use E2E encrypted tunnel ticket for a ready run. */
  openTunnel(run: string, req: TunnelRequest): Promise<TunnelTicket> {
    return this.call("POST", `/v1/runs/${encodeURIComponent(run)}/tunnel`, req);
  }
  /** Request a single-use E2E encrypted tunnel ticket for a running machine. */
  openMachineTunnel(machine: string, req: TunnelRequest): Promise<TunnelTicket> {
    return this.call("POST", `/v1/machines/${encodeURIComponent(machine)}/tunnel`, req);
  }
  /** Open a persistent E2E encrypted files session for a ready run. */
  runFiles(run: string, req: Omit<FilesRequest, "client_pubkey"> = {}): Promise<FilesClient> {
    return FilesClient.connect((client_pubkey) => this.openFiles(run, { ...req, client_pubkey }));
  }
  /** Open a persistent E2E encrypted files session for a running machine. */
  machineFiles(machine: string, req: Omit<FilesRequest, "client_pubkey"> = {}): Promise<FilesClient> {
    return FilesClient.connect((client_pubkey) => this.openMachineFiles(machine, { ...req, client_pubkey }));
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
  machine(id: string, signal?: AbortSignal): Promise<Machine> {
    return this.call("GET", `/v1/machines/${encodeURIComponent(id)}`, undefined, {}, signal);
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
      signal?.throwIfAborted();
      const m = await this.machine(id, signal);
      if (!states?.length ? (m.state !== "starting" && m.state !== "stopping") : states.includes(m.state)) return m;
      await sleep(2000, signal);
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

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError(signal!));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function raceAbort<T>(p: Promise<T>, signal?: AbortSignal, onAbort?: () => void): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) {
    onAbort?.();
    p.catch(() => {});
    return Promise.reject(abortError(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      onAbort?.();
      reject(abortError(signal));
    };
    signal.addEventListener("abort", abort, { once: true });
    p.then(
      (v) => { signal.removeEventListener("abort", abort); resolve(v); },
      (e) => { signal.removeEventListener("abort", abort); reject(e); },
    );
  });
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

// ── End-to-End Encrypted Pipe (wss://ssh.usejinn.com/pipe) ──
// ECDH P-256 + Ed25519 VM host key authentication + HKDF-SHA256 + AES-256-GCM.
// jinn-relay copies opaque binary frames and never sees plaintext.

const E2E_DOMAIN = "jinn-e2e-v1";
const E2E_HKDF_INFO = enc.encode("jinn-e2e-v1 keys");
const E2E_P256_PUB_BYTES = 65;
const E2E_ED25519_SIG_BYTES = 64;
const E2E_SERVER_HELLO_BYTES = E2E_P256_PUB_BYTES + E2E_ED25519_SIG_BYTES;
const E2E_HEADER_BYTES = 9; // [kind:1][seq:8 BE]
const E2E_OVERHEAD = E2E_HEADER_BYTES + 16;

/** Ephemeral client P-256 keypair for one E2E pipe session. */
export interface E2EKeyPair {
  privateKey: CryptoKey;
  publicKeyRaw: Uint8Array;
  publicKeyB64: string;
}

/** Authenticated AES-256-GCM channel for one E2E pipe session. */
export interface E2EChannel {
  seal(kind: number, plaintext?: Uint8Array): Promise<Uint8Array>;
  open(wire: ArrayBuffer | Uint8Array): Promise<{ kind: number; data: Uint8Array }>;
}

/** Terminal inner frame kinds carried over an E2E pipe. */
export const TERMINAL_INPUT = 1, TERMINAL_OUTPUT = 2, TERMINAL_RESIZE = 3, TERMINAL_EXIT = 4;

/** Tunnel inner frame kinds carried over an E2E pipe. */
export const TUNNEL_OPEN = 1, TUNNEL_OPEN_OK = 2, TUNNEL_OPEN_ERR = 3, TUNNEL_DATA = 4, TUNNEL_CLOSE_WRITE = 5, TUNNEL_CLOSE = 6, TUNNEL_WINDOW = 7;

/** Files inner frame kinds carried over an E2E pipe. */
export const FILE_FRAME_REQ = 10, FILE_FRAME_RESP = 11, FILE_FRAME_DATA = 12, FILE_DATA_FLAG_EOF = 1;

/** Request body for opening a single-use E2E terminal ticket. */
export interface TerminalRequest { user?: string; client_pubkey: string; rows?: number; cols?: number }

/** A single-use short-lived ticket for opening an E2E encrypted pipe session. */
export interface PipeTicket { ticket: string; relay_url: string; host_pubkey: string; run: string }
export type TerminalTicket = PipeTicket;

/** Request body for opening a single-use E2E files ticket. */
export interface FilesRequest { user?: string; client_pubkey: string }
export type FilesTicket = PipeTicket;

/** Request body for opening a single-use E2E tunnel ticket. */
export interface TunnelRequest { user?: string; client_pubkey: string }
export type TunnelTicket = PipeTicket;

/** One entry returned by the VM's E2E files engine. */
export interface RemoteFileEntry { name: string; type: "file" | "directory" | "symlink"; size?: number; target?: string }

/** One page of a directory listing from the VM's E2E files engine. */
export interface RemoteFileList { entries: RemoteFileEntry[]; next_cursor?: string }

function toU8(x: ArrayBuffer | ArrayBufferView | Uint8Array): Uint8Array {
  if (x instanceof Uint8Array) return x;
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  return new Uint8Array(x);
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64Decode(str: string): Uint8Array {
  let norm = str.replace(/-/g, "+").replace(/_/g, "/");
  while (norm.length % 4) norm += "=";
  const bin = atob(norm);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

/** Extract the 32-byte raw Ed25519 public key from a canonical "ssh-ed25519 AAAA..." string. */
export function parseEd25519HostPublicKey(opensshPub: string): Uint8Array {
  const parts = String(opensshPub || "").trim().split(/\s+/);
  if (parts.length < 2 || parts[0] !== "ssh-ed25519") {
    throw new Error("jinn: host_pubkey must be an ssh-ed25519 key");
  }
  const blob = b64Decode(parts[1]);
  if (blob.byteLength < 8) throw new Error("jinn: short ssh-ed25519 blob");
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const tlen = dv.getUint32(0);
  if (4 + tlen + 4 > blob.byteLength) throw new Error("jinn: truncated ssh-ed25519 blob");
  const alg = dec.decode(blob.subarray(4, 4 + tlen));
  if (alg !== "ssh-ed25519") throw new Error(`jinn: unexpected host key type ${alg}`);
  const klen = dv.getUint32(4 + tlen);
  if (klen !== 32 || 4 + tlen + 4 + klen !== blob.byteLength) {
    throw new Error("jinn: invalid Ed25519 host key length");
  }
  return blob.subarray(4 + tlen + 4, 4 + tlen + 4 + 32);
}

/** Generate a fresh ephemeral ECDH P-256 keypair for one E2E pipe session. */
export async function generateE2EKeyPair(): Promise<E2EKeyPair> {
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  return { privateKey: kp.privateKey, publicKeyRaw: raw, publicKeyB64: b64urlEncode(raw) };
}

/** Verify the VM's 129-byte signed ServerHello against hostPubOpenSSH and derive AES-256-GCM session keys. */
export async function finishE2EHandshake(
  keyPair: E2EKeyPair,
  hostPubOpenSSH: string,
  purpose: "terminal" | "files" | "tunnel",
  runID: string,
  ticket: string,
  serverHello: ArrayBuffer | Uint8Array,
): Promise<E2EChannel> {
  const hello = toU8(serverHello);
  if (hello.byteLength !== E2E_SERVER_HELLO_BYTES) {
    throw new Error(`jinn: invalid ServerHello length ${hello.byteLength}`);
  }
  const guestPubRaw = hello.subarray(0, E2E_P256_PUB_BYTES);
  const sig = hello.subarray(E2E_P256_PUB_BYTES, E2E_SERVER_HELLO_BYTES);
  const clientPubRaw = toU8(keyPair.publicKeyRaw);

  const hostKeyRaw = parseEd25519HostPublicKey(hostPubOpenSSH);
  const hostKey = await crypto.subtle.importKey("raw", hostKeyRaw as BufferSource, { name: "Ed25519" }, false, ["verify"]);
  const zero = new Uint8Array([0]);
  const transcript = concatBytes(
    enc.encode(E2E_DOMAIN), zero,
    enc.encode(purpose), zero,
    enc.encode(runID), zero,
    enc.encode(ticket), zero,
    clientPubRaw, guestPubRaw,
  );
  const sigOK = await crypto.subtle.verify({ name: "Ed25519" }, hostKey, sig as BufferSource, transcript as BufferSource);
  if (!sigOK) throw new Error("jinn: ServerHello signature verification failed");

  const guestPub = await crypto.subtle.importKey("raw", guestPubRaw as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedBits = await crypto.subtle.deriveBits({ name: "ECDH", public: guestPub }, keyPair.privateKey, 256);
  const salt = new Uint8Array(await crypto.subtle.digest("SHA-256", transcript as BufferSource));
  const ikm = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveBits"]);
  const keyMaterial = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: E2E_HKDF_INFO as BufferSource },
    ikm,
    512,
  ));
  const sendKey = await crypto.subtle.importKey("raw", keyMaterial.subarray(0, 32) as BufferSource, { name: "AES-GCM" }, false, ["encrypt"]);
  const recvKey = await crypto.subtle.importKey("raw", keyMaterial.subarray(32, 64) as BufferSource, { name: "AES-GCM" }, false, ["decrypt"]);
  let sendSeq = 0n;
  let recvSeq = 0n;

  const makeNonce = (seq: bigint): Uint8Array => {
    const n = new Uint8Array(12);
    new DataView(n.buffer).setBigUint64(4, seq);
    return n;
  };
  const makeAAD = (kind: number, seq: bigint): Uint8Array => {
    const a = new Uint8Array(E2E_HEADER_BYTES);
    a[0] = kind & 0xff;
    new DataView(a.buffer).setBigUint64(1, seq);
    return a;
  };

  return {
    async seal(kind: number, plaintext?: Uint8Array): Promise<Uint8Array> {
      const plain = plaintext ? toU8(plaintext) : new Uint8Array(0);
      const seq = sendSeq++;
      const aad = makeAAD(kind, seq);
      const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: makeNonce(seq) as BufferSource, additionalData: aad as BufferSource },
        sendKey,
        plain as BufferSource,
      ));
      return concatBytes(aad, ct);
    },
    async open(wire: ArrayBuffer | Uint8Array): Promise<{ kind: number; data: Uint8Array }> {
      const buf = toU8(wire);
      if (buf.byteLength < E2E_OVERHEAD) throw new Error("jinn: short e2e wire frame");
      const kind = buf[0];
      const seq = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getBigUint64(1);
      if (seq !== recvSeq) throw new Error(`jinn: unexpected e2e frame sequence ${seq} (want ${recvSeq})`);
      const aad = buf.subarray(0, E2E_HEADER_BYTES);
      const ct = buf.subarray(E2E_HEADER_BYTES);
      const pt = new Uint8Array(await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: makeNonce(seq) as BufferSource, additionalData: aad as BufferSource },
        recvKey,
        ct as BufferSource,
      ));
      recvSeq++;
      return { kind, data: pt };
    },
  };
}

/** Build the WebSocket URL for an E2E pipe ticket. */
export function pipeURL(t: PipeTicket): string {
  const p = new URLSearchParams({ ticket: t.ticket });
  return `${t.relay_url}?${p}`;
}

/** Alias for `pipeURL`. */
export const terminalURL = pipeURL;
/** Alias for `pipeURL`. */
export const tunnelURL = pipeURL;

/** Encode the 4-byte payload ([rows:2 BE][cols:2 BE]) for a TERMINAL_RESIZE E2E frame. */
export function encodeResizePayload(rows: number, cols: number): Uint8Array {
  const out = new Uint8Array(4);
  const v = new DataView(out.buffer);
  v.setUint16(0, rows);
  v.setUint16(2, cols);
  return out;
}

/** Encode the E2E frame payload [streamID:4 BE][data...] for a TUNNEL_* frame. */
export function encodeTunnelPayload(streamID: number, data?: Uint8Array): Uint8Array {
  const len = data ? data.byteLength : 0;
  const out = new Uint8Array(4 + len);
  new DataView(out.buffer).setUint32(0, streamID);
  if (data) out.set(data, 4);
  return out;
}

/** Encode the payload for a TUNNEL_OPEN E2E frame targeting remotePort on VM loopback. */
export function encodeTunnelOpenPayload(streamID: number, remotePort: number): Uint8Array {
  const p = new Uint8Array(2);
  new DataView(p.buffer).setUint16(0, remotePort);
  return encodeTunnelPayload(streamID, p);
}

/** Encode the payload for a TUNNEL_WINDOW E2E frame. */
export function encodeTunnelWindowPayload(streamID: number, delta: number): Uint8Array {
  const p = new Uint8Array(4);
  new DataView(p.buffer).setUint32(0, delta);
  return encodeTunnelPayload(streamID, p);
}

/** Split an E2E TUNNEL_* frame payload into streamID and data. */
export function decodeTunnelPayload(payload: ArrayBuffer | Uint8Array): { streamID: number; data: Uint8Array } {
  const f = toU8(payload);
  if (f.byteLength < 4) throw new Error("jinn: short tunnel payload");
  const view = new DataView(f.buffer, f.byteOffset, f.byteLength);
  return { streamID: view.getUint32(0), data: f.subarray(4) };
}

interface FileRPCResponse {
  ok?: boolean;
  status?: number;
  code?: string;
  error?: string;
  path?: string;
  entries?: RemoteFileEntry[];
  next_cursor?: string;
  truncated?: boolean;
  entry?: RemoteFileEntry;
  size?: number;
  offset?: number;
  length?: number;
  bytes?: number;
  content_type?: string;
}

interface PendingFileCall {
  resolveResp: (r: FileRPCResponse) => void;
  rejectResp: (e: Error) => void;
  onData?: (chunk: Uint8Array, eof: boolean) => void;
  onError?: (e: Error) => void;
  stream: boolean;
}

class FilesPipeConn {
  private nextID = 1;
  private sendQueue: Promise<void> = Promise.resolve();
  private recvQueue: Promise<void> = Promise.resolve();
  private pending = new Map<number, PendingFileCall>();
  closed = false;
  private closeErr: Error = new Error("jinn: files pipe closed");

  private constructor(private readonly ws: WebSocket, private readonly ch: E2EChannel) {
    ws.addEventListener("message", (ev: MessageEvent) => {
      const raw = ev.data;
      this.recvQueue = this.recvQueue.then(async () => {
        const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw instanceof Blob ? new Uint8Array(await raw.arrayBuffer()) : toU8(raw);
        const f = await this.ch.open(bytes);
        this.dispatch(f.kind, f.data);
      }).catch((e) => {
        this.failAll(e instanceof Error ? e : new Error(String(e)));
        try { this.ws.close(); } catch { /* ignore */ }
      });
    });
    ws.addEventListener("close", () => this.failAll(new Error("jinn: files pipe closed")));
    ws.addEventListener("error", () => this.failAll(new Error("jinn: files pipe error")));
  }

  static async dial(ticket: FilesTicket, kp: E2EKeyPair, WSImpl: typeof WebSocket): Promise<FilesPipeConn> {
    return new Promise<FilesPipeConn>((resolve, reject) => {
      const ws = new WSImpl(pipeURL(ticket));
      ws.binaryType = "arraybuffer";
      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* ignore */ }
        reject(err);
      };
      const onHello = async (ev: MessageEvent) => {
        ws.removeEventListener("message", onHello);
        ws.removeEventListener("error", onErr);
        ws.removeEventListener("close", onClose);
        try {
          const raw = ev.data;
          const hello = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw instanceof Blob ? new Uint8Array(await raw.arrayBuffer()) : toU8(raw);
          const ch = await finishE2EHandshake(kp, ticket.host_pubkey, "files", ticket.run, ticket.ticket, hello);
          settled = true;
          resolve(new FilesPipeConn(ws, ch));
        } catch (e) {
          fail(e instanceof Error ? e : new Error(String(e)));
        }
      };
      const onErr = () => fail(new Error("jinn: files websocket connect failed"));
      const onClose = () => fail(new Error("jinn: files websocket closed before ServerHello"));
      ws.addEventListener("message", onHello);
      ws.addEventListener("error", onErr);
      ws.addEventListener("close", onClose);
    });
  }

  private dispatch(kind: number, payload: Uint8Array): void {
    if (payload.byteLength < 4) return;
    const reqID = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0);
    const body = payload.subarray(4);
    const p = this.pending.get(reqID);
    if (!p) return;

    if (kind === FILE_FRAME_RESP) {
      const resp = JSON.parse(dec.decode(body)) as FileRPCResponse;
      if (!p.stream || !resp.ok) this.pending.delete(reqID);
      p.resolveResp(resp);
      if (p.stream && !resp.ok) p.onError?.(fileRPCError(resp));
    } else if (kind === FILE_FRAME_DATA && body.byteLength >= 1) {
      const eof = (body[0] & FILE_DATA_FLAG_EOF) !== 0;
      const chunk = body.subarray(1);
      if (eof) this.pending.delete(reqID);
      p.onData?.(chunk, eof);
    }
  }

  private failAll(err: Error): void {
    if (this.closed) return;
    this.closed = true;
    this.closeErr = err;
    for (const p of this.pending.values()) {
      p.rejectResp(err);
      p.onError?.(err);
    }
    this.pending.clear();
  }

  sendFrame(kind: number, payload: Uint8Array): Promise<void> {
    if (this.closed) return Promise.reject(this.closeErr);
    const next = this.sendQueue.then(async () => {
      if (this.closed) throw this.closeErr;
      const wire = await this.ch.seal(kind, payload);
      this.ws.send(wire as BufferSource);
    });
    this.sendQueue = next.catch(() => {});
    return next;
  }

  sendReq(req: Record<string, unknown>, stream: boolean, onData?: (chunk: Uint8Array, eof: boolean) => void, onError?: (e: Error) => void): { id: number; resp: Promise<FileRPCResponse> } {
    const id = this.nextID++;
    let resolveResp!: (r: FileRPCResponse) => void;
    let rejectResp!: (e: Error) => void;
    const resp = new Promise<FileRPCResponse>((res, rej) => { resolveResp = res; rejectResp = rej; });
    if (this.closed) {
      rejectResp(this.closeErr);
      return { id, resp };
    }
    this.pending.set(id, { resolveResp, rejectResp, onData, onError, stream });
    const body = enc.encode(JSON.stringify(req));
    const frame = new Uint8Array(4 + body.byteLength);
    new DataView(frame.buffer).setUint32(0, id);
    frame.set(body, 4);
    this.sendFrame(FILE_FRAME_REQ, frame).catch((e) => {
      this.pending.delete(id);
      rejectResp(e instanceof Error ? e : new Error(String(e)));
    });
    return { id, resp };
  }

  sendData(reqID: number, eof: boolean, chunk: Uint8Array): Promise<void> {
    const frame = new Uint8Array(5 + chunk.byteLength);
    new DataView(frame.buffer).setUint32(0, reqID);
    frame[4] = eof ? FILE_DATA_FLAG_EOF : 0;
    frame.set(chunk, 5);
    return this.sendFrame(FILE_FRAME_DATA, frame);
  }

  cancelPending(reqID: number): void {
    this.pending.delete(reqID);
  }

  close(): void {
    this.failAll(new Error("jinn: files session closed"));
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

function fileRPCError(resp: FileRPCResponse): JinnError {
  return new JinnError(resp.status || 500, resp.error || resp.code || `files error ${resp.status || 500}`, resp.code || "");
}

/**
 * End-to-end encrypted files session against the VM's jinn-guest via wss://ssh.usejinn.com/pipe.
 * Deduplicates concurrent reconnects and retries once if the pipe closes.
 * Call `close()` when done to release the VM's activity lease immediately.
 */
export class FilesClient {
  private conn: FilesPipeConn | null = null;
  private opening: Promise<FilesPipeConn> | null = null;

  private constructor(
    private readonly openTicket: (clientPub: string) => Promise<FilesTicket>,
    private readonly WSImpl: typeof WebSocket,
  ) {}

  /** Open a new E2E files session immediately from a ticket-minting function. */
  static async connect(
    openTicket: (clientPub: string) => Promise<FilesTicket>,
    opts: { WebSocket?: typeof WebSocket } = {},
  ): Promise<FilesClient> {
    const WSImpl = opts.WebSocket ?? globalThis.WebSocket;
    if (!WSImpl) throw new Error("jinn: global WebSocket is unavailable (requires Node 22+ or browser)");
    const fc = new FilesClient(openTicket, WSImpl);
    await fc.ensureConn(null);
    return fc;
  }

  private async ensureConn(stale: FilesPipeConn | null): Promise<FilesPipeConn> {
    if (this.conn && this.conn !== stale && !this.conn.closed) return this.conn;
    if (this.opening) return this.opening;
    this.opening = (async () => {
      if (this.conn) { this.conn.close(); this.conn = null; }
      const kp = await generateE2EKeyPair();
      const ticket = await this.openTicket(kp.publicKeyB64);
      const c = await FilesPipeConn.dial(ticket, kp, this.WSImpl);
      this.conn = c;
      return c;
    })();
    try {
      return await this.opening;
    } finally {
      this.opening = null;
    }
  }

  private async rpc(req: Record<string, unknown>, signal?: AbortSignal): Promise<FileRPCResponse> {
    let stale: FilesPipeConn | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal?.throwIfAborted();
      const c: FilesPipeConn = await raceAbort(this.ensureConn(stale), signal);
      try {
        const { id, resp } = c.sendReq(req, false);
        const r = await raceAbort(resp, signal, () => c.cancelPending(id));
        if (!r.ok) throw fileRPCError(r);
        return r;
      } catch (e) {
        if (signal?.aborted || e instanceof JinnError || attempt > 0) throw e;
        stale = c;
      }
    }
    throw new Error("jinn: files pipe closed");
  }

  /** List one page of entries in `path`. */
  async list(path: string, opts: { cursor?: string; limit?: number; signal?: AbortSignal } = {}): Promise<RemoteFileList> {
    const r = await this.rpc({ op: "list", path, cursor: opts.cursor, limit: opts.limit }, opts.signal);
    return { entries: r.entries ?? [], next_cursor: r.next_cursor };
  }

  /** List every entry in `path` across all pages. */
  async listAll(path: string, signal?: AbortSignal): Promise<RemoteFileEntry[]> {
    const all: RemoteFileEntry[] = [];
    let cursor = "";
    while (true) {
      signal?.throwIfAborted();
      const page = await this.list(path, { cursor, signal });
      all.push(...page.entries);
      if (!page.next_cursor) return all;
      cursor = page.next_cursor;
    }
  }

  /** Stat metadata for `path`. */
  async stat(path: string, signal?: AbortSignal): Promise<RemoteFileEntry> {
    const r = await this.rpc({ op: "stat", path }, signal);
    if (!r.entry) throw new Error("jinn: empty stat response");
    return r.entry;
  }

  /** Stream `path` as a Fetch Response (supports optional byte range). */
  async readStream(path: string, opts: { offset?: number; length?: number; signal?: AbortSignal } = {}): Promise<Response> {
    const offset = opts.offset ?? 0;
    const length = opts.length ?? 0;
    const signal = opts.signal;
    let stale: FilesPipeConn | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal?.throwIfAborted();
      const c: FilesPipeConn = await raceAbort(this.ensureConn(stale), signal);
      let ctrl!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start(controller) { ctrl = controller; } });
      let reqID = 0;
      const onStreamAbort = () => {
        if (reqID) c.cancelPending(reqID);
        try { ctrl.error(abortError(signal!)); } catch { /* ignore */ }
      };
      try {
        const sent = c.sendReq(
          { op: "read", path, offset, length },
          true,
          (chunk, eof) => {
            if (chunk.byteLength > 0) ctrl.enqueue(chunk.slice());
            if (eof) {
              signal?.removeEventListener("abort", onStreamAbort);
              ctrl.close();
            }
          },
          (err) => {
            signal?.removeEventListener("abort", onStreamAbort);
            try { ctrl.error(err); } catch { /* ignore */ }
          },
        );
        reqID = sent.id;
        signal?.addEventListener("abort", onStreamAbort, { once: true });
        const r = await raceAbort(sent.resp, signal, onStreamAbort);
        if (!r.ok) {
          signal?.removeEventListener("abort", onStreamAbort);
          if (r.status === 416 && (offset > 0 || length > 0)) return new Response(new Uint8Array(), { status: 200 });
          throw fileRPCError(r);
        }
        return new Response(stream, {
          status: 200,
          headers: r.content_type ? { "Content-Type": r.content_type } : undefined,
        });
      } catch (e) {
        signal?.removeEventListener("abort", onStreamAbort);
        if (signal?.aborted || e instanceof JinnError || attempt > 0) throw e;
        stale = c;
      }
    }
    throw new Error("jinn: files pipe closed");
  }

  /** Read `path` (or a byte range of it) into a Uint8Array. */
  async read(path: string, opts: { offset?: number; length?: number; signal?: AbortSignal } = {}): Promise<Uint8Array> {
    const res = await this.readStream(path, opts);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Write bytes or UTF-8 text to `path`. Set `overwrite: true` to replace an existing file atomically. */
  async write(path: string, data: Uint8Array | string, opts: { overwrite?: boolean; signal?: AbortSignal } = {}): Promise<void> {
    const body = typeof data === "string" ? enc.encode(data) : data;
    const signal = opts.signal;
    let stale: FilesPipeConn | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal?.throwIfAborted();
      const c: FilesPipeConn = await raceAbort(this.ensureConn(stale), signal);
      try {
        const { id, resp } = c.sendReq({ op: "write", path, overwrite: !!opts.overwrite }, false);
        resp.catch(() => {}); // handled below if sendData throws or pipe drops mid-stream
        const chunkSize = 32 * 1024;
        if (body.byteLength === 0) {
          await raceAbort(c.sendData(id, true, new Uint8Array(0)), signal, () => c.close());
        } else {
          for (let off = 0; off < body.byteLength; off += chunkSize) {
            if (signal?.aborted) {
              c.close();
              signal.throwIfAborted();
            }
            const end = Math.min(off + chunkSize, body.byteLength);
            await raceAbort(c.sendData(id, end >= body.byteLength, body.subarray(off, end)), signal, () => c.close());
          }
        }
        const r = await raceAbort(resp, signal, () => c.cancelPending(id));
        if (!r.ok) throw fileRPCError(r);
        return;
      } catch (e) {
        if (signal?.aborted || e instanceof JinnError || attempt > 0) throw e;
        stale = c;
      }
    }
  }

  /** Download an E2E encrypted zip archive of the named files in `dir`. */
  async archive(dir: string, files: string[], signal?: AbortSignal): Promise<Uint8Array> {
    let stale: FilesPipeConn | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal?.throwIfAborted();
      const c: FilesPipeConn = await raceAbort(this.ensureConn(stale), signal);
      const chunks: Uint8Array[] = [];
      let resolveDone!: () => void;
      let rejectDone!: (e: Error) => void;
      const done = new Promise<void>((res, rej) => { resolveDone = res; rejectDone = rej; });
      done.catch(() => {});
      try {
        const { id, resp } = c.sendReq(
          { op: "archive", dir, files },
          true,
          (chunk, eof) => {
            if (chunk.byteLength > 0) chunks.push(chunk.slice());
            if (eof) resolveDone();
          },
          (err) => rejectDone(err),
        );
        const r = await raceAbort(resp, signal, () => c.cancelPending(id));
        if (!r.ok) throw fileRPCError(r);
        await raceAbort(done, signal, () => c.cancelPending(id));
        return concatBytes(...chunks);
      } catch (e) {
        if (signal?.aborted || e instanceof JinnError || attempt > 0) throw e;
        stale = c;
      }
    }
    throw new Error("jinn: files pipe closed");
  }

  /** Close the E2E files pipe and release the VM's activity lease. */
  async close(): Promise<void> {
    if (this.conn) {
      this.conn.close();
      this.conn = null;
    }
  }
}
