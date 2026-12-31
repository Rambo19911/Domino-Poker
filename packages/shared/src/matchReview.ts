/**
 * A finished game of Domino Poker as one player lived it: every tile they chose to play, and
 * beside it only what they knew as they chose. Single player and multiplayer give the same.
 */
import type { EyedTile, EyeState, GameState, PlayedTile, RevealedTile } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { legalMoves, tilesSeenBy, type MultiplayerEvent, type MultiplayerLegalMove, type ReplayStep } from "@domino-poker/core/multiplayer";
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
  /**
   * The tiles nobody had played yet that lay open to the player: those Lightning had turned up for everybody, the
   * player's own among them, then those their team had opened with Crystal Eye. The round's `eyeTiles` tells which these are.
   */
  revealed: z.array(z.strictObject({ seat: seatSchema, tile: tileSchema })),
  /** Every move the rules allowed. */
  legal: z.array(moveSchema).min(1),
  played: moveSchema
});

const eyeTileSchema = z.strictObject({
  seat: seatSchema,
  tile: tileSchema,
  /** How many tiles had been played in the round as the player first saw it. `null`: they had yet to bid. */
  after: z.int().min(0).max(27).nullable()
});

const roundSchema = z.strictObject({
  round: z.int().positive(),
  /** False: the clock or a bot made the bid. With `clockToo` one of the clock's counts as the player's. */
  ownBid: z.boolean(),
  /** Every tile of the round in the order played, each four a trick. Fewer than 28 where the end was not written down. */
  plays: z.array(moveSchema.extend({ seat: seatSchema })).min(1).max(28),
  /**
   * What the player saw by Crystal Eye, in order: their own openings and their mates', and never that anybody else has it.
   * Missing where there was nothing: a page from before the Eye refuses a round with it.
   */
  eyeTiles: z.array(eyeTileSchema).min(1).optional()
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
  /** The player's own, in order. What the clock or a bot played for them is not here; with `clockToo` what the clock did is. */
  decisions: z.array(decisionSchema),
  /** The rounds that ended while the player was there, and the one they left if they had chosen a tile in it. Missing where nobody wrote down who made the bids. */
  playedRounds: z.array(roundSchema).optional()
});

export type ReviewDecision = z.infer<typeof decisionSchema>;
export type ReviewEyeTile = z.infer<typeof eyeTileSchema>;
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

/** `yyyymmdd` in UTC, as the league names its days. */
const LEAGUE_DAY = /^\d{8}$/u;

/**
 * A finished game of the weekly league in the same list. It has no place, for only its points count. Everybody of a group
 * plays the same tiles, so it can be looked at, `GET /review/league/<day>`, once its day is over for all of them.
 */
export const leagueReviewSummarySchema = z.strictObject({
  day: z.string().regex(LEAGUE_DAY),
  /** ms */
  finishedAt: z.int().nonnegative(),
  rounds: z.int().positive(),
  /** Those of the game, not of the day. */
  points: z.int(),
  /** By the clock of the server. */
  isDayOver: z.boolean()
});

export type LeagueReviewSummary = z.infer<typeof leagueReviewSummarySchema>;

/**
 * `GET /review/recent?league=1`: those of the league too, the latest first. A page that does not ask for them never gets
 * them, for an older one refuses a list with anything it does not know; a server that does not know the question leaves them out.
 */
export const recentReviewsWithLeagueSchema = recentReviewsSchema.extend({ league: z.array(leagueReviewSummarySchema).default([]) });

/** How many of the latest games are listed, and how many a browser keeps. */
export const RECENT_REVIEWS = 5;

/** A use of Crystal Eye as it was kept, with how many events the game had by then. */
export interface KeptOpening extends EyedTile {
  readonly afterEvent: number;
}

/** What Crystal Eye did in a finished game: a secret of each team, also when the game is over. */
export interface KeptEye {
  readonly teams: EyeState["teams"];
  readonly opened: readonly KeptOpening[];
}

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

