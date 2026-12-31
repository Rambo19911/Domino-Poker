import { ownChoice, playedRound, type OwnChoice, type PlayedRound } from "@domino-poker/analyst/playedRound";
import { createEye, type EyeSetup, type MultiplayerCommand, type MultiplayerGameState, type PlayerSnapshot } from "@domino-poker/core/multiplayer";
import { cup, type PublicLoadout } from "@domino-poker/shared";

import { GameDirector, seatActed } from "../rooms/GameDirector.js";
import { nextStepDelay, pacingDelayAfter, type Pace } from "../rooms/pacing.js";
import { RoomEngine, type SequencedRoomEvent } from "../rooms/RoomEngine.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { checkpointFor, takeCheckpoint, type CupTableCheckpoint } from "./tableCheckpoint.js";
import { tableEventsOf } from "./tableEvents.js";
import { tableInputProblem, type CupTableInput } from "./tableInput.js";

export type { CupTableCheckpoint } from "./tableCheckpoint.js";
export type { CupTableInput } from "./tableInput.js";

/**
 * One table of a Weekly Cup stage, from "seated" to its result.
 *
 * It is the multiplayer room's own `RoomEngine` and `GameDirector` under another
 * policy, not a second game runtime. The engine applies the rules and runs the
 * move clock; the director opens turns and plays the seats nobody is waited for.
 * What this class adds:
 *
 * - seats belong to accounts (`userId`), never to a connection, and are never
 *   given away;
 * - every round is dealt from the cup's seed (`cup.dealSeed`), so the deals can
 *   be recomputed after the cup;
 * - it starts itself at the instant it was opened with, and until then shows
 *   no tile; every deal is shown for a pause before its first turn opens;
 * - a person's seat has `control` (who makes its moves) and `presence` (whether
 *   the account is connected), and only control affects play;
 * - after each round it hands out a checkpoint and waits until it is saved;
 * - when the match is over it reports the result `cup.rankTable` ranks.
 *
 * It knows no network, no database and no money: it reports through
 * `CupTableListener` and is driven by a clock, by commands and by its caller.
 * It never pays and never writes multiplayer statistics, because nothing here
 * can.
 */

type Tile = PlayerSnapshot["hand"][number];

/** A person's bid, move or press with Crystal Eye on a back of `seat`. `turnId` is the turn the client saw (`game.turnId` of a view). */
export type CupTableCommand =
  | { readonly type: "bid"; readonly requestId: string; readonly turnId: string; readonly bid: number }
  | {
      readonly type: "move";
      readonly requestId: string;
      readonly turnId: string;
      readonly tile: Tile;
      readonly declaredNumber?: number;
    }
  | { readonly type: "eye"; readonly requestId: string; readonly turnId: string; readonly seat: cup.SeatNo; readonly back: number };

export type CupTableOutcome =
  | { readonly ok: true }
  /** The account holds no seat at this table. Nothing changed. */
  | { readonly ok: false; readonly reason: "not_seated" }
  /** The table was disposed of. Nothing changed. */
  | { readonly ok: false; readonly reason: "stopped" }
  /** The game refused the command: `code` is the game's own error code. Nothing changed. */
  | { readonly ok: false; readonly reason: "rejected"; readonly code: string };

const OK: CupTableOutcome = { ok: true };
const NOT_SEATED = { ok: false, reason: "not_seated" } as const;
const STOPPED = { ok: false, reason: "stopped" } as const;

/** Something anyone at the table may be told: the game's events since the last update. */
export interface CupTableUpdate {
  readonly events: readonly SequencedRoomEvent[];
}

