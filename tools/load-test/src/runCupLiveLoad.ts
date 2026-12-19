import process from "node:process";
import { createInterface } from "node:readline";

import { cup, PROTOCOL_VERSION } from "@domino-poker/shared";
import { WebSocket } from "ws";

import { CupLiveMirror } from "./cupLiveMirror.js";
import { percentile } from "./metrics.js";

/**
 * The cup's live topics under load: N `cup1` clients, each signed in as one
 * player of a cup in play, each subscribed to summary, the stage being played,
 * the race and its own `me`. When the summary says a new stage is played, a
 * client asks for that stage, as a player's screen would.
 *
 * Driven by whoever runs the server (apps/server/test/load): it reads lines on
 * stdin and writes one JSON line per event on stdout.
 *   stdout {"event":"ready"}   every client holds all four topics
 *   stdin  verify              compare every client with a fresh connection, report, exit
 *
 *   node dist/runCupLiveLoad.js --url=ws://127.0.0.1:PORT/ws --users=c0001,c0002,...
 */

interface Args {
  readonly url: string;
  readonly users: readonly string[];
  readonly token: (userId: string) => string;
}

function parseArgs(argv: readonly string[]): Args {
  const flags = new Map(argv.flatMap((arg) => {
    const match = /^--([^=]+)=(.*)$/u.exec(arg);
    return match ? [[match[1]!, match[2]!] as const] : [];
  }));
  const url = flags.get("url");
  const users = flags.get("users")?.split(",").filter((user) => user.length > 0) ?? [];
  if (url === undefined || users.length === 0) {
    throw new Error("Usage: runCupLiveLoad --url=ws://host:port/ws --users=a,b,c");
  }
  const prefix = flags.get("tokenPrefix") ?? "token-of-";
  return { url, users, token: (userId) => `${prefix}${userId}` };
}

const PING_MS = 5_000;

const say = (line: Record<string, unknown>): void => {
  process.stdout.write(`${JSON.stringify(line)}\n`);
};

/** Bytes received, summed over all clients, by whole second since the start. */
const bytesBySecond: number[] = [];
const started = Date.now();
/** Bytes received by kind of frame: `CUP_DELTA stage:0`, `CUP_SNAPSHOT me`, ... */
const bytesByKind = new Map<string, number>();
const count = (bytes: number): void => {
  const second = Math.floor((Date.now() - started) / 1000);
  bytesBySecond[second] = (bytesBySecond[second] ?? 0) + bytes;
};

class Client {
  readonly mirror = new CupLiveMirror();
  frames = 0;
  closed: number | undefined;
  /** When the summary said a stage began that this client did not hold yet, by stage. */
  readonly stageSeenAt = new Map<number, number>();
  /** How long from then until the stage arrived whole, by stage. */
  readonly stageLatency = new Map<number, number>();
  private socket: WebSocket | undefined;
  private stage: number | undefined;
  private pings: ReturnType<typeof setInterval> | undefined;

