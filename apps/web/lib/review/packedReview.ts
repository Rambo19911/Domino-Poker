import { completeTrick, createPlayer, playTile, type DominoTile, type GameState } from "@domino-poker/core";
import { reviewDecision, type MatchReview, type ReviewDecision, type ReviewRound } from "@domino-poker/shared";
import { z } from "zod";

/**
 * A review of a game against the computer, small enough for the browser's storage. A round is what
 * the player held and what was played, in order: all else follows from the rules, so it is told
 * again by the function that told it first. In such a game the player chooses every tile they play.
 */
const roundSchema = z.strictObject({
  /** Who led the first trick; the rules tell who led the others. */
  lead: z.int().min(0).max(3),
  /** One digit a seat. */
  bids: z.string().regex(/^[0-7]{4}$/u),
  /** The player's seven tiles, two digits each. */
  hand: z.string().regex(/^([0-6]{2}){7}$/u),
  /** Every tile, with the number it was called by as a third digit. Games kept by an older version end with the player's last one. */
  plays: z.string().regex(/^[0-6]{2,3}( [0-6]{2,3}){0,27}$/u),
  /** The tiles Lightning turned up: how many plays there had been when the player first saw it, the seat and the tile. Missing for none. */
  revealed: z.string().regex(/^\d{1,2}:[0-3][0-6]{2}( \d{1,2}:[0-3][0-6]{2})*$/u).optional()
});

export const packedReviewSchema = z.strictObject({
  matchId: z.string(),
  seat: z.int().min(0).max(3),
  names: z.array(z.string().nullable()),
  rounds: z.array(roundSchema)
});

export type PackedReview = z.infer<typeof packedReviewSchema>;
type PackedRound = z.infer<typeof roundSchema>;
type Move = ReviewDecision["played"];

export function packReview({ matchId, seat, names, rounds, decisions, playedRounds = [] }: MatchReview): PackedReview {
  const byRound = Array.from({ length: rounds }, (_none, index) => decisions.filter(({ round }) => round === index + 1));
  return { matchId, seat, names: [...names], rounds: byRound.map((round, index) => packRound(round, seat, playedRounds.find((one) => one.round === index + 1))) };
}

function packRound(decisions: readonly ReviewDecision[], seat: number, whole: ReviewRound | undefined): PackedRound {
  const [first, last] = [decisions[0]!, decisions.at(-1)!];
  const seen = new Map<string, string>();
  for (const { table, revealed } of decisions) {
    for (const one of revealed) {
      const tile = `${one.seat}${digits(one.tile)}`;
      if (!seen.has(tile)) seen.set(tile, `${table.length}:${tile}`);
    }
  }
  return {
    lead: first.table[0]?.seat ?? seat,
    bids: first.bids.join(""),
    hand: first.hand.map(digits).join(""),
    plays: (whole?.plays ?? [...last.table, last.played]).map(({ tile, declaredNumber }) => `${digits(tile)}${declaredNumber ?? ""}`).join(" "),
    ...(seen.size === 0 ? {} : { revealed: [...seen.values()].join(" ") })
  };
}

/** Throws when the rules do not allow what is written. Its caller checks the form of the result. */
export function unpackReview({ matchId, seat, names, rounds }: PackedReview): unknown {
  const unpacked = rounds.map((round, index) => unpackRound(round, seat, index + 1, rounds.length));
  return { matchId, rounds: rounds.length, seat, names, decisions: unpacked.flatMap(({ decisions }) => decisions), playedRounds: unpacked.map(({ whole }) => whole) };
}

function unpackRound(round: PackedRound, seat: number, currentRound: number, totalRounds: number): { readonly decisions: ReviewDecision[]; readonly whole: ReviewRound } {
  const reveals = (round.revealed?.split(" ") ?? []).map((text) => {
    const [after, what] = text.split(":") as [string, string];
    return { after: Number(after), seat: Number(what[0]) as 0 | 1 | 2 | 3, tile: tileOf(what.slice(1)) };
  });
  const played = new Set<string>();
  const decisions: ReviewDecision[] = [];
  const plays: ReviewRound["plays"] = [];
  let game = dealt(round, seat, currentRound, totalRounds);
  round.plays.split(" ").forEach((text, index) => {
    const move: Move = { tile: tileOf(text), ...(text.length === 3 ? { declaredNumber: Number(text[2]) } : {}) };
    if (game.currentPlayerIndex === seat) {
      decisions.push(reviewDecision(game, reveals.filter(({ after, tile }) => after <= index && !played.has(digits(tile))), move));
    }
    plays.push({ seat: game.currentPlayerIndex, ...move });
    game = afterMove(game, seat, move);
    played.add(digits(move.tile));
  });
  return { decisions, whole: { round: currentRound, ownBid: true, plays } };
}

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

const digits = ({ side1, side2 }: DominoTile): string => `${side1}${side2}`;
const tileOf = (text: string): DominoTile => ({ side1: Number(text[0]), side2: Number(text[1]) });
