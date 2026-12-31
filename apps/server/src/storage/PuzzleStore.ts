import { puzzleSchema, type Puzzle } from "@domino-poker/analyst/puzzleShape";
import { PUZZLE_COINS, PUZZLE_CONFIG, type AnswerPuzzle, type PuzzleRefusal } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { DAY_MS, dayStartOf, utcDayKey } from "../time/utcDay.js";
import { holdWallets, moveCoins, rowsOf, whoIsThere, type Script, type ScriptRunner } from "./script.js";

export interface StockPuzzle {
  readonly puzzle: Puzzle;
  /** Only for practice: no day ever takes it. */
  readonly practice: boolean;
}

export interface GivenAnswer extends AnswerPuzzle {
  readonly userId: string;
}

/** `coins`: what this call has paid. */
export interface Answered {
  readonly coins: number;
  readonly balance: number;
}

export interface PuzzleTally {
  readonly answered: number;
  readonly right: number;
}

export interface PuzzleTotals extends PuzzleTally {
  /** The most days in a row with every puzzle right. */
  readonly bestRun: number;
}

/** How long the days have new puzzles. */
export interface PuzzleStock {
  /** The last day with three new ones, past or to come. `null`: no day has had any, and none will. */
  readonly until: string | null;
  /** From today to that day; 0 also when it is over. */
  readonly daysLeft: number;
}

/**
 * The puzzles, the three of each day and what everybody has answered (migration 0052). Days are named as `utcDayKey` does.
 *
 * A `Puzzle` holds its solution: what a page may see of it before the answer is the service's to say.
 */
export class PuzzleStore {
  private readonly db: { runScript<T>(script: Script<T>): Promise<T> };

  constructor(db: ScriptRunner) {
    this.db = { runScript: (script) => db.runScript(script, () => true) };
  }

  /** The days take them in the order in which they are added. One that is there stays as it is. How many were new. */
  add(stock: readonly StockPuzzle[], engine: number, now: number): Promise<number> {
    return this.db.runScript(add(stock, engine, now));
  }

  /**
   * The day's three, drawn when the day is first asked for. Once there are no three new ones, the day that was shown longest
   * ago comes again. None: the stock has never held three.
   */
  day(day: string): Promise<readonly Puzzle[]> {
    return this.db.runScript(drawn(day));
  }

  /** Until when the stock lasts, if somebody comes every day from today on. */
  lasts(today: string): Promise<PuzzleStock> {
    return this.db.runScript(lasts(today));
  }

  /** What the account has chosen on a day, by `nth`. */
  choices(userId: string, day: string): Promise<ReadonlyMap<number, number>> {
    return this.db.runScript(choicesOf(userId, day));
  }

  /** The first answer to a puzzle holds, and one that is sent again changes nothing. The last of the day's three pays, right or wrong. */
  answer(given: GivenAnswer, now: number): Promise<Answered | PuzzleRefusal> {
    return whoIsThere(this.db, () => answer(given, now));
  }

  /**
   * One that is kept for practice or was shown on a past day, but never one of today or of tomorrow. `after`: the one before
   * it; after the last comes the first. `undefined`: there is none.
   */
  nextToPractise(after: string | null, today: string): Promise<Puzzle | undefined> {
    return this.db.runScript(nextToPractise(after ?? "", today));
  }

  /** This one, if it is open for practice. */
  findToPractise(id: string, today: string): Promise<Puzzle | undefined> {
    return this.db.runScript(findToPractise(id, today));
  }

  /** Of the puzzles of the days: practice is not written down. */
  async totals(userId: string): Promise<PuzzleTotals> {
    const sql = `SELECT day, COUNT(*) AS answered, SUM(is_right) AS found FROM puzzle_answers WHERE user_id = @1 GROUP BY day ORDER BY day`;
    const days = await this.db.runScript(rowsOf(tallyRow.extend({ day: z.string() }), { sql, values: [userId] }));
    const sum = (of: (day: (typeof days)[number]) => number): number => days.reduce((all, day) => all + of(day), 0);
    return {
      answered: sum(({ answered }) => answered),
      right: sum(({ found }) => found),
      bestRun: longestRun(days.filter(({ found }) => found === PUZZLE_CONFIG.aDay).map(({ day }) => day))
    };
  }

