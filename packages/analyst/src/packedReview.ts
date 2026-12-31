import { completeTrick, createPlayer, playTile, type DominoTile, type GameState, type RevealedTile } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { reviewDecision, type MatchReview, type ReviewDecision, type ReviewEyeTile, type ReviewRound } from "@domino-poker/shared";
import { z } from "zod";

/** In place of a number of plays: the player had yet to bid. */
export const BEFORE_BID = "bid";
/** `when:tile`, one after the other. */
const seenTilesSchema = (when: string) => z.string().regex(new RegExp(`^${when}:[0-3][0-6]{2}( ${when}:[0-3][0-6]{2})*$`, "u"));

/**
 * A review of a game against the computer, small enough for the browser's storage. A round is what
 * the player held and what was played, in order: all else follows from the rules, so it is told
 * again by the function that told it first. In such a game the player chooses every tile they play.
 */
export const packedRoundSchema = z.strictObject({
  /** Who led the first trick; the rules tell who led the others. */
  lead: z.int().min(0).max(3),
  /** One digit a seat. */
  bids: z.string().regex(/^[0-7]{4}$/u),
  /** The player's seven tiles, two digits each. */
  hand: z.string().regex(/^([0-6]{2}){7}$/u),
  /** Every tile, with the number it was called by as a third digit. Games kept by an older version end with the player's last one. */
  plays: z.string().regex(/^[0-6]{2,3}( [0-6]{2,3}){0,27}$/u),
  /** The tiles Lightning turned up: how many plays there had been when the player first saw it, the seat and the tile. Missing for none. */
  revealed: seenTilesSchema(String.raw`\d{1,2}`).optional(),
  /**
   * Those the player opened with Crystal Eye, in the same way: none of them is in `revealed` too. Missing for none: a
   * version from before the Eye leaves out a game with it.
   */
  eyeTiles: seenTilesSchema(String.raw`(${BEFORE_BID}|\d{1,2})`).optional()
});

export const packedReviewSchema = z.strictObject({
  matchId: z.string(),
  seat: z.int().min(0).max(3),
  names: z.array(z.string().nullable()),
  rounds: z.array(packedRoundSchema)
});

export type PackedReview = z.infer<typeof packedReviewSchema>;
type PackedRound = z.infer<typeof packedRoundSchema>;
type Move = ReviewDecision["played"];

export function packReview({ matchId, seat, names, rounds, decisions, playedRounds = [] }: MatchReview): PackedReview {
  const byRound = Array.from({ length: rounds }, (_none, index) => decisions.filter(({ round }) => round === index + 1));
  return { matchId, seat, names: [...names], rounds: byRound.map((round, index) => packRound(round, seat, playedRounds.find((one) => one.round === index + 1))) };
}

function packRound(decisions: readonly ReviewDecision[], seat: number, whole: ReviewRound | undefined): PackedRound {
  const [first, last] = [decisions[0]!, decisions.at(-1)!];
  return {
    lead: first.table[0]?.seat ?? seat,
    bids: first.bids.join(""),
    hand: first.hand.map(digits).join(""),
    plays: (whole?.plays ?? [...last.table, last.played]).map(({ tile, declaredNumber }) => `${digits(tile)}${declaredNumber ?? ""}`).join(" "),
    ...packSeenTiles(decisions, whole?.eyeTiles ?? [])
  };
}

function packSeenTiles(decisions: readonly ReviewDecision[], opened: readonly ReviewEyeTile[]): Pick<PackedRound, "revealed" | "eyeTiles"> {
  const eyeTiles = new Map(opened.map((one) => [seatAndTile(one), `${one.after ?? BEFORE_BID}:${seatAndTile(one)}`]));
  const revealed = new Map<string, string>();
  for (const decision of decisions) {
    for (const tile of decision.revealed.map(seatAndTile)) {
      if (!eyeTiles.has(tile) && !revealed.has(tile)) revealed.set(tile, `${decision.table.length}:${tile}`);
    }
  }
  return {
    ...(revealed.size === 0 ? {} : { revealed: [...revealed.values()].join(" ") }),
    ...(eyeTiles.size === 0 ? {} : { eyeTiles: [...eyeTiles.values()].join(" ") })
  };
}

