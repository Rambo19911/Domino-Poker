import type { EyePress } from "../../src/league/actions.js";
import type { LeagueDay, LeagueRun, RunSave } from "../../src/league/LeagueStore.js";
import { LeagueTable, type LeagueTableCommand, type LeagueTableOutcome, type LeagueTableView, type OpenRun } from "../../src/league/LeagueTable.js";
import { FakeClock } from "../cup/fakeClock.js";

type Tile = LeagueTableView["hand"][number];

/** The bot in seat 1 bids first in round 1, and the person last. */
export const DAY: LeagueDay = { groupId: "the-group", day: "20270111", seed: "5eed".repeat(16), dealers: [0, 1, 2, 3, 0, 1, 2] };
export const NEW_RUN: OpenRun = { userId: "the-account", day: DAY.day, groupId: DAY.groupId, lightning: false, eye: false, startedAt: 1, actions: [], hints: ["kept"], rev: 0, state: "playing" };
/** The same for somebody who has all that helps in a game. */
export const HELPED_RUN: OpenRun = { ...NEW_RUN, lightning: true, eye: true, hints: [] };
/** What the last level of the Sage that brings hints gives in a round. */
export const HINTS = 3;
export const PACE = { botPaceMs: 800, trickPauseMs: 2_000, roundPauseMs: 8_000 };

/** Where the runs are: the real store, or the one below. */
export interface RunKeeper {
  load(): Promise<LeagueRun>;
  saveRun(save: RunSave): Promise<boolean>;
}

/** What goes wrong with a save: nothing was written; it was written but nobody heard; another server's table had written the same before. */
export type Trouble = "not written" | "not answered" | "overtaken";

/** One run, saved by the rules of the real store. */
export class RunInMemory implements RunKeeper {
  readonly saves: RunSave[] = [];

  constructor(
    public run: LeagueRun = NEW_RUN,
    private readonly troubleWith: (nr: number) => Trouble | undefined = () => undefined
  ) {}

  async load(): Promise<LeagueRun> {
    return this.run;
  }

  async saveRun(save: RunSave): Promise<boolean> {
    this.saves.push(save);
    const trouble = this.troubleWith(this.saves.length);
    if (trouble === "not written") throw new Error("the database is away");
    const isWritten = this.write(save);
    if (trouble === "not answered") throw new Error("the connection broke");
    return isWritten && trouble === undefined;
  }

  private write({ rev, actions, hints, end }: RunSave): boolean {
    if (this.run.state !== "playing" || this.run.rev !== rev) return false;
    const { state: _state, ...kept } = this.run;
    const next = { ...kept, actions, hints, rev: rev + 1 };
    this.run = end === undefined ? { ...next, state: "playing" } : { ...next, state: "finished", points: end.points, finishedAt: end.at };
    return true;
  }
}

/** A view as the person saw it, and what was saved by then. */
export interface Seen {
  readonly view: LeagueTableView;
  readonly saved: LeagueRun;
}

/** The person, always the same way: bids 2, and plays the first tile of the hand the game takes. */
export const BID = 2;
const declarations = ({ side1, side2 }: Tile): readonly (number | undefined)[] => [undefined, side1, side2];

export const isPersonsTurn = ({ turnId, currentPlayerIndex }: LeagueTableView): boolean => turnId !== undefined && currentPlayerIndex === 0;

export type PersonsAction =
  | Pick<Extract<LeagueTableCommand, { type: "bid" }>, "type" | "bid">
  | Pick<Extract<LeagueTableCommand, { type: "move" }>, "type" | "tile" | "declaredNumber">
  | PersonsHelp;
export type PersonsHelp = EyePress | { readonly type: "hint" };

/** The help the person takes in this turn, always the same way: the Eye before the bid or in the fourth trick, a hint in the first tricks but one. */
export function helpIn({ phase, currentRound, completedTricks, ownEye, isHinted, hintsUsed = 0 }: LeagueTableView): PersonsHelp | undefined {
  const isRoundOfTheEye = currentRound % 2 === 1 || completedTricks.length === 3;
  if (ownEye === "ready" && isRoundOfTheEye) return { type: "eye", seat: ([1, 2, 3] as const)[currentRound % 3]!, back: currentRound % 4 };
  const isTrickOfAHint = phase === "playing" && completedTricks.length % 2 === 0;
  return isTrickOfAHint && isHinted !== true && hintsUsed < HINTS ? { type: "hint" } : undefined;
}