export interface CupTableListener {
  /**
   * The views are new: play moved on, a seat's control or presence changed, or
   * the table came to another moment (`events` is empty for the last two). The
   * table can be read from inside the call and already shows what the update is about.
   */
  onUpdate(update: CupTableUpdate): void;
  /**
   * A round that is not the last is over. The next round is dealt only after
   * `checkpointSaved(checkpoint.rounds.length)`: a table must never be ahead of
   * what a restart could rebuild. It is not dealt sooner than one round pause
   * after the round ended either; whichever comes later decides.
   * `played`: the round that has just ended, if a person chose anything in it.
   */
  onCheckpoint(checkpoint: CupTableCheckpoint, played: PlayedRound | undefined): void;
  /** The match is over. Called once. `played`: its last round, as above. */
  onResult(result: cup.MatchResult, played: PlayedRound | undefined): void;
}

export interface CupTableDeps {
  readonly clock: Clock;
  /**
   * One timer each; the table asks for two: the move clock, and one for all it
   * does at its own tempo (the start, the pauses, the moves the server makes).
   */
  readonly createScheduler: () => TurnTimerScheduler;
  /** The tempo of server-made moves: the multiplayer rooms' own two numbers. */
  readonly pace: Pace;
  readonly listener: CupTableListener;
  /**
   * Told what the listener threw and in which call. The table goes on as if the
   * call had returned: no stage has a time limit, so a table that stopped moving
   * would hang the whole cup. Left out, the error is dropped.
   */
  readonly onListenerError?: (error: unknown, during: ListenerCall) => void;
}

export type ListenerCall = "update" | "checkpoint" | "result";

/** As in `cup_tables.state`: seated until its start instant, complete once its match is over. */
export type CupTableState = "seated" | "running" | "complete";

type PersonSeat = Extract<cup.SeatAtTable, { readonly kind: "user" }>;

/** The input, if a table can be made of it. Throws otherwise. */
function valid(input: CupTableInput): CupTableInput {
  const problem = tableInputProblem(input);
  if (problem !== undefined) {
    throw new Error(`Cup table ${input.cupId}/${input.table.stage}/${input.table.tableNo}: ${problem}`);
  }
  return input;
}

/** Who plays with Crystal Eye, and the order of the backs as this deal attempt has it. */
function eyeOf({ eyeTeams: teams, masterSeed, table: { stage, tableNo }, dealAttempt }: CupTableInput): EyeSetup | undefined {
  return teams && { seed: cup.eyeSeed(masterSeed, stage, tableNo, dealAttempt), teams };
}

/** The four seats with `changed` in its own place. */
function withSeat(seats: cup.Four<cup.SeatAtTable>, changed: cup.SeatAtTable): cup.Four<cup.SeatAtTable> {
  const at = (seat: cup.SeatNo): cup.SeatAtTable => (seat === changed.seat ? changed : seats[seat]);
  return [at(0), at(1), at(2), at(3)];
}

/**
 * Where a table that is neither over nor stopped is in its match. All but
 * `saving` are a `cup.TableMoment` as they stand, and are shown as they are.
 */
type Live =
  | { readonly kind: "countdown"; readonly startsAt: number }
  | { readonly kind: "dealing"; readonly until: number }
  | { readonly kind: "play" }
  /** Round `round` is over and on show, until `shownUntil` at least; its checkpoint is not saved yet. */
  | { readonly kind: "saving"; readonly round: number; readonly shownUntil: number }
  /** Round `round` is over, on show and saved: the next round is dealt at `until`. */
  | { readonly kind: "round_result"; readonly round: number; readonly until: number };

type Phase =
  | Live
  | { readonly kind: "over"; readonly result: cup.MatchResult }
  /** Disposed of before the match was over. Nothing moves it again. */
  | { readonly kind: "stopped"; readonly was: Live };