  /** How many have answered each of these puzzles, and how many of them found the best move. */
  async foundBy(ids: readonly string[]): Promise<ReadonlyMap<string, PuzzleTally>> {
    if (ids.length === 0) return new Map();
    const sql = `
      SELECT p.id, COUNT(a.user_id) AS answered, COALESCE(SUM(a.is_right), 0) AS found
        FROM puzzles p
        LEFT JOIN puzzle_days d ON d.puzzle_id = p.id
        LEFT JOIN puzzle_answers a ON a.day = d.day AND a.nth = d.nth
       WHERE p.id IN (${ids.map((_, n) => `@${n + 1}`).join(", ")}) GROUP BY p.id`;
    const rows = await this.db.runScript(rowsOf(tallyRow.extend({ id: z.string() }), { sql, values: ids }));
    return new Map(rows.map(({ id, answered, found }) => [id, { answered, right: found }]));
  }
}

/** PostgreSQL gives a document back as it is, SQLite as its text. */
const json = z.unknown().transform((value): unknown => (typeof value === "string" ? JSON.parse(value) : value));
const puzzleRow = z.object({ puzzle: json.pipe(puzzleSchema) }).transform(({ puzzle }) => puzzle);
const idRow = z.object({ id: z.string() }).transform(({ id }) => id);
const tallyRow = z.object({ answered: integer, found: integer });

function* add(stock: readonly StockPuzzle[], engine: number, now: number): Script<number> {
  const [last] = yield* rowsOf(z.object({ place: integer }), { sql: `SELECT COALESCE(MAX(place), 0) AS place FROM puzzles`, values: [] });
  let added = 0;
  for (const [n, { puzzle, practice }] of stock.entries()) {
    const written = yield* rowsOf(idRow, {
      sql: `INSERT INTO puzzles (id, engine, puzzle, practice, place, added_at) VALUES (@1, @2, @3, @4, @5, @6) ON CONFLICT (id) DO NOTHING RETURNING id`,
      values: [puzzle.id, engine, JSON.stringify(puzzle), practice ? 1 : 0, last!.place + n + 1, now]
    });
    added += written.length;
  }
  return added;
}

const shownOn = (day: string): Script<readonly Puzzle[]> =>
  rowsOf(puzzleRow, { sql: `SELECT p.puzzle FROM puzzle_days d JOIN puzzles p ON p.id = d.puzzle_id WHERE d.day = @1 ORDER BY d.nth`, values: [day] });

function* drawn(day: string): Script<readonly Puzzle[]> {
  const shown = yield* shownOn(day);
  if (shown.length > 0) return shown;
  for (const [n, id] of (yield* nextDay()).entries()) {
    // Of two who draw the same day at once the second waits here for the first, and then changes nothing.
    yield { sql: `INSERT INTO puzzle_days (day, nth, puzzle_id) VALUES (@1, @2, @3) ON CONFLICT (day, nth) DO NOTHING`, values: [day, n + 1, id] };
  }
  return yield* shownOn(day);
}

/** Those no day has taken yet. */
const FRESH = `FROM puzzles p WHERE practice = 0 AND NOT EXISTS (SELECT 1 FROM puzzle_days d WHERE d.puzzle_id = p.id)`;

/** The puzzles that the next day to be drawn takes. */
function* nextDay(): Script<readonly string[]> {
  const fresh = yield* rowsOf(idRow, { sql: `SELECT id ${FRESH} ORDER BY place, id LIMIT ${PUZZLE_CONFIG.aDay}`, values: [] });
  if (fresh.length === PUZZLE_CONFIG.aDay) return fresh;
  // A day that has come again since is not the oldest any more.
  return yield* rowsOf(idRow, {
    sql: `SELECT puzzle_id AS id FROM puzzle_days
           WHERE day = (SELECT MIN(d.day) FROM puzzle_days d WHERE NOT EXISTS (SELECT 1 FROM puzzle_days later WHERE later.puzzle_id = d.puzzle_id AND later.day > d.day))
           ORDER BY nth`,
    values: []
  });
}