/** Throws when the rules do not allow what is written. Its caller checks the form of the result. */
export function unpackReview({ matchId, seat, names, rounds }: PackedReview): unknown {
  const unpacked = rounds.map((round, index) => unpackRound(round, seat, index + 1, rounds.length));
  return { matchId, rounds: rounds.length, seat, names, decisions: unpacked.flatMap(({ decisions }) => decisions), playedRounds: unpacked.map(({ whole }) => whole) };
}

function unpackRound(round: PackedRound, seat: number, currentRound: number, totalRounds: number): { readonly decisions: ReviewDecision[]; readonly whole: ReviewRound } {
  const eyeTiles = seenTiles(round.eyeTiles);
  const known = [...seenTiles(round.revealed), ...eyeTiles];
  const played = new Set<string>();
  const decisions: ReviewDecision[] = [];
  const plays: ReviewRound["plays"] = [];
  let game = dealt(round, seat, currentRound, totalRounds);
  round.plays.split(" ").forEach((text, index) => {
    const move: Move = { tile: tileOf(text), ...(text.length === 3 ? { declaredNumber: Number(text[2]) } : {}) };
    if (game.currentPlayerIndex === seat) {
      decisions.push(reviewDecision(game, known.filter(({ after, tile }) => (after ?? 0) <= index && !played.has(digits(tile))), move));
    }
    plays.push({ seat: game.currentPlayerIndex, ...move });
    game = afterMove(game, seat, move);
    played.add(digits(move.tile));
  });
  return { decisions, whole: { round: currentRound, ownBid: true, plays, ...(eyeTiles.length === 0 ? {} : { eyeTiles }) } };
}

const seenTiles = (text: string | undefined): (ReviewEyeTile & RevealedTile)[] =>
  (text?.split(" ") ?? []).map((one) => {
    const [when, what] = one.split(":") as [string, string];
    return { seat: Number(what[0]) as Seat, tile: tileOf(what.slice(1)), after: when === BEFORE_BID ? null : Number(when) };
  });

function dealt({ lead, bids, hand }: PackedRound, seat: number, currentRound: number, totalRounds: number): GameState {
  const tiles = hand.match(/../gu)!.map(tileOf);
  return {
    players: [...bids].map((bid, index) => ({ ...createPlayer({ id: `${index + 1}`, name: "-" }), bid: Number(bid), hand: index === seat ? tiles : [] })),
    currentPlayerIndex: lead,
    dealerIndex: lead,
    currentRound,
    totalRounds,
    phase: "playing",
    currentTrick: [],
    trickLeaderIndex: lead,
    isTrumpLead: false,
    isAceLead: false,
    completedTricks: [],
    trickWinners: [],
    trickValidations: []
  };
}

/** Of another hand only the tile being played is known, and it is given to them as they play it. */
function afterMove(game: GameState, seat: number, { tile, declaredNumber }: Move): GameState {
  const mover = game.currentPlayerIndex;
  const ready = mover === seat ? game : { ...game, players: game.players.map((player, index) => (index === mover ? { ...player, hand: [tile] } : player)) };
  const { state, trickComplete } = playTile(ready, tile, declaredNumber);
  if (state === ready) throw new Error("The rules do not allow a stored move.");
  return trickComplete ? completeTrick(state) : state;
}

const seatAndTile = ({ seat, tile }: ReviewDecision["revealed"][number]): string => `${seat}${digits(tile)}`;
export const digits = ({ side1, side2 }: DominoTile): string => `${side1}${side2}`;
const tileOf = (text: string): DominoTile => ({ side1: Number(text[0]), side2: Number(text[1]) });
