/**
 * A finished game of Domino Poker as one player lived it: every tile they chose to play, and
 * beside it only what they knew as they chose. Single player and multiplayer give the same.
 */
import type { GameState, PlayedTile, RevealedTile } from "@domino-poker/core";
import { legalMoves, type MultiplayerLegalMove, type ReplayStep } from "@domino-poker/core/multiplayer";
import { z } from "zod";

const seatSchema = z.int().min(0).max(3);
const pipsSchema = z.int().min(0).max(6);
const tileSchema = z.strictObject({ side1: pipsSchema, side2: pipsSchema });
/** `declaredNumber`: the number a leading tile was called by. A trump and a double are led without one. */
const moveSchema = z.strictObject({ tile: tileSchema, declaredNumber: pipsSchema.optional() });
const eachSeat = <T extends z.ZodType>(value: T) => z.tuple([value, value, value, value]);
const tricksSchema = z.int().min(0).max(7);

const decisionSchema = z.strictObject({
  round: z.int().positive(),
  /** 1 to 7. */
  trick: z.int().min(1).max(7),
  /** The player's own tiles, the one they went on to play among them. */
  hand: z.array(tileSchema).min(1).max(7),
  /**
   * Every tile played in the round so far, in order. Each four are a trick, led by the first of them,
   * so it also tells who did not follow what, and when.
   */
  table: z.array(moveSchema.extend({ seat: seatSchema })).max(27),
  /** By seat. Everyone has bid before the first tile is played. */
  bids: eachSeat(tricksSchema),
  tricksWon: eachSeat(tricksSchema),
  /** The tiles Lightning had turned up and nobody had played yet, the player's own among them. */
  revealed: z.array(z.strictObject({ seat: seatSchema, tile: tileSchema })),
  /** Every move the rules allowed. */
  legal: z.array(moveSchema).min(1),
  played: moveSchema
});

const roundSchema = z.strictObject({
  round: z.int().positive(),
  /** False: the clock or a bot made the bid. */
  ownBid: z.boolean(),
  /** Every tile of the round in the order played, each four a trick: open to all once the round is over. */
  plays: z.array(moveSchema.extend({ seat: seatSchema })).length(28)
});

/** Strict: the server sends its answer through this, so a field that is not named here cannot leave it. */
export const matchReviewSchema = z.strictObject({
  matchId: z.string().min(1),
  /** How many rounds the game had. */
  rounds: z.int().positive(),
  /** Where the player sat. */
  seat: seatSchema,
  /** By seat, as they were at the table. `null`: a bot of a multiplayer table, which has no name of its own. */
  names: eachSeat(z.string().nullable()),
  /** The player's own, in order. What the clock or a bot played for them is not here. */
  decisions: z.array(decisionSchema),
  /** The rounds played to their end while the player was there. Missing where nobody had written them down yet. */
  playedRounds: z.array(roundSchema).optional()
});

export type ReviewDecision = z.infer<typeof decisionSchema>;
export type ReviewRound = z.infer<typeof roundSchema>;
export type MatchReview = z.infer<typeof matchReviewSchema>;

/** A finished game in a list of the latest ones. */
export const reviewSummarySchema = z.strictObject({
  matchId: z.string().min(1),
  /** ms */
  finishedAt: z.int().nonnegative(),
  rounds: z.int().positive(),
  /** 1 to 4. */
  placement: z.int().min(1).max(4)
});

export type ReviewSummary = z.infer<typeof reviewSummarySchema>;

/** `GET /review/recent`: the player's own games, the latest first. */
export const recentReviewsSchema = z.strictObject({ games: z.array(reviewSummarySchema) });

/** How many of the latest games are listed, and how many a browser keeps. */
export const RECENT_REVIEWS = 5;

/** What the player to move knew in `game`, and the move they then made. No other hand is read. */
export function reviewDecision(game: GameState, revealed: readonly RevealedTile[], played: MultiplayerLegalMove): ReviewDecision {
  const player = game.players[game.currentPlayerIndex]!;
  return {
    round: game.currentRound,
    trick: game.completedTricks.length + 1,
    hand: [...player.hand],
    table: [...game.completedTricks.flat(), ...game.currentTrick].map((play) => ({ seat: play.playerIndex, ...moveOf(play) })),
    bids: bySeat(game, ({ bid }) => bid),
    tricksWon: bySeat(game, ({ tricksWon }) => tricksWon),
    revealed: revealed.map(({ seat, tile }) => ({ seat, tile })),
    legal: legalMoves({ coreState: game }, player.id).map(moveOf),
    played: moveOf(played)
  };
}

/** The tiles the player chose themselves in a replayed game: not what the clock played for them, nor the bot after they left. */
export function reviewDecisions(steps: readonly ReplayStep[], playerId: string): ReviewDecision[] {
  const decisions: ReviewDecision[] = [];
  let missedTurn: string | undefined;
  for (const [index, { event }] of steps.entries()) {
    if (event === undefined) continue;
    if (event.type === "PLAYER_LEFT" && event.playerId === playerId) break;
    if (event.type === "TURN_TIMEOUT") missedTurn = event.turnId;
    if (event.type === "MOVE_ACCEPTED" && event.playerId === playerId && event.turnId !== missedTurn) {
      const { state, revealed } = steps[index - 1]!;
      decisions.push(reviewDecision(state, revealed, event));
    }
  }
  return decisions;
}

/** A round that is over, or `undefined` while it goes on. */
export function reviewRound({ completedTricks, currentRound }: GameState, ownBid: boolean): ReviewRound | undefined {
  if (completedTricks.length < 7) return undefined;
  return { round: currentRound, ownBid, plays: completedTricks.flat().map((play) => ({ seat: play.playerIndex, ...moveOf(play) })) };
}

/** The rounds of a replayed game that ended before the player left it. */
export function reviewRounds(steps: readonly ReplayStep[], playerId: string): ReviewRound[] {
  const rounds: ReviewRound[] = [];
  let missedTurn: string | undefined;
  let ownBid = false;
  for (const { event, state } of steps) {
    if (event?.type === "PLAYER_LEFT" && event.playerId === playerId) break;
    if (event?.type === "TURN_TIMEOUT") missedTurn = event.turnId;
    if (event?.type === "BID_ACCEPTED" && event.playerId === playerId) ownBid = event.turnId !== missedTurn;
    const over = reviewRound(state, ownBid);
    if (over !== undefined && rounds.at(-1)?.round !== over.round) rounds.push(over);
  }
  return rounds;
}

const moveOf = ({ tile, declaredNumber }: MultiplayerLegalMove | PlayedTile) => ({ tile, ...(declaredNumber === undefined ? {} : { declaredNumber }) });

function bySeat(game: GameState, read: (player: GameState["players"][number]) => number): ReviewDecision["bids"] {
  const [first, second, third, fourth] = game.players;
  return [read(first!), read(second!), read(third!), read(fourth!)];
}
