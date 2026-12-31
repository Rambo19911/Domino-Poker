import type { MultiplayerCommand, MultiplayerGameState, PlayerSnapshot } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";

import { GameDirector, seatActed, type StepResult } from "../rooms/GameDirector.js";
import { nextStepDelay, pacingDelayAfter, type Pace } from "../rooms/pacing.js";
import { RoomEngine } from "../rooms/RoomEngine.js";
import { lightningSeed } from "../store/lightning.js";
import { eyeSeed } from "../teams/eyeTeams.js";
import { noopTurnTimerScheduler, type Clock, type TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { actionOf, hintsIn, hintWord, wordOf, wordOfPress, type TableAction } from "./actions.js";
import type { LeagueDay, LeagueRun, LeagueStore, RunProgress } from "./LeagueStore.js";

/** Longer than what is left of any day, and a game ends with its day: no turn runs out. */
const NO_CLOCK_MS = 86_400_000;
const PERSON = 0;

/** What the person may see. It holds no account and no group, and no deadline: a move has no clock. */
export type LeagueTableView = Omit<PlayerSnapshot, "deadlineAt"> & {
  /** How many hints of the Sage were used in the round on the table; missing for none. */
  readonly hintsUsed?: number | undefined;
  /** The turn that is open has its hint. */
  readonly isHinted?: true | undefined;
};

/** What the person does, or asks the Sage. `turnId` is the turn the page saw. */
export type LeagueTableCommand = PersonsTurn & (TableAction | HintRequest);
export interface PersonsTurn {
  readonly requestId: string;
  readonly turnId: string;
}
interface HintRequest {
  readonly type: "hint";
  /** How many hints a round the person has bought by now. */
  readonly perRound: number;
}

export type LeagueTableOutcome =
  /** It is saved, and the view shows it. */
  | { readonly ok: true }
  /** The game does not take it: `code` is the game's own. Nothing changed. */
  | { readonly ok: false; readonly reason: "refused"; readonly code: string }
  /** The table is closed, perhaps in the middle of it: only the run, opened again, tells whether it counted. */
  | { readonly ok: false; readonly reason: "closed" };

const CLOSED = { ok: false, reason: "closed" } as const;
const refused = (code: string): LeagueTableOutcome => ({ ok: false, reason: "refused", code });

export interface LeagueTableDeps {
  readonly clock: Clock;
  /** Of this table alone: the tempo of what the server does. */
  readonly scheduler: TurnTimerScheduler;
  /** As in the rooms. `roundPauseMs`: how long the result of a round stays before the next is dealt. */
  readonly pace: Pace & { readonly roundPauseMs: number };
  readonly saveRun: LeagueStore["saveRun"];
  /** The view is new, and all it shows is saved. If this throws, the table closes itself. */
  readonly onShown: (view: LeagueTableView) => void;
  /**
   * The table has closed itself: what it holds may not be what is saved. The run has to be opened again. Without an error
   * somebody else has gone on with the run, or the run is over. Never log the error as it is: it may quote the run. Must not throw.
   */
  readonly onLost: (error?: unknown) => void;
}

/** A run whose day was over first has no table any more. */
export type OpenRun = Exclude<LeagueRun, { readonly state: "expired" }>;

/**
 * The table of a day's game: the person in seat 0 and three of the server's bots, by the rules of the rooms.
 *
 * What anybody does at it is saved first, then shown. So the person never sees an answer of the bots that a crash could take
 * back, which would be a second try, and never loses a move they saw. What is saved are the actions of all four seats. A
 * table is made by playing them again, the bots' too: a release that changes the bots does not change a game that has begun.
 *
 * Lightning and Crystal Eye draw from the day's seed: the same back tells everybody of the group the same tile.
 */
export class LeagueTable {
  private readonly engine: RoomEngine;
  private readonly director: GameDirector;
  private readonly gameId: string;
  private progress: RunProgress;
  private rev: number;
  private shown: LeagueTableView;
  /** Ends when what the person did last is saved and shown, or the table is closed. Never rejects. */
  private last: Promise<unknown> = Promise.resolve();
  private isClosed = false;

  /** Stands where the run was saved, and goes on by itself. Throws when the run is not a game of this day. */
  constructor(
    private readonly run: OpenRun,
    day: LeagueDay,
    private readonly deps: LeagueTableDeps
  ) {
    this.gameId = `league:${run.day}`;
    this.engine = new RoomEngine({ clock: deps.clock, scheduler: noopTurnTimerScheduler });
    this.director = new GameDirector({ engine: this.engine, gameId: this.gameId });
    this.engine.dispatch({
      type: "CREATE_GAME",
      gameId: this.gameId,
      requestId: "create",
      seed: day.seed,
      dealers: day.dealers,
      numberOfRounds: league.LEAGUE_CONFIG.rounds,
      turnDurationMs: NO_CLOCK_MS,
      ...(run.lightning ? { lightning: { seed: lightningSeed(day.seed), seats: [PERSON] } } : {}),
      ...(run.eye ? { eye: { seed: eyeSeed(day.seed), teams: [0, null, null, null] } } : {})
    });
    run.actions.forEach((word, index) => {
      if (!this.playAgain(word, index)) throw new Error(`Action ${index + 1} of a run of ${run.day} does not fit its game.`);
    });
    this.progress = { actions: run.actions, hints: run.hints };
    this.rev = run.rev;
    // A turn that has its hint was open. It is again at once, or the first view would not show that it has.
    if (this.isHinted(this.engine.getGameState())) this.director.step();
    this.shown = this.look();
    if (this.engine.getGameState().currentTurn === undefined) this.goOnAfter(0);
  }

  view(): LeagueTableView {
    return this.shown;
  }

  /**
   * Answers when it is saved and shown. A copy of a request changes nothing and waits for the same answer. One request after
   * another: a turn goes on after a hint and a press, and what came while they are saved would be shown with them, unsaved.
   */
  command(command: LeagueTableCommand): Promise<LeagueTableOutcome> {
    const outcome = this.last.then(() => this.obey(command));
    this.last = outcome.catch(() => undefined);
    return outcome;
  }

  /** Nothing is shown or saved any more, but for a save that is under way. The view stays. */
  dispose(): void {
    this.isClosed = true;
    this.deps.scheduler.cancel();
  }

  private async obey(command: LeagueTableCommand): Promise<LeagueTableOutcome> {
    if (this.isClosed) return CLOSED;
    const refusal = command.type === "hint" ? await this.hint(command) : await this.act(command);
    if (refusal !== undefined) return refused(refusal);
    return this.isClosed ? CLOSED : { ok: true };
  }

  /** Why the game does not take it, if it does not. */
  private async act({ requestId, turnId, ...action }: PersonsTurn & TableAction): Promise<string | undefined> {
    const { accepted, idempotentReplay, events, errors } = this.engine.dispatch(this.gameCommand(this.shown.viewerPlayerId, { requestId: `person:${requestId}`, turnId }, action));
    if (!accepted) return errors[0]!.code;
    if (idempotentReplay) return undefined;
    await this.guarded(() => (action.type === "eye" ? this.keepInTurn({ actions: [...this.progress.actions, wordOfPress(action)] }) : this.follow(seatActed(events))));
    return undefined;
  }

  /** Counts a hint for the turn; which tile the Sage would play, the page works out. Why there is none, if there is none. */
  private async hint({ turnId, perRound }: PersonsTurn & HintRequest): Promise<string | undefined> {
    const game = this.engine.getGameState();
    if (game.currentTurn?.turnId !== turnId || game.coreState.currentPlayerIndex !== PERSON) return "turn_id_mismatch";
    if (game.coreState.phase !== "playing") return "action_not_allowed";
    if (this.isHinted(game)) return undefined;
    const { hints } = this.progress;
    if (hintsIn(hints, game.coreState.currentRound) >= perRound) return "no_hint_left";
    await this.guarded(() => this.keepInTurn({ hints: [...hints, hintOf(game)] }));
    return undefined;
  }

  /** Whether the person is to play a tile the Sage has been asked about. */
  private isHinted(game: MultiplayerGameState): boolean {
    return game.coreState.currentPlayerIndex === PERSON && this.progress.hints.includes(hintOf(game));
  }

  /** A seat does what is saved of it. The bots are not asked again. */
  private playAgain(word: string, index: number): boolean {
    while (this.engine.getGameState().currentTurn === undefined) {
      if (this.director.step().status === "game-over") return false;
    }
    const { playerId, turnId } = this.engine.getGameState().currentTurn!;
    // Not named after the turn: a press and the bid after it have the same.
    return this.engine.dispatch(this.gameCommand(playerId, { requestId: `saved:${index}`, turnId }, actionOf(word))).accepted;
  }

  private goOnAfter(delayMs: number): void {
    this.deps.scheduler.schedule(this.deps.clock() + this.pauseFor(delayMs), () => void this.guarded(() => this.follow(this.director.step())));
  }

  /** The game has made a step: what a seat did in it is saved, then it is shown, then the next one comes. */
  private async follow(step: StepResult): Promise<void> {
    if (step.status === "game-over") return;
    const word = wordOf(step.events.map(({ event }) => event));
    if (word !== undefined && !(await this.save({ actions: [...this.progress.actions, word] }))) return;
    if (step.status !== "awaiting-human") this.goOnAfter(pacingDelayAfter(step, this.deps.pace));
    this.show();
  }

  /** What leaves the turn open is saved, then shown. */
  private async keepInTurn(more: Partial<RunProgress>): Promise<void> {
    if (await this.save(more)) this.show();
  }

  private show(): void {
    this.shown = this.look();
    this.deps.onShown(this.shown);
  }

  /** False when the table was closed meanwhile, or is now. */
  private async save(more: Partial<RunProgress>): Promise<boolean> {
    this.progress = { ...this.progress, ...more };
    const { userId, day } = this.run;
    const { phase, currentRound, totalRounds, players } = this.engine.getGameState().coreState;
    const isLast = phase === "roundEnd" && currentRound === totalRounds;
    const end = isLast ? { end: { points: players[PERSON]!.totalScore, at: this.deps.clock() } } : {};
    const isSaved = await this.deps.saveRun({ userId, day, rev: this.rev, ...this.progress, ...end });
    if (this.isClosed) return false;
    if (!isSaved) {
      this.lose();
      return false;
    }
    this.rev += 1;
    return true;
  }

  /** Whatever fails, the table must not go on from what may not be saved. */
  private async guarded(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.lose(error);
    }
  }

  private lose(error?: unknown): void {
    if (this.isClosed) return;
    this.dispose();
    this.deps.onLost(error);
  }

  /** `delayMs`, or longer while the result of a round or a tile that Lightning turned up is shown. */
  private pauseFor(delayMs: number): number {
    const { coreState, currentTurn } = this.engine.getGameState();
    if (coreState.phase === "roundEnd") return this.deps.pace.roundPauseMs;
    return nextStepDelay(delayMs, { turn: currentTurn, struckAt: this.engine.struckAt }, this.deps.clock());
  }

  private look(): LeagueTableView {
    const game = this.engine.getGameState();
    const { deadlineAt: _deadlineAt, ...view } = this.engine.getSnapshotForPlayer(game.players[PERSON]!.playerId);
    const hintsUsed = hintsIn(this.progress.hints, view.currentRound);
    return { ...view, ...(hintsUsed > 0 ? { hintsUsed } : {}), ...(this.isHinted(game) ? { isHinted: true } : {}) };
  }

  private gameCommand(playerId: string, turn: PersonsTurn, action: TableAction): MultiplayerCommand {
    const base = { ...turn, gameId: this.gameId, playerId, now: 0 };
    switch (action.type) {
      case "bid":
        return { ...base, type: "SUBMIT_BID", bid: action.bid };
      case "move":
        return { ...base, type: "SUBMIT_MOVE", tile: action.tile, declaredNumber: action.declaredNumber };
      case "eye":
        return { ...base, type: "OPEN_EYE", target: action.seat, back: action.back };
    }
  }
}

/** The word of a hint for the tile that is to come. */
const hintOf = ({ coreState: { currentRound, completedTricks } }: MultiplayerGameState): string => hintWord(currentRound, completedTricks.length + 1);