export class CupTableHost {
  readonly key: cup.TableKey;
  private readonly masterSeed: cup.MasterSeed;
  private readonly dealAttempt: number;
  /** Rounds of the match, as the table's stage plays them. */
  private readonly totalRounds: number;
  private readonly gameId: string;
  private readonly clock: Clock;
  private readonly pace: Pace;
  private readonly listener: CupTableListener;
  private readonly onListenerError: (error: unknown, during: ListenerCall) => void;
  private readonly engine: RoomEngine;
  private readonly director: GameDirector;
  /**
   * Times what the table does itself: its start, its pauses and the steps the
   * server takes. They never overlap, so one timer serves. The move clock is the
   * engine's own.
   */
  private readonly pacing: TurnTimerScheduler;
  private seats: cup.Four<cup.SeatAtTable>;
  private rounds: readonly cup.RoundRecord[];
  private phase: Phase;
  /** What the people have chosen themselves in the round that plays: it leaves the table only with the round's end. */
  private own: OwnChoice[] = [];
  private turns = 0;
  /** What the pacing timer will do, and when: what the table waits for unless a person's move clock runs. */
  private pending: { readonly kind: cup.TableWait["kind"]; readonly at: number; readonly run: () => void } | undefined;
  /** The round this table dealt anew when it was rebuilt after a restart. */
  private readonly recovered: { readonly round: number } | undefined;
  /** The server cannot save: a timeout hands no seat to the autopilot. */
  private paused = false;

  /**
   * A table as the draw made it. Until `input.startsAt` it counts down and shows
   * no tile; at that instant it starts itself. If the instant is past as the
   * table is opened, its countdown is behind it (the table is being opened again
   * after a crash): it starts at once, with round 1 on show for the deal pause.
   * `openedBefore`: a server opened it before, so a round 1 dealt at once is
   * dealt anew, and the table says so.
   */
  static open(input: CupTableInput, deps: CupTableDeps, openedBefore = false): CupTableHost {
    return new CupTableHost(valid(input), deps, undefined, openedBefore);
  }

  /**
   * The table rebuilt at a round boundary from `checkpoint`, a value read back
   * from storage. The finished rounds keep their points; the round that was
   * interrupted is dealt anew from `input.dealAttempt`, which the caller must
   * have raised and saved first. A table that has no checkpoint yet is simply
   * opened again with the raised deal attempt. A table with a checkpoint had
   * started, so it goes on as it is rebuilt, whatever `input.startsAt` says.
   */
  static restore(input: CupTableInput, checkpoint: unknown, deps: CupTableDeps): CupTableHost {
    return new CupTableHost(valid(input), deps, checkpointFor(valid(input), checkpoint), true);
  }