/** A help that is refused leaves the view as it was, and would be asked for without an end. */
export function isTaken(outcome: LeagueTableOutcome): LeagueTableOutcome {
  if (!outcome.ok && outcome.reason === "refused") throw new Error(`the help is refused: ${outcome.code}`);
  return outcome;
}

/** What the person does in their turn. */
export async function actFor({ hand, phase }: LeagueTableView, say: (action: PersonsAction) => Promise<LeagueTableOutcome>): Promise<LeagueTableOutcome> {
  if (phase === "bidding") return say({ type: "bid", bid: BID });
  for (const tile of hand) {
    for (const declaredNumber of declarations(tile)) {
      const outcome = await say({ type: "move", tile, declaredNumber });
      if (outcome.ok || outcome.reason === "closed") return outcome;
    }
  }
  throw new Error("the game takes none of the tiles");
}

/** A page at the table of a run. Whenever the table closes itself, the page opens the run again. */
export class TableWorld {
  readonly clock = new FakeClock();
  readonly seen: Seen[] = [];
  readonly losses: unknown[] = [];
  private readonly told = new Set<string>();
  private open: LeagueTable | undefined;
  private isLost = false;
  private lastSaved: LeagueRun | undefined;
  private saving = 0;
  private requests = 0;

  constructor(
    readonly keeper: RunKeeper = new RunInMemory(),
    private readonly day = DAY,
    /** What the person does before the bid or the move of a turn. */
    private readonly help: (view: LeagueTableView) => PersonsHelp | undefined = () => undefined
  ) {}

  get table(): LeagueTable {
    return this.open!;
  }

  get view(): LeagueTableView {
    return this.table.view();
  }

  /** The table of the run as it is saved now. The one before, if any, is gone, as in a crash. */
  async reopen(): Promise<this> {
    this.open?.dispose();
    const run = await this.keeper.load();
    if (run.state === "expired") throw new Error("the day is over");
    this.open = new LeagueTable(run, this.day, {
      clock: this.clock.now,
      scheduler: this.clock.createScheduler(),
      pace: PACE,
      saveRun: (save) => this.save(save),
      onShown: (view) => this.see(view, this.lastSaved!),
      onLost: (error) => {
        this.losses.push(error);
        this.isLost = true;
      }
    });
    this.isLost = false;
    this.lastSaved = run;
    this.see(this.view, run);
    return this;
  }

  /** The views one after another, each once: a page that opens the run again sees the last one again. */
  story(): readonly string[] {
    return [...this.told];
  }

  /** Plays until `done`, or to the end of the game. */
  async play(done: (world: TableWorld) => boolean = () => false): Promise<void> {
    while (!done(this) && (this.isLost || this.view.phase !== "gameEnd")) {
      if (this.isLost) await this.reopen();
      else if (isPersonsTurn(this.view)) await this.act();
      else await this.tick();
    }
  }

  /** The next timer goes off, and what came of it is over. */
  async tick(): Promise<void> {
    this.clock.advance(this.clock.nextFireAt()! - this.clock.now());
    do await new Promise((resolve) => setImmediate(resolve));
    while (this.saving > 0);
  }

  /** The person's bid or move, or what comes before it. */
  async act(): Promise<LeagueTableOutcome> {
    const help = this.help(this.view);
    return help === undefined ? actFor(this.view, (action) => this.say(action)) : isTaken(await this.say(help));
  }

  say(action: PersonsAction): Promise<LeagueTableOutcome> {
    const turn = { requestId: `r${(this.requests += 1)}`, turnId: this.view.turnId! };
    return this.table.command(action.type === "hint" ? { ...turn, ...action, perRound: HINTS } : { ...turn, ...action });
  }

  private see(view: LeagueTableView, saved: LeagueRun): void {
    this.seen.push({ view, saved });
    this.told.add(JSON.stringify(view));
  }

  private async save(save: RunSave): Promise<boolean> {
    this.saving += 1;
    try {
      const isSaved = await this.keeper.saveRun(save);
      this.lastSaved = await this.keeper.load();
      return isSaved;
    } finally {
      this.saving -= 1;
    }
  }
}

/** How many bids and moves of the game the view tells of. */
export function actionsIn({ currentRound, players, completedTricks, currentTrick }: LeagueTableView): number {
  return (currentRound - 1) * 32 + players.filter(({ bid }) => bid >= 0).length + completedTricks.length * 4 + currentTrick.length;
}

/** The bids and moves among what a run keeps. */
export const movesOf = (actions: readonly string[]): readonly string[] => actions.filter((word) => !word.startsWith("e"));
