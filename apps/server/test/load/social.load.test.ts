import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import type { PublicKey } from "@domino-poker/shared";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";

import type { Answer } from "../../../../tools/load-test/src/answering.js";
import { summarizeLatencies } from "../../../../tools/load-test/src/metrics.js";
import type { Arrival, Everybody, Heard, LoadAccount, TableAnswers } from "../../../../tools/load-test/src/runSocialLoad.js";
import type { ServerUse } from "../../../../tools/load-test/src/serverProbe.js";
import { createTestSchema } from "../cup/pgSchema.js";

/**
 * The load test of the social line. Not part of `npm test`:
 *
 *   npm run build -w @domino-poker/core -w @domino-poker/shared -w @domino-poker/server -w @domino-poker/load-test
 *   TEST_POSTGRES_DATABASE_URL=postgres://... SOCIAL_LOAD_PEOPLE=1000 SOCIAL_LOAD_LONG=1 \
 *     npx vitest run test/load/social.load.test.ts --reporter=default      (in apps/server)
 *
 * The built server as it is live, on PostgreSQL, with twenty tables at which nobody ever thinks. Beside them everybody
 * else has the page open: signed in, a hundred friends each. Their lines break and come back, and many of them sit down
 * and stand up at once. What each part costs the server, and what the tables feel of it, is printed.
 *
 * What fails it does not depend on how fast the computer is: a page that does not learn who is here, a line, a play or
 * an answer that is lost, an error in the server's log, and more messages, memory or work for each page than there are
 * reasons for. `SOCIAL_LOAD_LONG` adds what takes minutes and is there for its numbers.
 */

const PEOPLE = Number(process.env.SOCIAL_LOAD_PEOPLE ?? 0);
const LONG = process.env.SOCIAL_LOAD_LONG !== undefined;
const DATABASE = process.env.TEST_POSTGRES_DATABASE_URL;

const TABLES = 20;
/** As many as a player can have. */
const FRIENDS = 100;
/** Accounts without a friend and without a page: they only open tables. */
const OPENERS = 40;
/** At these, four of ten people sit down in the same moment. */
const GUEST_TABLES = Math.floor(PEOPLE / 10);
const INVITATIONS = 10_000;

/** So long the server takes somebody for online whose line is gone, and a little. */
const FORGOTTEN_MS = 35_000;
/** The server looks so often who sits where. */
const LOOK_S = 2;
/** So often a page asks whether its line still lives. */
const PONG_S = 30;
/** After half a turn without an answer the play is lost. */
const LOST_MS = 5_000;

const built = (path: string): URL => new URL(`../../../../${path}`, import.meta.url);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A process of this test. */
interface Helper {
  /** What it answers (`answerQuestions`). */
  ask<Said = void>(what: string, value?: unknown): Promise<Said>;
  /** What it has written to its log of errors. */
  errors(): string;
  readonly end: Promise<unknown>;
  kill(): void;
}

function start(script: URL, execArgv: readonly string[] = [], env: Readonly<Record<string, string>> = {}): Helper {
  const child = fork(fileURLToPath(script), {
    // No `.env` lies here.
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    execArgv: [...execArgv],
    env: { ...process.env, ...env },
    stdio: ["ignore", "ignore", "pipe", "ipc"]
  });
  let errors = "";
  child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (errors += chunk));
  const waiting = new Map<number, (said: Answer) => void>();
  child.on("message", (said: Answer) => waiting.get(said.id)?.(said));
  const end = once(child, "close").then(() => waiting.forEach((tell, id) => tell({ id, error: `the process has ended\n${errors.slice(-2_000)}` })));
  let asked = 0;
  return {
    end,
    errors: () => errors,
    kill: () => void child.kill(),
    ask: <Said>(ask: string, value?: unknown) =>
      new Promise<Said>((resolve, reject) => {
        const id = (asked += 1);
        waiting.set(id, (said) => {
          waiting.delete(id);
          if ("error" in said) reject(new Error(`${ask}: ${said.error}`));
          else resolve(said.answer as Said);
        });
        child.send({ id, ask, value }, () => undefined);
      })
  };
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(Number(process.env.SOCIAL_LOAD_PORT ?? 0), "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  return port;
}

