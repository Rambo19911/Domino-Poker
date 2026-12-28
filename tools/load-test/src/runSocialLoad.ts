import { performance } from "node:perf_hooks";

import type { PublicKey } from "@domino-poker/shared";

import { answerQuestions } from "./answering.js";
import { SocialPage } from "./SocialPage.js";
import { TablePlayer } from "./TablePlayer.js";
import { HANGS_MS, type Who } from "./Wire.js";

/**
 * The people of the social line's load test, `apps/server/test/load/social.load.test.ts`: that starts this and asks it.
 * It runs twice, once for all whose pages are open and once for those who play, so that what the tables take to answer
 * is measured by a process that has nothing else to do.
 */

export interface LoadAccount {
  readonly token: string;
  readonly key: PublicKey;
  /** By their number in the list. All of them have a page. */
  readonly friends: readonly number[];
}

/** Who there is. The first of them have a page, and of those the first `playing` play all the time. */
export interface Everybody {
  readonly server: string;
  readonly accounts: readonly LoadAccount[];
  readonly pages: number;
  readonly playing: number;
}

export interface Arrival {
  /** From the first page that comes until every one knows who is here and has what it asked for. */
  readonly ms: number;
  /** Of each page, from its own coming to its first news. */
  readonly firstNewsMs: readonly number[];
}

/** What came over the social line since it was asked before. */
export interface Heard {
  readonly messages: number;
  readonly bytes: number;
  /** By the page that heard most. */
  readonly most: number;
  /** Pages whose line has ended. */
  readonly closed: number;
}

/** What the tables have answered since they were asked before, in ms. */
export interface TableAnswers {
  /** To each bid and tile. */
  readonly plays: readonly number[];
  /** To whoever opens a table: for that the database is asked. */
  readonly opened: readonly number[];
  /** The longest time a play waits now that has no answer. */
  readonly waitsMs: number;
}

/** So often one account may open a table, but for the first few. */
const OPENS_EVERY_MS = 5_000;
/** More than the tables can play while the test runs. */
const ROUNDS = 50;
/** From one play at a table to the next. */
const BEAT_MS = 750;

let accounts: readonly LoadAccount[] = [];
let server = "";
let pages: readonly SocialPage[] = [];
/** By their number: who sits at a table when all do who are asked to. */
const seated = new Set<number>();
let guests: readonly TablePlayer[] = [];
let firstGuest = 0;
let players: readonly TablePlayer[] = [];
let plays: number[] = [];
let opened: number[] = [];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const whoIs = (n: number): Who => ({ server, token: accounts[n]!.token, address: `10.${n >> 16}.${(n >> 8) & 255}.${n & 255}` });
const fours = <T>(all: readonly T[]): readonly (readonly T[])[] => Array.from({ length: all.length / 4 }, (_, n) => all.slice(n * 4, n * 4 + 4));

/** Resolves when it is so of every page. `not` says what the others are. */
async function untilAll(isSo: (page: SocialPage, n: number) => boolean, not: string): Promise<void> {
  for (const end = performance.now() + HANGS_MS; ; await sleep(10)) {
    const missing = pages.filter((page, n) => !isSo(page, n)).length;
    if (missing === 0) return;
    if (performance.now() > end) throw new Error(`After ${HANGS_MS / 1_000} s ${missing} of ${pages.length} pages ${not}.`);
  }
}

async function sitDown([host, ...others]: readonly TablePlayer[], rounds?: number): Promise<void> {
  const roomId = await host!.openTable(rounds);
  await Promise.all(others.map((other) => other.join(roomId)));
}

/** Opens a table and leaves it, again and again. */
async function openTables(opener: TablePlayer, startsIn: number): Promise<never> {
  await opener.isIn;
  for (await sleep(startsIn); ; await sleep(OPENS_EVERY_MS)) {
    const from = performance.now();
    await opener.openTable();
    opened.push(performance.now() - from);
    await opener.leave();
  }
}

