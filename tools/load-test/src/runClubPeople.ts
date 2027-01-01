import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

import { answerQuestions } from "./answering.js";
import { LeaguePlayer } from "./LeaguePlayer.js";
import type { LoadAccount } from "./runSocialLoad.js";
import { TablePlayer } from "./TablePlayer.js";
import type { Who } from "./Wire.js";

/**
 * Those of `runClubLoad` who do something: they play at the tables and in the league, write letters and open windows. Who
 * only has the page open is in a process of its own (`runSocialLoad`).
 */

export interface Club {
  readonly server: string;
  readonly accounts: readonly LoadAccount[];
  /** Of the first accounts, four to a table: each game is followed by the next. */
  readonly tables: number;
  readonly rounds: number;
  /** Before each play at the tables and in the league. */
  readonly thinksMs: number;
  /** The accounts after those at the tables: each plays today's game. */
  readonly leaguePlayers: number;
  /** The accounts after those: each writes to one friend after another. */
  readonly writers: number;
}

type Counts = Record<string, number>;

/** What was done since it was asked before: how long each answer took, in ms, how often there was none, and how many games have ended. */
export interface Done {
  readonly answers: Readonly<Record<string, readonly number[]>>;
  readonly refused: Readonly<Counts>;
  readonly ended: Readonly<Counts>;
}

/** What a page asks for when one of its windows is opened. A server that does not know one of them yet is not asked for it. */
const WINDOWS = [
  "/auth/leaderboard",
  "/friends",
  "/teams/mine",
  "/teams/list",
  "/teams/table",
  "/league/me",
  "/league/group",
  "/parcels",
  "/store/owned",
  "/review/week",
  "/daily/puzzles",
  "/letters",
  "/letters/met"
] as const;
/** From one window that somebody opens to the next that somebody else does. */
const WINDOW_EVERY_MS = 100;
/** From one letter of a writer to the next. */
const WRITES_EVERY_MS = 5_000;
/** The league's players come one after another over this time. */
const LEAGUE_COMES_MS = 60_000;

let club: Club;
let answers: Record<string, number[]> = {};
let refused: Counts = {};
let ended: Counts = {};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const answered = (what: string, ms: number): void => void (answers[what] ??= []).push(ms);
const count = (counts: Counts, what: string): void => void (counts[what] = (counts[what] ?? 0) + 1);
const refuse = (what: string): void => count(refused, what);
const whoIs = (n: number): Who => ({ server: club.server, token: club.accounts[n]!.token, address: `10.1.${n >> 8}.${n & 255}` });

async function ask(n: number, what: string, path: string, body?: object): Promise<unknown> {
  const { server, token, address } = whoIs(n);
  const headers = { authorization: `Bearer ${token}`, "x-forwarded-for": address, "content-type": "application/json" };
  const from = performance.now();
  const response = await fetch(server + path, body === undefined ? { headers } : { headers, method: "POST", body: JSON.stringify(body) });
  const text = await response.text();
  answered(what, performance.now() - from);
  if (!response.ok) refuse(`${what}: ${response.status} ${text.slice(0, 60)}`);
  return response.ok ? JSON.parse(text) : undefined;
}

/** One game after another at one table: with its game the room is over too, and nobody has to leave it. */
async function playOn([host, ...others]: readonly TablePlayer[]): Promise<never> {
  for (;;) {
    const from = performance.now();
    const roomId = await host!.openTable(club.rounds);
    answered("a table is opened", performance.now() - from);
    await Promise.all(others.map((other) => other.join(roomId)));
    const over = host!.untilOver();
    host!.wire.say({ type: "START_GAME" });
    await over;
    count(ended, "games at the tables");
  }
}

/** Each letter is read by whoever it is for. */
async function writeOn(n: number): Promise<never> {
  const { friends } = club.accounts[n]!;
  for (let nr = 0; ; nr += 1) {
    const friend = friends[nr % friends.length]!;
    await ask(n, "a letter is sent", "/letters/send", { to: club.accounts[friend]!.key, pressId: randomUUID(), text: `This is letter number ${nr} of somebody who writes a lot.` });
    await ask(friend, "a talk is opened", `/letters/with/${club.accounts[n]!.key}`);
    await sleep(WRITES_EVERY_MS);
  }
}

async function openWindows(from: number, windows: readonly string[]): Promise<never> {
  for (let nr = 0; ; nr += 1) {
    const path = windows[nr % windows.length]!;
    void ask(from + (nr % (club.accounts.length - from)), path, path).catch(() => refuse(`${path}: no answer`));
    await sleep(WINDOW_EVERY_MS);
  }
}

const isThere = async (path: string): Promise<boolean> => (await fetch(club.server + path, { headers: { authorization: `Bearer ${club.accounts.at(-1)!.token}` } })).status !== 404;

answerQuestions({
  /** All begin. Says which windows this server does not know. */
  begin: async (given: Club): Promise<readonly string[]> => {
    club = given;
    const players = Array.from({ length: club.tables * 4 }, (_, n) => new TablePlayer(whoIs(n), (ms) => answered("a play at a table", ms), club.thinksMs));
    await Promise.all(players.map(({ isIn }) => isIn));
    for (let table = 0; table < club.tables; table += 1) void playOn(players.slice(table * 4, table * 4 + 4));

    const firstOfLeague = players.length;
    for (let nr = 0; nr < club.leaguePlayers; nr += 1) {
      setTimeout(
        () =>
          new LeaguePlayer(whoIs(firstOfLeague + nr), club.thinksMs, {
            opened: (ms) => answered("a day of the league is opened", ms),
            played: (ms) => answered("a play in the league", ms),
            refused: (code) => refuse(`league: ${code}`),
            over: () => count(ended, "days of the league")
          }),
        (nr * LEAGUE_COMES_MS) / club.leaguePlayers
      );
    }

    const known = await Promise.all(WINDOWS.map(isThere));
    const firstWriter = firstOfLeague + club.leaguePlayers;
    if (known[WINDOWS.indexOf("/letters")]) {
      for (let nr = 0; nr < club.writers; nr += 1) setTimeout(() => void writeOn(firstWriter + nr), (nr * WRITES_EVERY_MS) / club.writers);
    }
    void openWindows(firstWriter, WINDOWS.filter((_, n) => known[n]));
    return WINDOWS.filter((_, n) => !known[n]);
  },

  done: (): Done => {
    const done = { answers, refused, ended };
    [answers, refused, ended] = [{}, {}, {}];
    return done;
  }
});
