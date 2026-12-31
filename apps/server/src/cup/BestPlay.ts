import type { PlayedRound } from "@domino-poker/analyst/playedRound";
import { cup } from "@domino-poker/shared";

import type { JobQueue, Jobs } from "../compute/jobs.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** A round of the cup that runs which is over and was kept. */
export interface KeptRound extends cup.TableKey {
  readonly round: number;
  /** How many tables its stage has. */
  readonly tables: number;
  /** The seats of the people who are still in the cup. */
  readonly seats: readonly cup.SeatNo[];
}

export interface BestPlayDeps {
  readonly store: {
    /** Of the cup that runs, those with somebody who is still in it; the oldest first. */
    keptRounds(): Promise<readonly KeptRound[]>;
    playedRound(key: KeptRound): Promise<PlayedRound>;
  };
  readonly clock: Clock;
}

/** The list is told anew at most so often. */
export const BEST_PLAY_EVERY_MS = 10_000;

/** The bid and seven tiles. */
const CHOICES_IN_A_ROUND = 8;
/**
 * In the time a round takes, some 200 s, so many choices of every seat can be judged at one table: each takes 0.75 s of a core on a
 * desktop, and up to 1.4 s on the server. Many tables share them, and each person has at least one: then the list may come late.
 */
const CHOICES_WHILE_A_ROUND_PLAYS = 40;

/** Which choices of a round are judged: the same for everybody in the stage. The next round goes on where this one stops. */
function choicesOf({ tables, round }: KeptRound): Pick<Jobs["playedRound"]["given"], "most" | "from"> {
  const most = Math.min(CHOICES_IN_A_ROUND, Math.max(1, Math.floor(CHOICES_WHILE_A_ROUND_PLAYS / tables)));
  return { most, from: ((round - 1) * most) % CHOICES_IN_A_ROUND };
}

/**
 * Who plays best in the cup that runs. Each round that is over waits here until the process that computes has judged it, and
 * what was found is kept in memory. A server that starts anew finds the rounds in the database, judges them again and comes to
 * the same; until it has, it tells nobody, for a list of half the rounds would be another one.
 *
 * Nothing of a round that plays is ever here: a round is written down with its end, and only what is written down is judged.
 * How much of a round is judged goes by the number of tables in its stage, so it is the same for everybody who is still in,
 * and which choices they are goes by the round, so that in a match all of them have their turn.
 */
export class BestPlay implements JobQueue<"playedRound"> {
  readonly kind = "playedRound";
  private cupId: string | undefined;
  private readonly judged = new Map<string, cup.JudgedRound>();
  /** The rounds that were there at the first look at this cup, and wait. */
  private owed: Set<string> | undefined;
  private told: { readonly at: number; readonly list: readonly cup.BestPlayer[] } | undefined;

  constructor(private readonly deps: BestPlayDeps) {}

  async next(setAside: ReadonlySet<string>): Promise<{ readonly id: string; readonly given: Jobs["playedRound"]["given"] } | undefined> {
    const rounds = await this.deps.store.keptRounds();
    this.follow(rounds);
    const next = rounds.find((round) => !this.judged.has(idOf(round)) && !setAside.has(idOf(round)));
    if (next === undefined) return undefined;
    const id = idOf(next);
    return { id, given: { id, round: await this.deps.store.playedRound(next), seats: next.seats, ...choicesOf(next) } };
  }

  async save(id: string, seats: Jobs["playedRound"]["result"]): Promise<void> {
    const { stage, tableNo } = keyIn(id);
    this.judged.set(id, { stage, tableNo, seats });
    this.owed?.delete(id);
  }

  async giveUp(id: string): Promise<void> {
    this.owed?.delete(id);
  }

  /** Of the cup that is played, as its rows are now. `undefined` while nothing is known, and once it runs no more. */
  list(played: cup.PlayedFacts): readonly cup.BestPlayer[] | undefined {
    if (played.state !== "running" || played.cupId !== this.cupId || this.owed === undefined || this.owed.size > 0) return undefined;
    const now = this.deps.clock();
    if (this.told === undefined || now - this.told.at >= BEST_PLAY_EVERY_MS) {
      this.told = { at: now, list: cup.bestPlay(played, [...this.judged.values()]) };
    }
    return this.told.list;
  }

  /** The first look at a cup says what it owes; another cup begins with nothing. */
  private follow(rounds: readonly KeptRound[]): void {
    const [first] = rounds;
    if (first === undefined || first.cupId === this.cupId) return;
    this.cupId = first.cupId;
    this.judged.clear();
    this.told = undefined;
    this.owed = new Set(rounds.map(idOf));
  }
}

/** It stands in the server's log: it holds no account. */
const idOf = ({ cupId, stage, tableNo, round }: Omit<KeptRound, "tables" | "seats">): string => `${cupId}/${stage}/${tableNo}/${round}`;

function keyIn(id: string): { readonly stage: number; readonly tableNo: number } {
  const [stage, tableNo] = id.split("/").slice(-3).map(Number) as [number, number, number];
  return { stage, tableNo };
}