answerQuestions({
  meet: (everybody: Everybody): void => {
    ({ server, accounts } = everybody);
    pages = accounts.slice(0, everybody.pages).map(({ friends }, n) => new SocialPage(whoIs(n), friends.map((friend) => accounts[friend]!.key)));
    for (let n = 0; n < everybody.playing; n += 1) seated.add(n);
  },

  /** All pages open, evenly over this time. */
  come: async (overMs: number): Promise<Arrival> => {
    const from = performance.now();
    pages.forEach((page, n) => setTimeout(() => page.open(), (n * overMs) / pages.length));
    await untilAll((page) => page.isWhole(), "do not know who is here, or have no answer");
    return { ms: performance.now() - from, firstNewsMs: pages.map((page) => page.firstNewsMs!) };
  },

  /** The lines of all pages break at once. */
  cut: async (): Promise<void> => {
    pages.forEach((page) => page.cut());
    await untilAll((page) => page.wire?.closed !== undefined, "are still there");
  },

  heard: (): Heard => {
    const wires = pages.flatMap(({ wire }) => wire ?? []);
    const heard = {
      messages: wires.reduce((sum, { messages }) => sum + messages, 0),
      bytes: wires.reduce((sum, { bytes }) => sum + bytes, 0),
      most: Math.max(0, ...wires.map(({ messages }) => messages)),
      closed: wires.filter(({ closed }) => closed !== undefined).length
    };
    for (const wire of wires) wire.messages = wire.bytes = 0;
    return heard;
  },

  /** So many tables play from now on, those of the first accounts; the accounts without a page open tables now and then. */
  play: async (tables: number): Promise<void> => {
    players = Array.from({ length: tables * 4 }, (_, n) => new TablePlayer(whoIs(n), (ms) => plays.push(ms)));
    await Promise.all(players.map(({ isIn }) => isIn));
    for (const four of fours(players)) {
      await sitDown(four, ROUNDS);
      four[0]!.wire.say({ type: "START_GAME" });
    }
    const openers = accounts.flatMap(({ friends }, n) => (friends.length === 0 ? new TablePlayer(whoIs(n)) : []));
    openers.forEach((opener, n) => void openTables(opener, (n * OPENS_EVERY_MS) / openers.length));
  },

  /** Nobody at the tables says anything for so long. Shorter than a turn, or the server plays for them. */
  pause: async (ms: number): Promise<void> => {
    players.forEach((player) => player.pause());
    await sleep(ms);
  },
  /** Each table goes on in a moment of its own: all at once they would keep one beat from then on, and a look between two plays would meet none. */
  goOn: async (): Promise<void> => {
    const tables = fours(players);
    await Promise.all(tables.map((four, n) => sleep((n * BEAT_MS) / tables.length).then(() => four.forEach((player) => player.goOn()))));
  },

  answers: (): TableAnswers => {
    const waiting = players.flatMap(({ said }) => (said === undefined ? [] : performance.now() - said.at));
    const answers = { plays, opened, waitsMs: Math.max(0, ...waiting) };
    [plays, opened] = [[], []];
    return answers;
  },

  /** Those who play after the others: they open the games too, enough for so many tables. */
  enter: async (tables: number): Promise<void> => {
    firstGuest = seated.size;
    guests = Array.from({ length: tables * 4 }, (_, n) => new TablePlayer(whoIs(firstGuest + n)));
    guests.forEach((_, n) => seated.add(firstGuest + n));
    await Promise.all(guests.map(({ isIn }) => isIn));
  },

  /** All guests sit down at once, or stand up. */
  move: async (sit: boolean): Promise<void> => {
    await Promise.all(sit ? fours(guests).map((four) => sitDown(four)) : guests.map((guest) => guest.leave()));
  },

  /** Every page sees at a table those of its friends who are there; `sit`: the guests are. */
  see: async (sit: boolean): Promise<void> => {
    const isThere = (n: number): boolean => seated.has(n) && (sit || n < firstGuest || n >= firstGuest + guests.length);
    await untilAll(({ people }, n) => people.atTables() === accounts[n]!.friends.filter(isThere).length, "do not see who sits at a table");
  },

  /** Of each table where guests wait, the line of two breaks. */
  loseHalf: (): void => fours(guests).forEach((four) => four.slice(2).forEach(({ wire }) => wire.cut()))
});
