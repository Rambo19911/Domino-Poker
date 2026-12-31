import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { PROTOCOL_VERSION } from "@domino-poker/shared";
import { WebSocket } from "ws";

import { newcomer } from "../../../../tests/e2e/newcomer.js";
import { cupEventKind } from "../../src/cup/cupJournal.js";

export interface Release {
  /** What the report calls it. */
  readonly name: string;
  /** Where it is built. */
  readonly directory: string;
  /** What is loaded into its server before its own code, after the leash, by its address; and settings of its own. */
  readonly preload?: string;
  readonly settings?: Readonly<Record<string, string>>;
}

export interface Account {
  readonly name: string;
  readonly token: string;
}

/** The game server of a release, as a player's page meets it. */
export interface Server {
  /** A new account. Its name is `name` and a number. */
  register(name: string): Promise<Account>;
  /** The account signs in with its password. */
  signIn(account: Account): Promise<Account>;
  /** What the server answers the account: to a GET, or with a `body` to a POST. A refusal is an error. */
  ask<Answer>(account: Account, path: string, body?: unknown, method?: string): Promise<Answer>;
  /** The same for whoever these headers say. */
  send<Answer>(headers: Readonly<Record<string, string>>, path: string, body?: unknown, method?: string): Promise<Answer>;
  /** The account opens the game: from now on it is online, for half a minute if nobody opens it again. */
  visit(account: Account): Promise<void>;
  /** A line to the tables (`/ws`) or to friends (`/ws/social`), open, and nothing said on it yet. */
  line(path: "/ws" | "/ws/social"): Promise<WebSocket>;
  /** Everything it has said so far. */
  log(): string;
  /** What of it were errors. The Weekly Challenge tells its good news in the same place: that is left out. */
  errors(): string;
  /** A word to what was loaded into it before its own code (`Release.preload`). */
  tell(message: object): void;
  /** As an update stops it: it returns what it holds and writes down what it knows. */
  stop(): Promise<void>;
  /** Stops it and starts the same release once more. What it has said before is kept. `at`: the moment its clock shows then, if not that of now. */
  restart(at?: number): Promise<void>;
}

/** Twice as long as the updater waits for a release to be up. A busy computer makes a server slow, not this slow. */
const HANGS_MS = 120_000;
const PASSWORD = "way-back-test-1";

export const LEASH = new URL("./leash.mjs", import.meta.url).href;
/** No `.env` lies here. */
const HERE = fileURLToPath(new URL(".", import.meta.url));
/** What any program needs of this computer. A server gets no other setting of it. */
const OF_THIS_COMPUTER = ["PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "HOME"];
/** As on the live site. The warnings are Node's own, not the server's. */
const LIVE_SITE = { NODE_ENV: "production", NODE_NO_WARNINGS: "1", SERVER_HOST: "127.0.0.1", TRUST_PROXY: "true", CUP_MODE: "on", CLASSIC_MODE: "on", CLASSIC_FIVES: "on" };
/** Without these there is no admin's panel. Nobody signs in with the password (`admin.ts`), and no mail goes out (`leash.mjs`). */
const PANEL = { ADMIN_PASSWORD_HASH: "of no password", ADMIN_EMAIL: "admin@example.test", RESEND_API_KEY: "of no account", EMAIL_FROM: "game@example.test" };

/** Resolves when it answers. An error names the release and ends with what its server said last. */
export async function startServer(release: Release, databaseUrl: string, hangsMs = HANGS_MS, at?: number): Promise<Server> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const run = launch(release, { SERVER_PORT: String(port), DATABASE_URL: databaseUrl, ...(at === undefined ? {} : { WAY_BACK_AHEAD_MS: String(at - Date.now()) }) });
  const failed = async (what: string): Promise<Error> => {
    run.child.kill("SIGKILL");
    await run.end;
    return new Error(`${release.name} ${what}.\n${lastLines(run.log)}`);
  };

  const problem = await problemOf(run, origin, hangsMs);
  // Another program took the port meanwhile. That says nothing of the release.
  if (problem !== undefined && run.log.includes("EADDRINUSE")) return startServer(release, databaseUrl, hangsMs, at);
  if (problem !== undefined) throw await failed(`did not start: ${problem}`);

  const server: Server = {
    ...player(origin),
    log: () => run.log,
    errors: () => run.errors.split(/(?<=\n)/u).filter((line) => !isCupNews(line)).join(""),
    tell: (message) => void run.child.send(message),
    stop: async () => {
      if (run.ended !== undefined) throw await failed(`did not go on: ${run.ended}`);
      // One that has just ended by itself hears nothing any more.
      run.child.send("stop", () => undefined);
      await Promise.race([run.end, sleep(hangsMs, undefined, { ref: false })]);
      if (run.ended === undefined) throw await failed(`did not stop in ${hangsMs / 1_000} s`);
    },
    restart: async (next) => {
      const { stop, log, errors, restart } = server;
      await stop();
      const again = await startServer(release, databaseUrl, hangsMs, next);
      Object.assign(server, again, { restart, log: () => log() + again.log(), errors: () => errors() + again.errors() });
    }
  };
  return server;
}