/** The server as it is live, but that no table waits before it begins. It is one of the `helpers` before it answers. */
async function startServer(databaseUrl: string, helpers: Helper[]): Promise<{ readonly server: Helper; readonly address: string }> {
  const port = await freePort();
  const live = { NODE_ENV: "production", SERVER_HOST: "127.0.0.1", TRUST_PROXY: "true", CUP_MODE: "on", CLASSIC_MODE: "on", CLASSIC_FIVES: "on" };
  const server = start(built("apps/server/dist/index.js"), ["--expose-gc", "--import", built("tools/load-test/dist/serverProbe.js").href], {
    ...live,
    PRE_GAME_DELAY_MS: "0",
    SERVER_PORT: String(port),
    DATABASE_URL: databaseUrl
  });
  helpers.push(server);
  const address = `http://127.0.0.1:${port}`;
  const isUp = (): Promise<boolean> => fetch(`${address}/health`).then(({ ok }) => ok, () => false);
  await expect.poll(isUp, { timeout: 60_000, message: "the server answers" }).toBe(true);
  return { server, address };
}

/** The accounts `from` to `to`. */
const register = (sql: Client, from: number, to: number): Promise<unknown> =>
  sql.query(`
    INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at, public_key)
      SELECT 'load-' || n, 'Load ' || n, 'load ' || n, 'x', 'avatar-01', ${Date.now()}, ${Date.now()}, md5('key ' || n) FROM generate_series(${from}, ${to}) n`);

/** Everybody with a page is a friend of the fifty before and the fifty after them in a ring. */
async function meet(sql: Client): Promise<readonly LoadAccount[]> {
  const now = Date.now();
  await register(sql, 0, PEOPLE + OPENERS - 1);
  await sql.query(`
    INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at)
      SELECT encode(sha256(('token of ' || id)::bytea), 'hex'), id, ${now}, ${now}, ${now + 30 * 86_400_000} FROM users;
    INSERT INTO coin_balances (user_id, balance, updated_at) SELECT id, 5000, ${now} FROM users;
    INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) SELECT 'signup-' || id, id, 5000, 'signup', id, ${now} FROM users;
    INSERT INTO friendships (user_a, user_b, asked_by, state, created_at, accepted_at)
      SELECT least(a, b), greatest(a, b), a, 'friends', ${now}, ${now}
        FROM (SELECT 'load-' || n AS a, 'load-' || (n + k) % ${PEOPLE} AS b FROM generate_series(0, ${PEOPLE - 1}) n, generate_series(1, ${FRIENDS / 2}) k) pair;
    ANALYZE`);
  const { rows } = await sql.query<{ n: number; key: PublicKey }>(`SELECT substr(id, 6)::int AS n, public_key AS key FROM users ORDER BY 1`);
  const friendsOf = (n: number): number[] => Array.from({ length: FRIENDS / 2 }, (_, k) => [(n + k + 1) % PEOPLE, (n + PEOPLE - k - 1) % PEOPLE]).flat();
  return rows.map(({ n, key }) => ({ token: `token of load-${n}`, key, friends: n < PEOPLE ? friendsOf(n) : [] }));
}

/** Everybody here and thousands who are not came by the link of a friend, and have played, but not on enough days. */
async function invite(sql: Client): Promise<void> {
  const now = Date.now();
  await register(sql, PEOPLE + OPENERS, INVITATIONS + 50);
  await sql.query(`
    INSERT INTO referrals (invited_id, inviter_id, created_at) SELECT 'load-' || n, 'load-' || ${INVITATIONS} + n % 50, ${now} FROM generate_series(0, ${INVITATIONS - 1}) n;
    INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at)
      SELECT invited_id || '-' || game, invited_id, 'mp', 2, 7, 7, 0, 0, ${now} FROM referrals, generate_series(1, 4) game;
    INSERT INTO parcels (user_id, ref, kind, coins, reason, params, created_at)
      SELECT invited_id, invited_id || ':joined', 'small', 5000, 'invite_bonus', '{"of":"friendInvited"}', ${now} FROM referrals;
    ANALYZE`);
}

