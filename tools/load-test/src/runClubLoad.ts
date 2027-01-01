import { fork } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { cpus, freemem } from "node:os";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import type { PublicKey } from "@domino-poker/shared";

import type { Answer } from "./answering.js";
import { summarizeLatencies } from "./metrics.js";
import type { Club, Done } from "./runClubPeople.js";
import type { Everybody, Heard, LoadAccount } from "./runSocialLoad.js";
import type { ServerUse } from "./serverProbe.js";

/**
 * Everything of the club at once: tables that play without a pause, a thousand pages that are only open, the day of the
 * league, letters and windows that are opened, and behind them the Analyst with the games that end. Two versions can be
 * compared, each on an empty PostgreSQL of its own, which it fills:
 *
 *   npm run build:server && npm run build -w @domino-poker/load-test
 *   node tools/load-test/dist/runClubLoad.js --database=postgres://... [--of=<folder of another built version>]
 *
 * On Windows with the database in Docker each question to it takes some 40 ms on a busy computer, and only that is measured:
 * there it is run in a container beside the database.
 *
 * What a version does not know yet (letters, a window) is left out there, and said. Nothing is right or wrong here: it
 * prints numbers, and how busy the computer was, for they mean little on one that has other work.
 */

const { values: options } = parseArgs({
  options: {
    of: { type: "string", default: fileURLToPath(new URL("../../..", import.meta.url)) },
    database: { type: "string" },
    seconds: { type: "string", default: "180" },
    /** Before it is measured: by then the league's players are there. The first games at the tables end soon after. */
    warm: { type: "string", default: "150" },
    pages: { type: "string", default: "1000" },
    tables: { type: "string", default: "75" },
    league: { type: "string", default: "150" },
    /** Before each play, in ms; 0: nobody ever thinks, which no club does. */
    thinks: { type: "string", default: "2000" },
    writers: { type: "string", default: "100" }
  }
});
const { database } = options;
if (database === undefined) throw new Error("--database=postgres://... is missing: an empty one.");
const PAGES = Number(options.pages);
const FRIENDS = 100;
/** To a team. The teams are of the accounts from the last one back. */
const MEMBERS = 5;
const TEAMS = Math.floor(PAGES / 2 / MEMBERS);

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const say = (line: string): void => void process.stdout.write(`${line}\n`);
/** So long something may take to start, on a computer that has other work too. */
const STARTS_MS = 300_000;

/** A process that answers questions (`answerQuestions`). */
function start(script: string, execArgv: readonly string[] = [], env: NodeJS.ProcessEnv = process.env) {
  const child = fork(script, { execArgv: [...execArgv], env, cwd: fileURLToPath(new URL(".", import.meta.url)), stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let errors = "";
  child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (errors += chunk));
  const waiting = new Map<number, (said: Answer) => void>();
  child.on("message", (said: Answer) => waiting.get(said.id)?.(said));
  const end = once(child, "close").then(() => waiting.forEach((tell, id) => tell({ id, error: `the process has ended\n${errors.slice(-2_000)}` })));
  let asked = 0;
  return {
    pid: child.pid,
    end,
    errors: () => errors,
    kill: () => void child.kill(),
    ask: <Said = void>(ask: string, value?: unknown) =>
      new Promise<Said>((done, fail) => {
        const id = (asked += 1);
        waiting.set(id, (said) => {
          waiting.delete(id);
          if ("error" in said) fail(new Error(`${ask}: ${said.error}`));
          else done(said.answer as Said);
        });
        child.send({ id, ask, value }, () => undefined);
      })
  };
}
type Helper = ReturnType<typeof start>;

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  return port;
}

interface Database {
  connect(): Promise<void>;
  query<Row>(text: string): Promise<{ readonly rows: readonly Row[] }>;
  end(): Promise<void>;
}
// The server's own: this package has no other use for one.
const { Client } = createRequire(resolve(options.of, "apps/server/package.json"))("pg") as { readonly Client: new (to: { readonly connectionString: string }) => Database };
const sql = new Client({ connectionString: database });
const numberOf = async (question: string): Promise<number> => Number((await sql.query<{ readonly n: string }>(question)).rows[0]!.n);

async function untilSo(isSo: () => Promise<boolean>, what: string): Promise<void> {
  for (const end = Date.now() + STARTS_MS; !(await isSo()); await sleep(300)) if (Date.now() > end) throw new Error(`${what} has not started in ${STARTS_MS / 1_000} s`);
}