  private constructor(input: CupTableInput, deps: CupTableDeps, from: CupTableCheckpoint | undefined, openedBefore: boolean) {
    const { stage, tableNo } = input.table;
    this.key = { cupId: input.cupId, stage, tableNo };
    this.masterSeed = input.masterSeed;
    this.dealAttempt = input.dealAttempt;
    this.totalRounds = input.rounds;
    this.gameId = `${input.cupId}:${stage}:${tableNo}`;
    this.clock = deps.clock;
    this.pace = deps.pace;
    this.listener = deps.listener;
    this.onListenerError = deps.onListenerError ?? (() => undefined);
    this.pacing = deps.createScheduler();
    const seatAt = (seat: cup.Seat): cup.SeatAtTable => {
      const before = from?.seats[seat.seat];
      const control = before?.kind === "user" ? before.control : cup.PLAYER_IN_CONTROL;
      // A restart drops every connection, so presence always starts offline.
      return seat.kind === "user"
        ? {
            ...seat,
            publicKey: input.publicKeys[seat.userId]!,
            displayName: input.displayNames[seat.userId]!,
            avatar: input.avatars[seat.userId]!,
            ...(input.patrons?.includes(seat.userId) === true ? { patron: true } : {}),
            control,
            presence: "offline"
          }
        : seat;
    };
    const [a, b, c, d] = input.table.seats;
    this.seats = [seatAt(a), seatAt(b), seatAt(c), seatAt(d)];
    this.rounds = from?.rounds ?? [];
    const eye = eyeOf(input);
    this.engine = new RoomEngine({
      clock: deps.clock,
      scheduler: deps.createScheduler(),
      onTurnTimeout: (events) => this.afterTimeout(events),
      // The game reads its seed only to deal a round whose seed is not named, and the
      // table names every one. So it only has to be a seed of this table.
      ...(from !== undefined ? { initialState: this.gameOf(from, eye) } : {})
    });
    this.director = new GameDirector({
      engine: this.engine,
      gameId: this.gameId,
      createTurnId: () => this.nextTurnId(),
      playsFor: (playerId) => this.onAutopilot(playerId)
    });
    if (from !== undefined) {
      this.recovered = { round: from.rounds.length + 1 };
      this.dealRound(from.rounds.length + 1);
      this.phase = this.dealing();
      return;
    }
    this.recovered = openedBefore && this.clock() >= input.startsAt ? { round: 1 } : undefined;
    this.must({
      type: "CREATE_GAME",
      gameId: this.gameId,
      requestId: "cup:create",
      seed: this.dealSeedOf(1),
      // Named, or it would come from the seed above and change when round 1 is dealt again.
      dealerIndex: cup.firstDealer(this.masterSeed, stage, tableNo),
      humanSeatIndices: this.seats.filter((seat) => seat.kind === "user").map((seat) => seat.seat),
      numberOfRounds: this.totalRounds,
      turnDurationMs: cup.CUP_CONFIG.moveClockMs,
      ...(input.lightningSeats?.length ? { lightning: { seed: this.lightningSeed(), seats: input.lightningSeats } } : {}),
      eye
    });
    this.phase = this.clock() < input.startsAt ? this.countdown(input.startsAt) : this.dealing();
  }

  /** A table that was disposed of says the state it was stopped in. */
  state(): CupTableState {
    const phase = this.phase.kind === "stopped" ? this.phase.was : this.phase;
    switch (phase.kind) {
      case "countdown":
        return "seated";
      case "over":
        return "complete";
      default:
        return "running";
    }
  }

  /** How many rounds of the match are over. */
  roundsOver(): number {
    return this.rounds.length;
  }

  /** The result once the match is over. */
  result(): cup.MatchResult | undefined {
    return this.phase.kind === "over" ? this.phase.result : undefined;
  }

  /** The moment the views show. A table that was disposed of shows the one it was stopped in. */
  private moment(): cup.TableMoment {
    const phase = this.phase.kind === "stopped" ? this.phase.was : this.phase;
    switch (phase.kind) {
      case "saving":
        return { kind: "round_result", round: phase.round };
      case "over":
        return { kind: "over" };
      default:
        return phase;
    }
  }

  /**
   * A bid, a move or a press from the account `userId`. Only a command the game
   * accepts changes anything: a bid or a move is made, returns control to the
   * player and starts the count of timeouts again. A press changes only what the
   * views show: if it counted as being there, the seat would go over to the
   * autopilot a turn later than one that does nothing, and tell everybody that it
   * has the Eye. A copy of a request already made is accepted and changes nothing.
   */
  command(userId: string, command: CupTableCommand): CupTableOutcome {
    const seat = this.listeningTo(userId);
    if ("ok" in seat) {
      return seat;
    }
    const before = this.engine.getGameState();
    const result = this.engine.dispatch(this.toGameCommand(seat, command));
    if (!result.accepted) {
      return { ok: false, reason: "rejected", code: result.errors[0]?.code ?? "unknown" };
    }
    if (result.idempotentReplay) {
      return OK;
    }
    if (command.type === "eye") {
      this.viewsChanged();
      return OK;
    }
    this.own.push(ownChoice(before, seat.seat));
    this.seats = withSeat(this.seats, { ...seat, control: cup.controlAfter(seat.control, "commanded") });
    this.publish(result.events);
    this.stepAfter(pacingDelayAfter(seatActed(result.events), this.pace));
    return OK;
  }