/** Of these openings, the tiles that the player's team, and nobody else, still saw at this step. */
function seenByTeam({ state, revealed }: ReplayStep, playerId: string, eye: KeptEye | undefined, isSo: (one: KeptOpening) => boolean): readonly RevealedTile[] {
  if (eye === undefined) return [];
  const seat = state.players.findIndex(({ id }) => id === playerId) as Seat;
  const kept = { seed: "", teams: eye.teams, opened: eye.opened.filter(isSo) };
  return tilesSeenBy({ coreState: state, lightning: { seed: "", charges: [], revealed }, eye: kept }, seat);
}

/** The game for as long as the player was in it: after that a bot has their seat. */
function untilLeft(steps: readonly ReplayStep[], playerId: string): readonly ReplayStep[] {
  const left = steps.findIndex(({ event }) => event?.type === "PLAYER_LEFT" && event.playerId === playerId);
  return left === -1 ? steps : steps.slice(0, left);
}

export interface ReviewOptions {
  /**
   * What the clock chose when the player's time ran out is taken for their own choice, as a ranking does, or waiting would
   * pay. Never what the autopilot chose, which has the seat once the clock has run out too often, nor a bot. A page's own
   * review is made without it: there such a choice is not the player's, and not among their faults.
   */
  readonly clockToo?: boolean;
}

/** Events that give the player's seat to the autopilot, or back. Their own bid or tile takes it back too. */
const TO_AUTOPILOT: Partial<Record<MultiplayerEvent["type"], boolean>> = { AUTO_PLAY_ENABLED: true, AUTO_PLAY_DISABLED: false, PLAYER_RESUMED: false };

type EventOfPlayer = Extract<MultiplayerEvent, { readonly playerId: string }>;
type ChoiceEvent = Extract<MultiplayerEvent, { readonly type: "BID_ACCEPTED" | "MOVE_ACCEPTED" }>;
const isChoice = (event: MultiplayerEvent): event is ChoiceEvent => event.type === "BID_ACCEPTED" || event.type === "MOVE_ACCEPTED";

/** What happened to the player's seat, each with its step. */
const eventsOf = (there: readonly ReplayStep[], playerId: string): { readonly event: EventOfPlayer; readonly index: number }[] =>
  there.flatMap(({ event }, index) => (event !== undefined && "playerId" in event && event.playerId === playerId ? [{ event, index }] : []));

/** Who made each bid and chose each tile of the player's seat, by step. */
function choosersIn(there: readonly ReplayStep[], playerId: string): ReadonlyMap<number, "player" | "clock" | "autopilot"> {
  const choosers = new Map<number, "player" | "clock" | "autopilot">();
  let isOnAutopilot = false;
  let missed: { readonly turnId: string; readonly by: "clock" | "autopilot" } | undefined;
  for (const { event, index } of eventsOf(there, playerId)) {
    isOnAutopilot = TO_AUTOPILOT[event.type] ?? isOnAutopilot;
    // The turn that hands the seat over ran out while it was still the player's: the autopilot is told of after it.
    if (event.type === "TURN_TIMEOUT") missed = { turnId: event.turnId, by: isOnAutopilot ? "autopilot" : "clock" };
    if (isChoice(event)) {
      const by = event.turnId === missed?.turnId ? missed.by : "player";
      if (by === "player") isOnAutopilot = false;
      choosers.set(index, by);
    }
  }
  return choosers;
}

/** Which steps are a bid or a tile that counts as the player's choice. */
function choicesIn(there: readonly ReplayStep[], playerId: string, { clockToo = false }: ReviewOptions): ReadonlySet<number> {
  const counting = clockToo ? ["player", "clock"] : ["player"];
  return new Set([...choosersIn(there, playerId)].flatMap(([index, by]) => (counting.includes(by) ? [index] : [])));
}