/** Accounts with a page are friends of the fifty before and the fifty after them in a ring, and half of them are in a team. */
async function register(): Promise<readonly LoadAccount[]> {
  const now = Date.now();
  const firstMember = PAGES - TEAMS * MEMBERS;
  await sql.query(`
    INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at, public_key)
      SELECT 'load-' || n, 'Load ' || n, 'load ' || n, 'x', 'avatar-01', ${now}, ${now}, md5('key ' || n) FROM generate_series(0, ${PAGES - 1}) n;
    INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at)
      SELECT encode(sha256(('token of ' || id)::bytea), 'hex'), id, ${now}, ${now}, ${now + 30 * 86_400_000} FROM users;
    INSERT INTO coin_balances (user_id, balance, updated_at) SELECT id, 5000, ${now} FROM users;
    INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) SELECT 'signup-' || id, id, 5000, 'signup', id, ${now} FROM users;
    INSERT INTO friendships (user_a, user_b, asked_by, state, created_at, accepted_at)
      SELECT least(a, b), greatest(a, b), a, 'friends', ${now}, ${now}
        FROM (SELECT 'load-' || n AS a, 'load-' || (n + k) % ${PAGES} AS b FROM generate_series(0, ${PAGES - 1}) n, generate_series(1, ${FRIENDS / 2}) k) pair;
    INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at)
      SELECT 'team-' || t, 'Team ' || t, 'team ' || t, 'T' || t, 't' || t, '3-7-12-4-11-2-v1', 'load-' || ${firstMember} + t * ${MEMBERS}, 'code-' || t,
             to_char(now() AT TIME ZONE 'UTC' - interval '1 day', 'YYYYMMDD'), ${now} FROM generate_series(0, ${TEAMS - 1}) t;
    INSERT INTO team_members (user_id, team_id, joined_at)
      SELECT 'load-' || ${firstMember} + n, 'team-' || n / ${MEMBERS}, ${now} FROM generate_series(0, ${TEAMS * MEMBERS - 1}) n;
    ANALYZE`);
  const { rows } = await sql.query<{ readonly key: PublicKey }>(`SELECT public_key AS key FROM users ORDER BY substr(id, 6)::int`);
  const friendsOf = (n: number): number[] => Array.from({ length: FRIENDS / 2 }, (_, k) => [(n + k + 1) % PAGES, (n + PAGES - k - 1) % PAGES]).flat();
  return rows.map(({ key }, n) => ({ token: `token of load-${n}`, key, friends: friendsOf(n) }));
}

/** The time of all processors so far, and the part of it in which they had nothing to do. */
function computerTime(): { readonly all: number; readonly idle: number } {
  const times = cpus().map(({ times: { user, nice, sys, idle, irq } }) => ({ all: user + nice + sys + idle + irq, idle }));
  return { all: times.reduce((sum, { all }) => sum + all, 0), idle: times.reduce((sum, { idle }) => sum + idle, 0) };
}

const ms = (value: number): string => value.toFixed(value < 10 ? 1 : 0);

function reportAnswers({ answers, refused, ended }: Done): void {
  say("| answer | how many | median, ms | 99 of 100, ms | slowest, ms |\n| --- | --- | --- | --- | --- |");
  const rows = Object.entries(answers).map(([what, samples]) => ({ what, ...summarizeLatencies(samples) }));
  for (const { what, count, p50Ms, p99Ms, maxMs } of rows.sort((a, b) => b.p99Ms - a.p99Ms)) say(`| ${what} | ${count} | ${ms(p50Ms)} | ${ms(p99Ms)} | ${ms(maxMs)} |`);
  const all = summarizeLatencies(Object.values(answers).flat());
  say(`| all | ${all.count} | ${ms(all.p50Ms)} | ${ms(all.p99Ms)} | ${ms(all.maxMs)} |`);
  say(`ended: ${JSON.stringify(ended)}; refused or lost: ${JSON.stringify(refused)}`);
}