  constructor(
    readonly userId: string | undefined,
    private readonly args: Args,
    private readonly topicsFor: (stage: number) => string[]
  ) {}

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.args.url);
      this.socket = socket;
      socket.on("open", () => {
        socket.send(
          JSON.stringify({
            type: "HELLO",
            protocolVersion: PROTOCOL_VERSION,
            clientBuild: "cup-live-load",
            clientId: `cup-live-${this.userId ?? "guest"}-${Math.random().toString(36).slice(2)}`,
            ...(this.userId !== undefined ? { authToken: this.args.token(this.userId) } : {}),
            capabilities: [cup.CUP_CAPABILITY]
          })
        );
      });
      socket.on("message", (raw: Buffer) => {
        count(raw.length);
        const frame = JSON.parse(raw.toString("utf8")) as { readonly type: string; readonly topic?: string };
        const kind = `${frame.type} ${frame.topic ?? ""}`.trim();
        bytesByKind.set(kind, (bytesByKind.get(kind) ?? 0) + raw.length);
        if (frame.type === "WELCOME") {
          this.subscribe(0);
          // As a real client: a connection that says nothing is taken for dead.
          this.pings = setInterval(() => socket.send(JSON.stringify({ type: "PING", clientTime: Date.now() })), PING_MS);
          resolve();
          return;
        }
        if (this.mirror.take(frame)) {
          this.frames += 1;
          this.afterTopic();
        }
      });
      socket.on("close", (code) => {
        clearInterval(this.pings);
        this.closed = code;
      });
      socket.on("error", reject);
    });
  }

  holdsAll(): boolean {
    return this.topicsFor(this.stage ?? 0).every((topic) => this.mirror.held(topic) !== undefined);
  }

  close(): void {
    clearInterval(this.pings);
    this.socket?.close();
  }

  private subscribe(stage: number): void {
    this.stage = stage;
    const topics = this.topicsFor(stage);
    this.socket?.send(JSON.stringify({ type: "CUP_SUBSCRIBE", topics, have: this.mirror.have(topics) }));
  }

  private afterTopic(): void {
    const current = this.mirror.currentStage();
    if (current !== undefined && current !== this.stage) {
      this.stageSeenAt.set(current, Date.now());
      this.subscribe(current);
    }
    const stage = this.stage ?? 0;
    const seen = this.stageSeenAt.get(stage);
    if (seen !== undefined && !this.stageLatency.has(stage) && this.mirror.held(`stage:${stage}`) !== undefined) {
      this.stageLatency.set(stage, Date.now() - seen);
    }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(done: () => boolean, timeoutMs: number): Promise<boolean> {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(50)) {
    if (done()) return true;
  }
  return done();
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const players = (stage: number): string[] => ["summary", `stage:${stage}`, "race", "me"];
  const clients = args.users.map((userId) => new Client(userId, args, players));
  for (let from = 0; from < clients.length; from += 100) {
    await Promise.all(clients.slice(from, from + 100).map((client) => client.open()));
  }
  const ready = await until(() => clients.every((client) => client.holdsAll()), 60_000);
  say({ event: "ready", ok: ready, clients: clients.length, ms: Date.now() - started });

  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    if (line.trim() === "verify") break;
  }
  say({ event: "report", ...(await verify(args, clients)) });
  lines.close();
  for (const client of clients) client.close();
  process.exit(0);
}

/** Every client's topics against those of a connection that has just come: equal, or stale. */
async function verify(args: Args, clients: readonly Client[]): Promise<Record<string, unknown>> {
  const stage = clients[0]?.mirror.currentStage() ?? 0;
  const shared = ["summary", `stage:${stage}`, "race"];
  const fresh = new Client(undefined, args, () => shared);
  await fresh.open();
  await until(() => shared.every((topic) => fresh.mirror.held(topic) !== undefined), 10_000);
  const same = (client: Client, topic: string, by: Client): boolean => JSON.stringify(client.mirror.held(topic)?.data) === JSON.stringify(by.mirror.held(topic)?.data);
  const stale = clients.filter((client) => !shared.every((topic) => same(client, topic, fresh))).length;

  // `me` of a sample of accounts against a fresh connection of the same account.
  const sample = clients.filter((_client, index) => index % Math.max(1, Math.floor(clients.length / 25)) === 0);
  let staleMe = 0;
  for (const client of sample) {
    const again = new Client(client.userId, args, () => ["me"]);
    await again.open();
    await until(() => again.mirror.held("me") !== undefined, 10_000);
    if (!same(client, "me", again)) staleMe += 1;
    again.close();
  }
  fresh.close();

  const latencies = clients.flatMap((client) => [...client.stageLatency.values()]).sort((a, b) => a - b);
  const seen = clients.flatMap((client) => [...client.stageSeenAt.values()]);
  const firstSeen = Math.min(...seen);
  const lastDone = Math.max(...clients.flatMap((client) => [...client.stageSeenAt].map(([at, since]) => since + (client.stageLatency.get(at) ?? 0))));
  const burstFrom = Math.floor((firstSeen - started) / 1000);
  const burstTo = Math.floor((lastDone - started) / 1000);
  return {
    clients: clients.length,
    stage,
    stale,
    staleMe,
    meSample: sample.length,
    gaps: clients.reduce((sum, client) => sum + client.mirror.gaps, 0),
    closed: clients.filter((client) => client.closed !== undefined).length,
    frames: clients.reduce((sum, client) => sum + client.frames, 0),
    bytesBySecond: Array.from(bytesBySecond, (bytes) => bytes ?? 0),
    bytesByKind: Object.fromEntries([...bytesByKind].sort((a, b) => b[1] - a[1])),
    stageChange: {
      clients: latencies.length,
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      maxMs: latencies.at(-1) ?? 0,
      windowMs: seen.length === 0 ? 0 : lastDone - firstSeen,
      bytes: bytesBySecond.slice(burstFrom, burstTo + 1).reduce((sum, bytes) => sum + (bytes ?? 0), 0)
    }
  };
}

main().catch((error: unknown) => {
  say({ event: "failed", error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