/** The tiles the player chose themselves in a replayed game: not what the clock played for them, unless it is asked for, nor the bot after they left. */
export function reviewDecisions(steps: readonly ReplayStep[], playerId: string, eye?: KeptEye, options: ReviewOptions = {}): ReviewDecision[] {
  const decisions: ReviewDecision[] = [];
  const there = untilLeft(steps, playerId);
  const choices = choicesIn(there, playerId, options);
  for (const [index, { event }] of there.entries()) {
    if (event?.type === "MOVE_ACCEPTED" && choices.has(index)) {
      const before = steps[index - 1]!;
      const seen = seenByTeam(before, playerId, eye, ({ afterEvent }) => afterEvent < index);
      decisions.push(reviewDecision(before.state, [...before.revealed, ...seen], event));
    }
  }
  return decisions;
}

/** A round that is over, or `undefined` while it goes on. */
export function reviewRound({ completedTricks, currentRound }: GameState, ownBid: boolean, eyeTiles: readonly ReviewEyeTile[] = []): ReviewRound | undefined {
  if (completedTricks.length < 7) return undefined;
  const plays = completedTricks.flat().map((play) => ({ seat: play.playerIndex, ...moveOf(play) }));
  return roundOf(currentRound, ownBid, plays, eyeTiles);
}

const roundOf = (round: number, ownBid: boolean, plays: ReviewRound["plays"], eyeTiles: readonly ReviewEyeTile[]): ReviewRound => ({ round, ownBid, plays, ...(eyeTiles.length === 0 ? {} : { eyeTiles: [...eyeTiles] }) });

/** A tile that is opened for the player in `game` with Crystal Eye, as the round keeps it. */
export function reviewEyeTile({ players, completedTricks, currentTrick }: GameState, playerId: string, { seat, tile }: RevealedTile): ReviewEyeTile {
  const hasBid = players.find(({ id }) => id === playerId)!.bid >= 0;
  return { seat, tile, after: hasBid ? 4 * completedTricks.length + currentTrick.length : null };
}

/** The rounds of a replayed game that ended before the player left it, and of the one they left as much as they played: up to the last tile they chose. */
export function reviewRounds(steps: readonly ReplayStep[], playerId: string, eye?: KeptEye, options: ReviewOptions = {}): ReviewRound[] {
  const rounds: ReviewRound[] = [];
  const there = untilLeft(steps, playerId);
  const choices = choicesIn(there, playerId, options);
  const seen = there.flatMap((step, index) => firstSeen(step, playerId, eye, index));
  const eyeTilesOf = (round: number): ReviewEyeTile[] => seen.filter((one) => one.round === round).map(({ eyeTile }) => eyeTile);
  let ownBid = false;
  for (const [index, { event, state }] of there.entries()) {
    if (event?.type === "BID_ACCEPTED" && event.playerId === playerId) ownBid = choices.has(index);
    const over = reviewRound(state, ownBid, eyeTilesOf(state.currentRound));
    if (over !== undefined && over.round > rounds.length) rounds.push(over);
  }
  const last = reviewDecisions(there, playerId, undefined, options).at(-1);
  if (last !== undefined && last.round > rounds.length) {
    const seat = there[0]!.state.players.findIndex(({ id }) => id === playerId);
    rounds.push(roundOf(last.round, ownBid, [...last.table, { seat, ...last.played }], eyeTilesOf(last.round)));
  }
  return rounds;
}

/** What Crystal Eye opened for the player right after a step, with its round. */
function firstSeen(step: ReplayStep, playerId: string, eye: KeptEye | undefined, index: number): { readonly round: number; readonly eyeTile: ReviewEyeTile }[] {
  const opened = seenByTeam(step, playerId, eye, ({ afterEvent }) => afterEvent === index);
  return opened.map((one) => ({ round: step.state.currentRound, eyeTile: reviewEyeTile(step.state, playerId, one) }));
}

const moveOf = ({ tile, declaredNumber }: MultiplayerLegalMove | PlayedTile) => ({ tile, ...(declaredNumber === undefined ? {} : { declaredNumber }) });

function bySeat(game: GameState, read: (player: GameState["players"][number]) => number): ReviewDecision["bids"] {
  const [first, second, third, fourth] = game.players;
  return [read(first!), read(second!), read(third!), read(fourth!)];
}