function* lasts(today: string): Script<PuzzleStock> {
  const [fresh] = yield* rowsOf(z.object({ left: integer }), { sql: `SELECT COUNT(*) AS left ${FRESH}`, values: [] });
  const days = Math.floor(fresh!.left / PUZZLE_CONFIG.aDay);
  if (days > 0) {
    // A day that is drawn keeps what it has, also when new ones have come since.
    const daysLeft = (yield* shownOn(today)).length > 0 ? days : days - 1;
    return { until: utcDayKey(dayStartOf(today) + daysLeft * DAY_MS), daysLeft };
  }
  const [last] = yield* rowsOf(z.object({ until: z.string().nullable() }), {
    sql: `SELECT MAX(first.day) AS until FROM (SELECT MIN(day) AS day FROM puzzle_days GROUP BY puzzle_id) first`,
    values: []
  });
  return { until: last!.until, daysLeft: 0 };
}

function* choicesOf(userId: string, day: string): Script<ReadonlyMap<number, number>> {
  const rows = yield* rowsOf(z.object({ nth: integer, choice: integer }), { sql: `SELECT nth, choice FROM puzzle_answers WHERE user_id = @1 AND day = @2`, values: [userId, day] });
  return new Map(rows.map(({ nth, choice }) => [nth, choice]));
}

function* answer({ userId, day, nth, choice }: GivenAnswer, now: number): Script<Answered | PuzzleRefusal> {
  const [account] = yield* rowsOf(idRow, { sql: `SELECT id FROM users WHERE id = @1`, values: [userId] });
  if (account === undefined) return "gone";
  // The wallet before the answers: of two sent at once the second reads what the first wrote, and one of them is the last.
  const balance = (yield* holdWallets([userId], now)).get(userId)!;
  const before = yield* choicesOf(userId, day);
  if (before.has(nth)) return { coins: 0, balance };
  if (day !== utcDayKey(now)) return "day_over";
  const puzzle = (yield* shownOn(day))[nth - 1];
  if (puzzle === undefined) return "no_puzzle";
  if (choice >= puzzle.decision.legal.length) return "no_move";
  yield {
    sql: `INSERT INTO puzzle_answers (user_id, day, nth, choice, is_right, answered_at) VALUES (@1, @2, @3, @4, @5, @6)`,
    values: [userId, day, nth, choice, choice === puzzle.best ? 1 : 0, now]
  };
  return before.size + 1 < PUZZLE_CONFIG.aDay ? { coins: 0, balance } : yield* pay(userId, day, now);
}

/** Once for each day, whoever asks. */
function* pay(userId: string, day: string, now: number): Script<Answered> {
  const paid = yield* moveCoins({ userId, delta: PUZZLE_COINS, reason: "puzzle_reward", ref: `puzzle:${day}`, now });
  if (!paid.ok) throw new Error("The ledger refused the coins of a day's puzzles.");
  return { coins: paid.applied ? PUZZLE_COINS : 0, balance: paid.balance };
}

/** Which puzzles are open for practice, as `p`. */
interface Open {
  readonly sql: string;
  readonly values: readonly string[];
}

function* openOn(today: string): Script<Open> {
  // Today is drawn first, or what comes next would not be tomorrow's.
  const closed = [...(yield* drawn(today)).map(({ id }) => id), ...(yield* nextDay())];
  return {
    sql: `(p.practice = 1 OR EXISTS (SELECT 1 FROM puzzle_days d WHERE d.puzzle_id = p.id))${closed.map((_, n) => ` AND p.id <> @${n + 1}`).join("")}`,
    values: closed
  };
}

function* nextToPractise(after: string, today: string): Script<Puzzle | undefined> {
  const open = yield* openOn(today);
  return (yield* firstOpen(open, "p.id >", after)) ?? (yield* firstOpen(open, "p.id >", ""));
}

function* findToPractise(id: string, today: string): Script<Puzzle | undefined> {
  return yield* firstOpen(yield* openOn(today), "p.id =", id);
}

function* firstOpen({ sql, values }: Open, which: "p.id >" | "p.id =", id: string): Script<Puzzle | undefined> {
  const [puzzle] = yield* rowsOf(puzzleRow, { sql: `SELECT p.puzzle FROM puzzles p WHERE ${sql} AND ${which} @${values.length + 1} ORDER BY p.id LIMIT 1`, values: [...values, id] });
  return puzzle;
}

/** `days`: in their order. */
function longestRun(days: readonly string[]): number {
  let [longest, run, next] = [0, 0, NaN];
  for (const start of days.map(dayStartOf)) {
    run = start === next ? run + 1 : 1;
    next = start + DAY_MS;
    longest = Math.max(longest, run);
  }
  return longest;
}