  /**
   * "I'm back": the account takes its seat back from the autopilot. If the
   * autopilot was about to move, the move is left to the player for what is left
   * of the turn's clock.
   */
  resumeControl(userId: string): CupTableOutcome {
    const seat = this.listeningTo(userId);
    if ("ok" in seat) {
      return seat;
    }
    this.seats = withSeat(this.seats, { ...seat, control: cup.controlAfter(seat.control, "resumed") });
    if (seat.control.control !== "player") {
      this.viewsChanged();
    }
    return OK;
  }

  /** Records whether the account is connected. Shown to the table; play never reads it. */
  setPresence(userId: string, presence: cup.Presence): CupTableOutcome {
    const seat = this.listeningTo(userId);
    if ("ok" in seat) {
      return seat;
    }
    if (seat.presence !== presence) {
      this.seats = withSeat(this.seats, { ...seat, presence });
      this.viewsChanged();
    }
    return OK;
  }

  /**
   * Records what the account wears. Shown to the table; play, checkpoints and
   * the result never read it. A look not known yet is not "wears nothing": the
   * one shown stays.
   */
  setLoadout(userId: string, loadout: PublicLoadout | undefined): CupTableOutcome {
    const seat = this.listeningTo(userId);
    if ("ok" in seat) {
      return seat;
    }
    // Every look comes out of one schema, so its fields are always in the same order; none shown is the standard look.
    if (loadout !== undefined && JSON.stringify(seat.loadout ?? {}) !== JSON.stringify(loadout)) {
      this.seats = withSeat(this.seats, { ...seat, loadout });
      this.viewsChanged();
    }
    return OK;
  }

  /**
   * The checkpoint of `rounds` finished rounds is safe. The next round is dealt
   * when the round's result has been on show for its pause: now, if the write
   * took longer than that.
   */
  checkpointSaved(rounds: number): void {
    if (this.phase.kind !== "saving" || this.phase.round !== rounds) {
      return;
    }
    const { round, shownUntil } = this.phase;
    if (this.clock() >= shownUntil) {
      this.dealAfter(round);
      return;
    }
    this.phase = { kind: "round_result", round, until: shownUntil };
    this.later("next_deal", shownUntil, () => this.dealAfter(round));
    this.viewsChanged();
  }

  /**
   * Stops the table for good: both timers are cancelled and nothing moves it
   * again, not even a checkpoint write that ends later. It can still be read.
   * A finished table stays finished.
   */
  dispose(): void {
    this.engine.dispose();
    this.pacing.cancel();
    this.pending = undefined;
    if (this.phase.kind !== "over" && this.phase.kind !== "stopped") {
      this.phase = { kind: "stopped", was: this.phase };
    }
  }

  /**
   * The server can or cannot save. While it cannot, the table says so, and a
   * move clock that runs out still makes the seat's move but never hands the
   * seat to the autopilot. A table that is over or stopped is left as it is.
   */
  pause(paused: boolean): void {
    if (this.paused === paused || this.phase.kind === "over" || this.phase.kind === "stopped") {
      return;
    }
    this.paused = paused;
    this.viewsChanged();
  }

  /**
   * What the table waits for, and the instant it is due. Nothing for a table
   * that is over or stopped, and nothing while a person is waited for whose
   * turn has no clock.
   */
  waitingFor(): cup.TableWait | undefined {
    const { phase, pending } = this;
    if (phase.kind === "over" || phase.kind === "stopped") {
      return undefined;
    }
    if (phase.kind === "saving") {
      return { kind: "checkpoint", at: phase.shownUntil };
    }
    if (pending !== undefined) {
      return { kind: pending.kind, at: pending.at };
    }
    const turn = this.engine.getGameState().currentTurn;
    return turn === undefined ? undefined : { kind: "move_clock", at: turn.deadlineAt + 1 };
  }