/** The challenge went on as it should: it has begun, a round is over, a table is open again after a new start. */
const isCupNews = (line: string): boolean => line.startsWith("[cup] ") && ["info", "recovery"].includes(cupEventKind(line));

interface Run {
  readonly child: ChildProcess;
  log: string;
  errors: string;
  /** How, once it has. */
  ended: string | undefined;
  readonly end: Promise<void>;
}

function launch(release: Release, settings: Readonly<Record<string, string>>): Run {
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => OF_THIS_COMPUTER.includes(name.toUpperCase())));
  const before = [LEASH, ...(release.preload === undefined ? [] : [release.preload])].flatMap((script) => ["--import", script]);
  const child = spawn(process.execPath, [...before, join(release.directory, "apps/server/dist/index.js")], {
    cwd: HERE,
    env: { ...own, ...LIVE_SITE, ...PANEL, ...release.settings, ...settings },
    stdio: ["ignore", "pipe", "pipe", "ipc"]
  });
  // Not "exit": what it said last is read by then.
  const end = once(child, "close").then(([code, signal]) => {
    run.ended = `it ended with ${code ?? signal}`;
  });
  const run: Run = { child, log: "", errors: "", ended: undefined, end };
  for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding("utf8").on("data", (chunk: string) => (run.log += chunk));
  child.stderr!.on("data", (chunk: string) => (run.errors += chunk));
  return run;
}

/** Why the server is not up, or `undefined` as soon as it is. */
async function problemOf(run: Run, origin: string, hangsMs: number): Promise<string | undefined> {
  const limit = Date.now() + hangsMs;
  for (;;) {
    const health = await healthOf(origin);
    if (health === "200") return undefined;
    if (run.ended !== undefined) return run.ended;
    if (Date.now() > limit) return `after ${hangsMs / 1_000} s /health gives ${health}`;
    await sleep(100);
  }
}

const healthOf = (origin: string): Promise<string> =>
  fetch(`${origin}/health`, { signal: AbortSignal.timeout(5_000) }).then(
    async (response) => (response.ok ? "200" : `${response.status} ${await response.text()}`),
    () => "no answer"
  );

/** An error of the database alone takes thirty. */
export const lastLines = (log: string): string => `The last lines of its server:\n${log.trimEnd().split("\n").slice(-60).join("\n")}`;

/** All accounts of a run are in one database. */
let accounts = 0;

function player(origin: string): Pick<Server, "register" | "signIn" | "ask" | "send" | "visit" | "line"> {
  const send: Server["send"] = async <Answer>(headers: Readonly<Record<string, string>>, path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const response = await fetch(origin + path, {
      method,
      signal: AbortSignal.timeout(HANGS_MS),
      headers: { ...newcomer(), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} was answered with ${response.status} ${text}`);
    return JSON.parse(text) as Answer;
  };
  const enter = async (path: string, name: string, more = {}): Promise<Account> => {
    const { token } = await send<{ token: string }>({}, path, { username: name, password: PASSWORD, ...more });
    return { name, token };
  };
  const line: Server["line"] = async (path) => {
    const socket = new WebSocket(origin.replace("http", "ws") + path, { headers: newcomer(), handshakeTimeout: HANGS_MS });
    await once(socket, "open");
    return socket;
  };
  return {
    register: (name) => {
      const username = `${name}-${(accounts += 1)}`;
      return enter("/auth/register", username, { email: `${username}@example.test` });
    },
    signIn: ({ name }) => enter("/auth/login", name),
    ask: ({ token }, path, body, method) => send({ authorization: `Bearer ${token}` }, path, body, method),
    send,
    line,
    visit: async ({ name, token }) => {
      const social = await line("/ws/social");
      social.send(JSON.stringify({ type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "way-back", clientId: name, authToken: token }));
      const [answer] = (await once(social, "message")) as [Buffer];
      social.close();
      const { type } = JSON.parse(answer.toString()) as { type: string };
      if (type !== "WELCOME") throw new Error(`${name} came and was told ${type}`);
    }
  };
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  return port;
}
