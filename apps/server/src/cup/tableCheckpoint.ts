import type { LightningCharge } from "@domino-poker/core";
import type { MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { cup } from "@domino-poker/shared";
import { z } from "zod";

import type { CupTableInput } from "./tableInput.js";

/**
 * What a cup table writes down at the end of a round, and all it needs to be
 * rebuilt at that round boundary after a restart (`cup_checkpoints.state_json`).
 *
 * It is taken only between rounds, so it holds no hand and no open turn, and it
 * holds no seed: the deals of a rebuilt table are derived again from the cup's
 * seed and the deal attempt its caller gives it, and so is what Lightning draws
 * from. Of Lightning it says only whose charge is still to come. Of Crystal Eye it
 * says nothing: who has it stands with the table (`cup_tables.eye_teams`), so a release
 * from before the Eye can read it. Presence is not in it either: a restart drops every
 * connection.
 */

export type CheckpointSeat = (cup.UserSeat & { readonly control: cup.SeatControl }) | cup.FillerSeat;

/** A charge that is not spent. Between rounds it has no tile yet: it takes one of a hand still to be dealt. */
export type CheckpointCharge = Pick<LightningCharge, "seat" | "fromRound">;

/**
 * The game between two rounds. Its id and seeds are the table's to derive, and no turn is open.
 * `charges`: missing at a table nobody owns Lightning at; empty once every charge is spent.
 */
export type CheckpointGame = Omit<MultiplayerGameState, "gameId" | "seed" | "currentTurn" | "lightning" | "eye"> & {
  readonly charges?: readonly CheckpointCharge[] | undefined;
};

export interface CupTableCheckpoint extends cup.TableKey {
  readonly v: 1;
  /** The rounds finished so far, in order. */
  readonly rounds: readonly cup.RoundRecord[];
  readonly seats: cup.Four<CheckpointSeat>;
  readonly game: CheckpointGame;
}

/** The checkpoint of a table whose game has just finished a round. */
export function takeCheckpoint(table: {
  readonly key: cup.TableKey;
  readonly rounds: readonly cup.RoundRecord[];
  readonly seats: cup.Four<cup.SeatAtTable>;
  readonly game: MultiplayerGameState;
}): CupTableCheckpoint {
  const seatOf = (seat: cup.SeatAtTable): CheckpointSeat =>
    seat.kind === "user"
      ? { kind: "user", seat: seat.seat, userId: seat.userId, control: seat.control }
      : { kind: "filler", seat: seat.seat };
  const [a, b, c, d] = table.seats;
  const { turnDurationMs, coreState, players, eventSeq, lightning } = table.game;
  const charges = lightning?.charges.map(({ seat, fromRound }): CheckpointCharge => ({ seat, fromRound }));
  return {
    v: 1,
    ...table.key,
    rounds: table.rounds,
    seats: [seatOf(a), seatOf(b), seatOf(c), seatOf(d)],
    game: { turnDurationMs, coreState, players, eventSeq, ...(charges !== undefined ? { charges } : {}) }
  };
}

// ---- reading one back ----

const count = z.number().int().min(0);
const seatIndex = z.number().int().min(0).max(3);
const tile = z.strictObject({ side1: z.number().int().min(0).max(6), side2: z.number().int().min(0).max(6) });
const playedTile = z.strictObject({ tile, playerIndex: seatIndex, declaredNumber: z.number().int().optional() });

const control = z.union([
  z.strictObject({
    control: z.literal("player"),
    // One short of the autopilot: a player with that many would already be on it.
    timeoutsInARow: count.max(cup.CUP_CONFIG.timeoutsToAutopilot - 1)
  }),
  z.strictObject({ control: z.literal("autopilot") })
]);

const seatAt = <N extends cup.SeatNo>(seat: N) =>
  z.union([
    z.strictObject({ kind: z.literal("user"), seat: z.literal(seat), userId: z.string().min(1), control }),
    z.strictObject({ kind: z.literal("filler"), seat: z.literal(seat) })
  ]);

const roundSeat = z.strictObject({ bid: z.number().int(), tricksWon: count, points: z.number().int() });
const round = z.strictObject({
  round: z.number().int().min(1),
  dealAttempt: count,
  seats: z.tuple([roundSeat, roundSeat, roundSeat, roundSeat])
});

const corePlayer = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  isAI: z.boolean(),
  playerType: z.enum(["human", "cpu"]),
  // Between rounds every tile has been played.
  hand: z.tuple([]),
  bid: z.number().int(),
  tricksWon: count,
  totalScore: z.number().int(),
  lastAiComment: z.string().nullable().optional()
});