  /**
   * Does now what the table waits for, as if its timer had fired: for a table
   * whose timer was lost. A turn whose clock is past is timed out, whoever's it
   * is: the game takes no other move for it any more. A checkpoint is not the
   * table's to save, so a table waiting for one is left as it is.
   */
  nudge(): void {
    const { phase, pending } = this;
    if (phase.kind === "over" || phase.kind === "stopped" || phase.kind === "saving") {
      return;
    }
    const turn = this.engine.getGameState().currentTurn;
    if (turn !== undefined && this.clock() > turn.deadlineAt) {
      // The engine's own request id: if its timer fires after all, it finds the move made.
      const result = this.engine.dispatch({
        type: "TURN_TIMEOUT",
        gameId: this.gameId,
        requestId: `engine-timeout:${turn.turnId}`,
        turnId: turn.turnId,
        now: this.clock()
      });
      if (result.accepted && !result.idempotentReplay) {
        this.afterTimeout(result.events);
      }
      return;
    }
    if (pending !== undefined) {
      this.pacing.cancel();
      this.pending = undefined;
      pending.run();
    }
  }

  /** What anyone may see: no hand, nothing that tells a hidden tile but the ones Lightning has turned up. */
  publicView(): cup.PublicTableView {
    return cup.publicTableView(this.key, this.seats, this.engine.getPublicSnapshot(), this.moment(), this.notices());
  }

  private notices(): cup.TableNotices {
    return { ...(this.recovered !== undefined ? { recovered: this.recovered } : {}), ...(this.paused ? { paused: true } : {}) };
  }

  /** What the account's seat may see: the public view, its own hand, its own charged tile and what Crystal Eye tells it. Nothing for an account not at the table. */
  seatView(userId: string): cup.SeatTableView | undefined {
    const seat = this.seatOf(userId);
    if (seat === undefined) {
      return undefined;
    }
    const mine = this.engine.getSnapshotForPlayer(this.playerIdOf(seat.seat));
    return cup.seatTableView(this.key, this.seats, mine, this.moment(), this.notices());
  }

  /**
   * What a screen may be told of an update: its events with every seat by
   * number, and none of the game's own bookkeeping. Only a hint: the views
   * already show what came of it.
   */
  hints(update: CupTableUpdate): readonly cup.TableEvent[] {
    return tableEventsOf(
      update.events.map(({ event }) => event),
      (playerId) => this.seats.find((seat) => this.playerIdOf(seat.seat) === playerId)?.seat
    );
  }

  // ---- the moments around play ----

  /** Seated: at `startsAt` the tiles of round 1, dealt as the game was made, are shown. */
  private countdown(startsAt: number): Phase {
    this.later("start", startsAt, () => {
      this.phase = this.dealing();
      this.viewsChanged();
    });
    return { kind: "countdown", startsAt };
  }

  /**
   * A round is dealt and on show. Its first turn opens one deal pause from now,
   * so no move clock runs while the tiles are still arriving on a screen.
   */
  private dealing(): Phase {
    const until = this.clock() + cup.CUP_CONFIG.dealPauseMs;
    this.later("deal_pause", until, () => {
      this.phase = { kind: "play" };
      this.step();
    });
    return { kind: "dealing", until };
  }

  /** The pacing timer: `run` at `at`, remembered as what the table waits for until it has run. */
  private later(kind: cup.TableWait["kind"], at: number, run: () => void): void {
    this.pending = { kind, at, run };
    this.pacing.schedule(at, () => {
      this.pending = undefined;
      run();
    });
  }

  /** Deals the round after `round` and puts it on show. */
  private dealAfter(round: number): void {
    const events = this.dealRound(round + 1);
    this.phase = this.dealing();
    this.publish(events);
  }

  // ---- the loop ----

  private stepAfter(delayMs: number): void {
    const now = this.clock();
    const { engine } = this;
    const wait = nextStepDelay(delayMs, { turn: engine.getGameState().currentTurn, struckAt: engine.struckAt }, now);
    this.later("server_move", now + wait, () => this.step());
  }