/** One part of the test: what came of it, and what it cost. */
interface Part {
  readonly name: string;
  readonly use: ServerUse;
  readonly tables: TableAnswers;
  readonly heard: Heard;
  /** Where pages came. */
  readonly came: Arrival | undefined;
}

const HEAD = ["part", "plays: median / 99 of 100 / slowest, ms", "tables opened: the same", "processor", "thread at work", "stood still, ms", "garbage: longest, ms", "every page whole; first news: median / last, ms", "messages; most to one page"];

/** The numbers as a table to be pasted. */
function report(parts: readonly Part[]): string {
  const ms = (value: number): string => value.toFixed(value < 10 ? 1 : 0);
  const answers = (samples: readonly number[]): string => {
    const { count, p50Ms, p99Ms, maxMs } = summarizeLatencies(samples);
    return `${ms(p50Ms)} / ${ms(p99Ms)} / ${ms(maxMs)} of ${count}`;
  };
  const arrival = ({ ms: all, firstNewsMs }: Arrival): string => {
    const { p50Ms, maxMs } = summarizeLatencies(firstNewsMs);
    return `${ms(all)}; ${ms(p50Ms)} / ${ms(maxMs)}`;
  };
  const rows = parts.map(({ name, use, tables, heard, came }) => [
    name,
    answers(tables.plays),
    answers(tables.opened),
    `${ms(use.processorMs)} ms in ${ms(use.seconds)} s`,
    `${ms(use.busy * 100)} %`,
    ms(use.stoodStillMs),
    ms(use.garbage.longestMs),
    came === undefined ? "" : arrival(came),
    `${heard.messages}, ${(heard.bytes / 1e6).toFixed(1)} MB; ${heard.most}`
  ]);
  return [HEAD, HEAD.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
}

/** A room that is closed while its lease is being renewed is written down as lost. That is said of rooms, not of this line. */
const errorsOf = (server: Helper): readonly string[] => server.errors().split("\n").filter((line) => line !== "" && !line.startsWith("[room-ownership] lost lease"));

interface Stage {
  readonly server: Helper;
  readonly people: Helper;
  readonly tables: Helper;
  readonly sql: Client;
}

/** What one page has a reason to hear in a part, beside its PONG: so many messages, and one more for each look at the tables while people sit down and stand up. */
interface Reasons {
  readonly messages: number;
  readonly areMoving: boolean;
}
const NOTHING: Reasons = { messages: 0, areMoving: false };
const MOVES: Reasons = { messages: 0, areMoving: true };
/** WELCOME, and who is here. */
const BACK: Reasons = { messages: 2, areMoving: true };
/** And each friend who comes after it. */
const FIRST: Reasons = { messages: 2 + FRIENDS, areMoving: true };
const mostOf = ({ messages, areMoving }: Reasons, seconds: number): number => messages + Math.ceil(seconds / PONG_S) + (areMoving ? Math.ceil(seconds / LOOK_S) + 1 : 0);

async function measure({ server, people, tables, sql }: Stage): Promise<readonly Part[]> {
  const parts: Part[] = [];
  const look = async (): Promise<Pick<Part, "use" | "tables" | "heard">> => ({
    use: await server.ask<ServerUse>("use", { clean: false }),
    tables: await tables.ask<TableAnswers>("answers"),
    heard: await people.ask<Heard>("heard")
  });
  const part = async (name: string, reasons: Reasons, work: () => Promise<Arrival | void>): Promise<Part> => {
    await look();
    const came = (await work()) ?? undefined;
    const done: Part = { name, came, ...(await look()) };
    const { use, tables: answers, heard } = done;
    expect(answers.plays.length, `${name}: how often the tables played`).toBeGreaterThan(0);
    expect(Math.max(answers.waitsMs, ...answers.plays, ...answers.opened), `${name}: the slowest answer of a table`).toBeLessThan(LOST_MS);
    expect(heard.most, `${name}: messages to one page`).toBeLessThanOrEqual(mostOf(reasons, use.seconds));
    expect(heard.closed, `${name}: lines that are lost`).toBe(0);
    parts.push(done);
    return done;
  };
  const rest = (seconds: number) => (): Promise<void> => sleep(seconds * 1_000);
  const come = (overMs: number) => (): Promise<Arrival> => people.ask<Arrival>("come", overMs);
  /** While nobody plays: what the tables have said is written down behind them, and waits in memory for its turn. */
  const heapKb = async (): Promise<number> => {
    await tables.ask("pause", 3_000);
    const { heapMb } = await server.ask<ServerUse>("use", { clean: true });
    await tables.ask("goOn");
    return heapMb! * 1_024;
  };
  /** The guests sit down in one moment and stand up in another, and every page sees it. */
  const wave = (times: number) => async (): Promise<void> => {
    for (let n = 0; n < times * 2; n += 1) {
      await people.ask("move", n % 2 === 0);
      await people.ask("see", n % 2 === 0);
    }
  };

  await sleep(2_000);
  const alone = await part("the tables alone", NOTHING, rest(LONG ? 20 : 5));
  const empty = await heapKb();
  const first = await part("all come in one second, the server has just started", FIRST, come(1_000));
  // On a slow disk more than one pause may be needed. What a page keeps does not go in any.
  let pageKb = 0;
  await expect.poll(async () => (pageKb = ((await heapKb()) - empty) / PEOPLE), { timeout: 60_000, interval: 2_000, message: "memory of a page, KB" }).toBeLessThan(100);
  const here = await part("all are here", NOTHING, rest(LONG ? 60 : 5));
  await people.ask("cut");
  await part("all lines break, and are back in half a second", BACK, come(500));
  await people.ask("enter", GUEST_TABLES);
  await sleep(2_000);
  await part(`${GUEST_TABLES} tables fill and empty, all at once`, MOVES, wave(LONG ? 5 : 2));

  if (LONG) {
    await people.ask("cut");
    await part("all lines break, and are back in an eighth of a second", BACK, come(125));
    await people.ask("move", true);
    await people.ask("loseHalf");
    await part(`at ${GUEST_TABLES} tables that wait two of four are gone, and lose their seats after a minute`, MOVES, rest(65));
    await invite(sql);
    await part(`${INVITATIONS} invitations are open`, NOTHING, rest(62));
    const again = await heapKb();
    await people.ask("cut");
    await sleep(FORGOTTEN_MS);
    console.log(`memory of a page, once more: ${((again - (await heapKb())) / PEOPLE).toFixed(1)} KB`);
    await part("all come within ten seconds, as after a restart", FIRST, come(10_000));
  }

  // The processor's time for one thing against that for another: a slow computer is slow at both.
  const inASecond = ({ use }: Part): number => use.processorMs / use.seconds;
  const cost = {
    pageKb,
    playMs: alone.use.processorMs / alone.tables.plays.length,
    arrivalMs: (first.use.processorMs - inASecond(alone) * first.use.seconds) / PEOPLE,
    aloneMsInASecond: inASecond(alone),
    withAllMsInASecond: inASecond(here)
  };
  console.log(cost);
  expect(cost.arrivalMs, "processor's time for a page that comes").toBeLessThan(10 * cost.playMs);
  expect(cost.withAllMsInASecond, "processor's time while all are here and nothing happens").toBeLessThan(3 * cost.aloneMsInASecond);
  return parts;
}

describe.skipIf(!(PEOPLE > 0 && DATABASE !== undefined))("load: the social line", () => {
  it("everybody knows who is here and who sits at a table, and the tables play on beside them", async () => {
    const schema = await createTestSchema("social_load");
    const helpers: Helper[] = [];
    try {
      const { server, address } = await startServer(schema.url, helpers);
      const clients = built("tools/load-test/dist/runSocialLoad.js");
      const [people, tables] = [start(clients), start(clients)];
      helpers.push(people, tables);
      const everybody: Everybody = { server: address, accounts: await meet(schema.sql), pages: PEOPLE, playing: TABLES * 4 };
      await Promise.all([people.ask("meet", everybody), tables.ask("meet", everybody)]);
      await tables.ask("play", TABLES);
      console.log(report(await measure({ server, people, tables, sql: schema.sql })));
      await server.ask("stop");
      await server.end;
      expect(errorsOf(server)).toEqual([]);
    } finally {
      helpers.forEach((helper) => helper.kill());
      await Promise.all(helpers.map(({ end }) => end));
      await schema.drop();
    }
  }, 900_000);
});
