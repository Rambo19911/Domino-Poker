import { puzzleSchema } from "@domino-poker/analyst/puzzleShape";
import { answerPracticeSchema, answerPuzzleSchema, practicePuzzleSchema, PUZZLE_COINS, puzzleAnsweredSchema, puzzleDaySchema, puzzleIdSchema, type PuzzleTally, type PuzzleTotals } from "@domino-poker/shared";

import { answered, PUZZLES, type Known } from "./puzzles";

const DAY_MS = 86_400_000;
const daySchema = puzzleDaySchema(puzzleSchema.shape);
const answeredSchema = puzzleAnsweredSchema(puzzleSchema.shape);
const practiceSchema = practicePuzzleSchema(puzzleSchema.shape);

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
const refused = (status: number, error: string): Reply => ({ status, body: { error } });

/** `/daily/puzzles` as the server answers it, for tests: one account with its coins, and the puzzles of the day. */
export class PuzzleServer {
  /** Those of today, in their order. None: an empty stock. */
  stock: readonly Known[] = [PUZZLES.follow, PUZZLES.two, PUZZLES.twice];
  /** Those open for practice, in the order of their ids. */
  practice: readonly Known[] = [PUZZLES.seven, PUZZLES.below];
  coins = 100_000;
  isOn = true;
  /** What the account has answered on the days before. */
  before: PuzzleTotals = { answered: 0, right: 0, bestRun: 0 };
  /** Those who have answered each of today's puzzles, but for the account. */
  others: PuzzleTally = { answered: 0, right: 0 };
  /** By the place of the puzzle: 1 for the first. */
  readonly choices = new Map<number, number>();
  /** All that was asked for, such as `GET /daily/puzzles`. */
  readonly asked: string[] = [];

  /** `clock`: the server's; its day is that of UTC. */
  constructor(readonly clock: () => number = Date.now) {}

  /** The next day begins, with these. */
  turnTo(stock: readonly Known[]): void {
    this.stock = stock;
    this.choices.clear();
  }

  /** `path`: with its question. `null`: it is not for the puzzles. */
  reply(method: string, path: string, body?: unknown): Reply | null {
    const { pathname, searchParams } = new URL(path, "http://localhost");
    const routes: Readonly<Record<string, () => Reply>> = {
      "GET /daily/puzzles": () => ({ status: 200, body: this.today() }),
      "POST /daily/puzzles/answer": () => this.answer(answerPuzzleSchema.parse(body)),
      "GET /daily/puzzles/practice": () => this.nextToPractise(puzzleIdSchema.nullable().parse(searchParams.get("after"))),
      "POST /daily/puzzles/practice": () => this.practise(answerPracticeSchema.parse(body))
    };
    const route = routes[`${method} ${pathname}`];
    if (route === undefined) return null;
    this.asked.push(`${method} ${path}`);
    return this.isOn ? route() : refused(503, "switched_off");
  }

  private nextToPractise(after: string | null): Reply {
    const next = this.practice.find(({ question }) => question.id > (after ?? "")) ?? this.practice[0];
    return next === undefined ? refused(409, "no_puzzle") : { status: 200, body: practiceSchema.parse(next.question) };
  }

  private practise({ id, choice }: ReturnType<typeof answerPracticeSchema.parse>): Reply {
    const known = this.practice.find(({ question }) => question.id === id);
    return known === undefined ? refused(409, "no_puzzle") : { status: 200, body: practiceSchema.parse(answered(known, choice)) };
  }

  private today() {
    const now = this.clock();
    const begins = now - (now % DAY_MS);
    const puzzles = this.stock.map((known, n) => {
      const choice = this.choices.get(n + 1);
      return choice === undefined ? known.question : answered(known, choice, this.others);
    });
    return daySchema.parse({ day: new Date(begins).toISOString().slice(0, 10).replaceAll("-", ""), serverNow: now, endsAt: begins + DAY_MS, puzzles, totals: this.totals() });
  }

  /** Yesterday not all were right: a run begins today. */
  private totals(): PuzzleTotals {
    const { answered: earlier, right, bestRun } = this.before;
    const found = this.stock.filter(({ solution }, n) => this.choices.get(n + 1) === solution.best).length;
    return { answered: earlier + this.choices.size, right: right + found, bestRun: Math.max(bestRun, found > 0 && found === this.stock.length ? 1 : 0) };
  }

  private answer({ day, nth, choice }: ReturnType<typeof answerPuzzleSchema.parse>): Reply {
    if (day !== this.today().day) return refused(409, "day_over");
    const isNew = !this.choices.has(nth);
    if (isNew) this.choices.set(nth, choice);
    const coins = isNew && this.choices.size === this.stock.length ? PUZZLE_COINS : 0;
    this.coins += coins;
    return { status: 200, body: answeredSchema.parse({ day: this.today(), coins, balance: this.coins }) };
  }
}