  /**
   * One step of the match: close a finished round, or let the director open a
   * turn or play a seat it plays for. It stops when a person is waited for: from
   * there the engine's move clock or that person's command carries on.
   */
  private step(): void {
    if (this.engine.getGameState().coreState.phase === "roundEnd") {
      this.endRound();
      return;
    }
    const result = this.director.step();
    this.publish(result.events);
    if (result.status !== "awaiting-human") {
      this.stepAfter(pacingDelayAfter(result, this.pace));
    }
  }

  /** The engine's move clock ran out and the engine made the seat's move. While paused, the seat's control is left as it was. */
  private afterTimeout(events: readonly SequencedRoomEvent[]): void {
    for (const { event } of events) {
      const seat = event.type === "TURN_TIMEOUT" && !this.paused ? this.seatOfPlayer(event.playerId) : undefined;
      if (seat !== undefined) {
        this.seats = withSeat(this.seats, { ...seat, control: cup.controlAfter(seat.control, "timed_out") });
      }
    }
    this.publish(events);
    this.stepAfter(pacingDelayAfter(seatActed(events), this.pace));
  }

  private endRound(): void {
    this.rounds = [...this.rounds, this.roundJustPlayed()];
    const played = playedRound(this.engine.getGameState().coreState, this.own);
    this.own = [];
    if (this.rounds.length < this.totalRounds) {
      const shownUntil = this.clock() + cup.CUP_CONFIG.roundPauseMs;
      this.phase = { kind: "saving", round: this.rounds.length, shownUntil };
      this.viewsChanged();
      const checkpoint = takeCheckpoint({
        key: this.key,
        rounds: this.rounds,
        seats: this.seats,
        game: this.engine.getGameState()
      });
      // If this throws, the checkpoint was not saved: the table goes on waiting for `checkpointSaved`.
      this.tell("checkpoint", () => this.listener.onCheckpoint(checkpoint, played));
      return;
    }
    // After the last round there is no pause, and this only closes the game: nothing is dealt.
    const events = this.must({ type: "START_NEXT_ROUND", gameId: this.gameId, requestId: "cup:close" });
    const result = cup.matchResult({ key: this.key, seats: this.seats, masterSeed: this.masterSeed, rounds: this.rounds });
    this.phase = { kind: "over", result };
    this.publish(events);
    this.tell("result", () => this.listener.onResult(result, played));
  }

  /** Read from the game at the end of a round, before the next deal resets bids and tricks. */
  private roundJustPlayed(): cup.RoundRecord {
    const { players, currentRound } = this.engine.getGameState().coreState;
    const seatAt = (seat: cup.SeatNo): cup.RoundSeat => {
      const { bid, tricksWon, totalScore } = players[seat]!;
      const before = this.rounds.reduce((sum, round) => sum + round.seats[seat].points, 0);
      return { bid, tricksWon, points: totalScore - before };
    };
    return { round: currentRound, dealAttempt: this.dealAttempt, seats: [seatAt(0), seatAt(1), seatAt(2), seatAt(3)] };
  }

  // ---- seats ----

  /** The account's seat, or why the table does not listen to the account. */
  private listeningTo(userId: string): PersonSeat | typeof STOPPED | typeof NOT_SEATED {
    if (this.phase.kind === "stopped") {
      return STOPPED;
    }
    return this.seatOf(userId) ?? NOT_SEATED;
  }

  private seatOf(userId: string): PersonSeat | undefined {
    return this.people().find((seat) => seat.userId === userId);
  }

  private seatOfPlayer(playerId: string): PersonSeat | undefined {
    return this.people().find((seat) => this.playerIdOf(seat.seat) === playerId);
  }

  private people(): PersonSeat[] {
    return this.seats.filter((seat): seat is PersonSeat => seat.kind === "user");
  }

