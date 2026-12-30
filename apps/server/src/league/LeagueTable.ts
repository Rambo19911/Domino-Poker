import type { MultiplayerCommand, PlayerSnapshot } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";

import { GameDirector, type StepResult } from "../rooms/GameDirector.js";
import { pacingDelayAfter, type Pace } from "../rooms/pacing.js";
import { RoomEngine } from "../rooms/RoomEngine.js";
import { noopTurnTimerScheduler, type Clock, type TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { actionOf, wordOf, type TableAction } from "./actions.js";
import type { LeagueDay, LeagueRun, LeagueStore } from "./LeagueStore.js";

/** Longer than what is left of any day, and a game ends with its day: no turn runs out. */
const NO_CLOCK_MS = 86_400_000;
const PERSON = 0;

/** What the person may see. It holds no account and no group, and no deadline: a move has no clock. */
export type LeagueTableView = Omit<PlayerSnapshot, "deadlineAt">;

/** What the person does. `turnId` is the turn the page saw. */
export type LeagueTableCommand = { readonly requestId: string; readonly turnId: string } & TableAction;

export type LeagueTableOutcome =
  /** It is saved, and the view shows it. */
  | { readonly ok: true }
  /** The game does not take it: `code` is the game's own. Nothing changed. */
  | { readonly ok: false; readonly reason: "refused"; readonly code: string }
  /** The table is closed, perhaps in the middle of it: only the run, opened again, tells whether it counted. */
  | { readonly ok: false; readonly reason: "closed" };

const CLOSED = { ok: false, reason: "closed" } as const;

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
 */
export class LeagueTable {
  private readonly engine: RoomEngine;
  private readonly director: GameDirector;
  private readonly gameId: string;
  private actions: readonly string[];
  private rev: number;
  private shown: LeagueTableView;
  /** Ends when what the person did last is saved and shown, or the table is closed. */
  private following: Promise<void> = Promise.resolve();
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
      turnDurationMs: NO_CLOCK_MS
    });
    run.actions.forEach((word, index) => {
      if (!this.playAgain(word)) throw new Error(`Action ${index + 1} of a run of ${run.day} does not fit its game.`);
    });
    this.actions = run.actions;
    this.rev = run.rev;
    this.shown = this.look();
    this.goOnAfter(this.pauseFor(0));
  }

  view(): LeagueTableView {
    return this.shown;
  }

  /** Answers when it is saved and shown. A copy of a request changes nothing and waits for the same answer. */
  async command(command: LeagueTableCommand): Promise<LeagueTableOutcome> {
    if (this.isClosed) return CLOSED;
    const { accepted, idempotentReplay, events, errors } = this.engine.dispatch(this.gameCommand(this.shown.viewerPlayerId, { ...command, requestId: `person:${command.requestId}` }));
    if (!accepted) return { ok: false, reason: "refused", code: errors[0]!.code };
    if (!idempotentReplay) {
      const trickComplete = events.some(({ event }) => event.type === "TRICK_COMPLETED");
      this.following = this.guarded(() => this.follow({ events, status: "bot-acted", trickComplete }));
    }
    await this.following;
    return this.isClosed ? CLOSED : { ok: true };
  }

  /** Nothing is shown or saved any more, but for a save that is under way. The view stays. */
  dispose(): void {
    this.isClosed = true;
    this.deps.scheduler.cancel();
  }

  /** A seat does what is saved of it. The bots are not asked again. */
  private playAgain(word: string): boolean {
    while (this.engine.getGameState().currentTurn === undefined) {
      if (this.director.step().status === "game-over") return false;
    }
    const { playerId, turnId } = this.engine.getGameState().currentTurn!;
    return this.engine.dispatch(this.gameCommand(playerId, { requestId: `saved:${turnId}`, turnId, ...actionOf(word) })).accepted;
  }

  private goOnAfter(delayMs: number): void {
    this.deps.scheduler.schedule(this.deps.clock() + delayMs, () => void this.guarded(() => this.follow(this.director.step())));
  }

  /** The game has made a step: what a seat did in it is saved, then it is shown, then the next one comes. */
  private async follow(step: StepResult): Promise<void> {
    if (step.status === "game-over") return;
    const word = wordOf(step.events.map(({ event }) => event));
    if (word !== undefined && !(await this.save(word))) return;
    this.shown = this.look();
    if (step.status !== "awaiting-human") this.goOnAfter(this.pauseFor(pacingDelayAfter(step, this.deps.pace)));
    this.deps.onShown(this.shown);
  }

  /** False when the table was closed meanwhile, or is now. */
  private async save(word: string): Promise<boolean> {
    this.actions = [...this.actions, word];
    const { userId, day, hints } = this.run;
    const { phase, currentRound, totalRounds, players } = this.engine.getGameState().coreState;
    const isLast = phase === "roundEnd" && currentRound === totalRounds;
    const end = isLast ? { end: { points: players[PERSON]!.totalScore, at: this.deps.clock() } } : {};
    const isSaved = await this.deps.saveRun({ userId, day, rev: this.rev, actions: this.actions, hints, ...end });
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

  /** `delayMs`, or longer while the result of a round is shown. */
  private pauseFor(delayMs: number): number {
    return this.engine.getGameState().coreState.phase === "roundEnd" ? this.deps.pace.roundPauseMs : delayMs;
  }

  private look(): LeagueTableView {
    const { deadlineAt: _deadlineAt, ...view } = this.engine.getSnapshotForPlayer(this.engine.getGameState().players[PERSON]!.playerId);
    return view;
  }

  private gameCommand(playerId: string, { requestId, turnId, ...action }: LeagueTableCommand): MultiplayerCommand {
    const base = { gameId: this.gameId, requestId, playerId, turnId, now: 0 };
    return action.type === "bid"
      ? { ...base, type: "SUBMIT_BID", bid: action.bid }
      : { ...base, type: "SUBMIT_MOVE", tile: action.tile, declaredNumber: action.declaredNumber };
  }
}