const coreState = z.strictObject({
  players: z.array(corePlayer).length(4),
  currentPlayerIndex: seatIndex,
  dealerIndex: seatIndex,
  // Held to the number of finished rounds below.
  currentRound: z.number(),
  totalRounds: z.number().int(),
  phase: z.literal("roundEnd"),
  lastRoundWinnerIndex: seatIndex.optional(),
  currentTrick: z.tuple([]),
  trickLeaderIndex: seatIndex,
  leadTile: tile.optional(),
  requiredNumber: z.number().int().optional(),
  isTrumpLead: z.boolean(),
  isAceLead: z.boolean(),
  completedTricks: z.array(z.array(playedTile)),
  trickWinners: z.array(seatIndex),
  trickValidations: z.array(
    z.strictObject({
      isValid: z.boolean(),
      actualWinnerIndex: seatIndex,
      expectedWinnerIndex: seatIndex,
      errorMessage: z.string().optional()
    })
  )
});

const gamePlayer = z.strictObject({
  playerId: z.string().min(1),
  seatIndex,
  status: z.enum(["active", "active_with_warning", "inactive", "auto_play", "bot"]),
  inactiveScore: count,
  autoPlayEnabled: z.boolean(),
  connectionState: z.enum(["connected", "disconnected"])
});

const charge = z.strictObject({
  seat: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  fromRound: z.number().int().min(1)
});

const shape: z.ZodType<CupTableCheckpoint> = z.strictObject({
  v: z.literal(1),
  cupId: z.string().min(1),
  stage: count,
  tableNo: count,
  rounds: z.array(round),
  seats: z.tuple([seatAt(0), seatAt(1), seatAt(2), seatAt(3)]),
  game: z.strictObject({
    turnDurationMs: z.literal(cup.CUP_CONFIG.moveClockMs),
    coreState,
    players: z.array(gamePlayer).length(4),
    eventSeq: count,
    charges: z.array(charge).optional()
  })
});

/** What the parts of a well-shaped checkpoint must say about each other. */
function contradiction(checkpoint: CupTableCheckpoint): string | undefined {
  const { rounds, seats, game } = checkpoint;
  const core = game.coreState;
  if (rounds.length !== core.currentRound || rounds.some((played, index) => played.round !== index + 1)) {
    return "its rounds are not the rounds the game has played";
  }
  if (core.currentRound >= core.totalRounds) {
    return "its match is over";
  }
  for (const seat of seats) {
    const player = core.players[seat.seat]!;
    if (player.totalScore !== rounds.reduce((sum, played) => sum + played.seats[seat.seat].points, 0)) {
      return `seat ${seat.seat}'s points do not add up to its score`;
    }
    if (player.isAI !== (seat.kind === "filler")) {
      return `seat ${seat.seat} is not the same kind of seat in the game`;
    }
  }
  const charged = (game.charges ?? []).map((one) => one.seat);
  if (new Set(charged).size !== charged.length || charged.some((seat) => seats[seat].kind === "filler")) {
    return "its Lightning is not of people with one charge each";
  }
  // Every tile of a round is played in it, so a charge of a round that is over is spent.
  if ((game.charges ?? []).some((one) => one.fromRound <= core.currentRound || one.fromRound > core.totalRounds)) {
    return "a charge of Lightning is not of a round to come";
  }
  return undefined;
}

/** A checkpoint as it comes back from the database. Throws if it is not one this code wrote. */
export function parseCheckpoint(value: unknown): CupTableCheckpoint {
  const parsed = shape.safeParse(value);
  const problems = parsed.success
    ? contradiction(parsed.data)
    : parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  if (!parsed.success || problems !== undefined) {
    throw new Error(`This is not a valid checkpoint of a cup table (${problems}).`);
  }
  return parsed.data;
}

/** The checkpoint `value` if it is a valid one of the table `input` describes. Throws otherwise. */
export function checkpointFor(input: CupTableInput, value: unknown): CupTableCheckpoint {
  const checkpoint = parseCheckpoint(value);
  const { stage, tableNo, seats } = input.table;
  if (checkpoint.cupId !== input.cupId || checkpoint.stage !== stage || checkpoint.tableNo !== tableNo) {
    throw new Error("This is a checkpoint of another table.");
  }
  const { totalRounds } = checkpoint.game.coreState;
  if (totalRounds !== input.rounds) {
    throw new Error(`This is a checkpoint of a match of ${totalRounds} rounds, and the table plays ${input.rounds}.`);
  }
  const sameSeat = (mine: cup.Seat, theirs: CheckpointSeat): boolean =>
    mine.kind === "user" ? theirs.kind === "user" && theirs.userId === mine.userId : theirs.kind === "filler";
  if (!seats.every((seat, index) => sameSeat(seat, checkpoint.seats[index]!))) {
    throw new Error("This is a checkpoint with other seats than the table's.");
  }
  return checkpoint;
}