  /** The game's own id for the player in a seat. */
  private playerIdOf(seat: cup.SeatNo): string {
    return this.engine.getGameState().players[seat]!.playerId;
  }

  private onAutopilot(playerId: string): boolean {
    return this.seatOfPlayer(playerId)?.control.control === "autopilot";
  }

  // ---- the game ----

  /** The game as the checkpoint left it, with the seeds it does not hold. No tile is face up between rounds, and none is open. */
  private gameOf({ game: { charges, ...game } }: CupTableCheckpoint, eye: EyeSetup | undefined): MultiplayerGameState {
    return {
      ...game,
      gameId: this.gameId,
      seed: this.dealSeedOf(1),
      ...(charges !== undefined ? { lightning: { seed: this.lightningSeed(), charges, revealed: [] } } : {}),
      eye: createEye(eye)
    };
  }

  private lightningSeed(): string {
    return cup.lightningSeed(this.masterSeed, this.key.stage, this.key.tableNo);
  }

  /** Deals a round after the first, from the cup's seed for that round. */
  private dealRound(round: number): readonly SequencedRoomEvent[] {
    return this.must({
      type: "START_NEXT_ROUND",
      gameId: this.gameId,
      requestId: `cup:deal:${round}`,
      deckSeed: this.dealSeedOf(round)
    });
  }

  private dealSeedOf(round: number): cup.DealSeed {
    return cup.dealSeed(this.masterSeed, this.key.stage, this.key.tableNo, round, this.dealAttempt);
  }

  /**
   * The deal attempt and a counter. Every recovery raises the attempt, so a turn
   * id a client still holds from before a recovery can never fit a turn after it.
   */
  private nextTurnId(): string {
    return `${this.dealAttempt}.${(this.turns += 1)}`;
  }

  private toGameCommand(seat: cup.UserSeat, command: CupTableCommand): MultiplayerCommand {
    const base = {
      gameId: this.gameId,
      // The director's own requests are "dir-<n>:..."; a person's can never look like one.
      requestId: `user:${command.requestId}`,
      playerId: this.playerIdOf(seat.seat),
      turnId: command.turnId,
      now: 0
    };
    switch (command.type) {
      case "bid":
        return { type: "SUBMIT_BID", ...base, bid: command.bid };
      case "move":
        return {
          type: "SUBMIT_MOVE",
          ...base,
          tile: command.tile,
          ...(command.declaredNumber !== undefined ? { declaredNumber: command.declaredNumber } : {})
        };
      case "eye":
        return { type: "OPEN_EYE", ...base, target: command.seat, back: command.back };
    }
  }

  /** A command of the table's own that the game must accept; if it does not, the table is broken. */
  private must(command: MultiplayerCommand): readonly SequencedRoomEvent[] {
    const result = this.engine.dispatch(command);
    if (!result.accepted) {
      const reasons = result.errors.map((error) => `${error.code}: ${error.message}`).join("; ");
      throw new Error(`Cup table ${this.gameId}: ${command.type} was refused (${reasons}).`);
    }
    return result.events;
  }

  private publish(events: readonly SequencedRoomEvent[]): void {
    if (events.length > 0) {
      this.tell("update", () => this.listener.onUpdate({ events }));
    }
  }

  /** The views are new though the game told nothing: a seat or the table's moment changed. */
  private viewsChanged(): void {
    this.tell("update", () => this.listener.onUpdate({ events: [] }));
  }

  /**
   * Every call to the listener goes through here. What it throws is handed to
   * `onListenerError` and goes no further, so the step that told it always
   * finishes; and what the error handler throws is dropped for the same reason.
   */
  private tell(during: ListenerCall, call: () => void): void {
    try {
      call();
    } catch (error) {
      try {
        this.onListenerError(error, during);
      } catch {
        // The reporter of failures failed: there is nobody left to tell.
      }
    }
  }
}