/** How far the work is that waits for the process beside the server: the games the Analyst has judged, and the league's bots. */
async function workedOut(): Promise<string> {
  const played = await numberOf(`SELECT COUNT(*) AS n FROM player_game_results`);
  const hasAnalyst = (await numberOf(`SELECT COUNT(to_regclass('match_verdicts')) AS n`)) > 0;
  const judged = hasAnalyst ? `${await numberOf(`SELECT COUNT(*) AS n FROM match_verdicts WHERE state = 'done'`)} of them judged by the Analyst` : "no Analyst on this server";
  const bots = (await sql.query<{ readonly bots: string }>(`SELECT bots::text FROM league_days`)).rows.map((day) => day.bots);
  return `games written down for a player: ${played}, ${judged}; bots of ${bots.length} groups of the league: ${bots.join(" ")}`;
}

async function measure(server: Helper, people: Helper, pages: Helper): Promise<void> {
  const seconds = Number(options.seconds);
  say(`warming up; ${await sleep(Number(options.warm) * 1_000).then(workedOut)}`);
  /** What is in use once the garbage is out: whether that grows is seen only so. */
  const keptMb = async (): Promise<string> => ms((await server.ask<ServerUse>("use", { clean: true })).heapMb!);
  const keptBefore = await keptMb();
  await Promise.all([people.ask("done"), pages.ask("heard")]);
  const computer = computerTime();
  await sleep(seconds * 1_000);
  const use = await server.ask<ServerUse>("use", { clean: false });
  const [done, heard, later] = [await people.ask<Done>("done"), await pages.ask<Heard>("heard"), computerTime()];
  reportAnswers(done);
  say(`server: ${ms((use.processorMs / use.seconds) / 10)} % of one processor, its thread at work ${ms(use.busy * 100)} %, stood still ${ms(use.stoodStillMs)} ms at most, garbage ${ms(use.garbage.longestMs)} ms at most, memory ${ms(use.rssMb)} MB, kept without garbage ${keptBefore} MB at first and ${await keptMb()} MB at last`);
  say(`open pages heard ${heard.messages} messages, ${ms(heard.bytes / 1e6)} MB; lines lost: ${heard.closed}`);
  say(`computer: ${ms((1 - (later.idle - computer.idle) / (later.all - computer.all)) * 100)} % of ${cpus().length} processors busy, ${ms(freemem() / 1e6)} MB free`);
  say(await workedOut());
}

async function run(): Promise<void> {
  const root = resolve(options.of);
  const port = await freePort();
  const helpers: Helper[] = [];
  const begin = (...what: Parameters<typeof start>): Helper => {
    const helper = start(...what);
    helpers.push(helper);
    return helper;
  };
  const beside = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
  try {
    const live = { NODE_ENV: "production", SERVER_HOST: "127.0.0.1", TRUST_PROXY: "true", CUP_MODE: "on", CLASSIC_MODE: "on", CLASSIC_FIVES: "on", PRE_GAME_DELAY_MS: "0" };
    const from = Date.now();
    const env = { ...process.env, ...live, SERVER_PORT: String(port), DATABASE_URL: database };
    const server = begin(resolve(root, "apps/server/dist/index.js"), ["--expose-gc", "--import", new URL("serverProbe.js", import.meta.url).href], env);
    const address = `http://127.0.0.1:${port}`;
    await untilSo(() => fetch(`${address}/health`).then(({ ok }) => ok, () => false), "the server");
    say(`${root}, process ${server.pid}, there after ${ms((Date.now() - from) / 1_000)} s`);
    await sql.connect();

    const accounts = await register();
    const [people, pages] = [begin(beside("runClubPeople.js")), begin(beside("runSocialLoad.js"))];
    await pages.ask("meet", { server: address, accounts, pages: PAGES, playing: 0 } satisfies Everybody);
    await pages.ask("come", 20_000);
    const club = { server: address, accounts, tables: Number(options.tables), rounds: 2, thinksMs: Number(options.thinks), leaguePlayers: Number(options.league), writers: Number(options.writers) } satisfies Club;
    say(`this server does not know: ${(await people.ask<readonly string[]>("begin", club)).join(", ") || "nothing"}`);
    await measure(server, people, pages);

    // Or the server writes down what it could not answer any more while it stops.
    [people, pages].forEach((helper) => helper.kill());
    await Promise.all([people.end, pages.end]);
    await server.ask("stop");
    await server.end;
    say(`the server's log of errors:\n${[...new Set(server.errors().split("\n"))].slice(0, 20).join("\n") || "empty"}`);
  } finally {
    await sql.end().catch(() => undefined);
    helpers.forEach((helper) => helper.kill());
    await Promise.all(helpers.map(({ end }) => end));
  }
}

await run();
