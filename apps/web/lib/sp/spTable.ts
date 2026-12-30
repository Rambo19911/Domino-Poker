import {
  chargeHands,
  chargedTile,
  createLightning,
  createNewGame,
  openTile,
  strike,
  type DominoTile,
  type EyeGame,
  type EyeState,
  type GameState,
  type LightningState,
  type NewGameOptions,
  type PlayedTile,
  type RevealedTile
} from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { createEye, eyedCounts, ownEyeOf, tilesSeenBy, type PlayerSnapshot } from "@domino-poker/core/multiplayer";
import { reviewDecision, reviewEyeTile, reviewRound, type ReviewDecision, type ReviewEyeTile, type ReviewRound } from "@domino-poker/shared";

import type { LightningFrame } from "../slam/strike";

/** The player's seat; the bots sit at 1 to 3. */
export const HUMAN_SEAT = 0;

/** What of the player's own is played with, as it was known when the game began. The bots have none of it. */
export interface SpPowers {
  readonly lightning: boolean;
  /** Crystal Eye. */
  readonly eye: boolean;
}

/** A game against the computer, with Lightning and Crystal Eye beside it for a player who has them. */
export interface SpTable {
  readonly game: GameState;
  /** Missing: the player had no Lightning as the game began, and gets none in the middle of it. */
  readonly lightning: LightningState | undefined;
  /** Missing in the same way. It holds which tile lies under which back: draw from `spEye`, never from this. */
  readonly eye: EyeState | undefined;
  /** The latest thing that happened is a tile that turned one of a bot up. Not so for a charge that turned nothing up. */
  readonly hasJustStruck: boolean;
  /** Every tile the player has played in the whole game, with what they knew then: what its review is made of. */
  readonly decisions: readonly ReviewDecision[];
  /** What the player opened with Crystal Eye in this round, and when: told with the round once it is over. */
  readonly seenByEye: readonly ReviewEyeTile[];
  /** The rounds that are over, whole. The player makes every bid of theirs here. */
  readonly playedRounds: readonly ReviewRound[];
}

export function startSpTable(options: NewGameOptions, powers: SpPowers): SpTable {
  const game = createNewGame(options);
  // From the chance that dealt the tiles, after it, and Lightning's first: the deal is the same with either and without, and so is the charge.
  const chance = options.rng ?? Math.random;
  const seedFor = (power: string): string => `${chance()}:${chance()}:${power}`;
  const lightning = powers.lightning ? createLightning({ seed: seedFor("lightning"), seats: [HUMAN_SEAT] }, game.totalRounds) : undefined;
  const eye = powers.eye ? createEye({ seed: seedFor("eye"), teams: [0, null, null, null] }) : undefined;
  return { game, lightning: lightning && chargeHands(lightning, game.currentRound, handsOf(game)), eye, hasJustStruck: false, decisions: [], seenByEye: [], playedRounds: [] };
}

/** What the seats are called: the player's first, then those of the bots that have names of their own. */
export type SeatNames = readonly [player: string, ...bots: string[]];

/** The game with these names at its seats. A name is of who sits there, not of the deal: it may come in the middle of a game, which goes on. */
export function named(game: GameState, names: SeatNames): GameState {
  // An ordinary bot stays the same object: one that is thinking as the player's name comes is not asked again.
  const players = game.players.map((player, seat) => {
    const name = names[seat] ?? player.name;
    return name === player.name ? player : { ...player, name };
  });
  return { ...game, players };
}

/** The game has gone on to `game`: a tile played may strike, and a new hand may be charged. */
export function stepSpTable(table: SpTable, game: GameState): SpTable {
  if (game === table.game) return table;
  const play = newPlay(table.game, game);
  const { lightning, hit } = table.lightning === undefined ? NO_STRIKE : stepLightning(table.lightning, table.game, game, play);
  const decisions = play?.playerIndex === HUMAN_SEAT ? [...table.decisions, reviewDecision(table.game, tilesInView(table), play)] : table.decisions;
  return { game, lightning, eye: table.eye, hasJustStruck: hit !== undefined, decisions, ...stepRound(table, game) };
}

/** What is kept of the running round, and of those before it. */
function stepRound(table: SpTable, game: GameState): Pick<SpTable, "seenByEye" | "playedRounds"> {
  if (game.currentRound !== table.game.currentRound) return { seenByEye: [], playedRounds: table.playedRounds };
  const over = table.game.completedTricks.length < 7 ? reviewRound(game, true, table.seenByEye) : undefined;
  return { seenByEye: table.seenByEye, playedRounds: over === undefined ? table.playedRounds : [...table.playedRounds, over] };
}

/** The tile that led from one to the other, if one did. */
function newPlay(before: GameState, after: GameState): PlayedTile | undefined {
  return after.currentTrick.length === before.currentTrick.length + 1 ? after.currentTrick.at(-1) : undefined;
}

const NO_STRIKE = { lightning: undefined, hit: undefined };

function stepLightning(lightning: LightningState, before: GameState, after: GameState, play: PlayedTile | undefined): ReturnType<typeof strike> {
  if (after.currentRound !== before.currentRound) return { lightning: chargeHands(lightning, after.currentRound, handsOf(after)) };
  if (play === undefined) return { lightning };
  return strike(lightning, { round: after.currentRound, seat: play.playerIndex, tile: play.tile }, handsOf(after));
}

/** The tiles in the middle of the table. The last trick of a match stays there: no other comes that needs its place, and the winner is shown over it. */
export function trickOnTable({ currentTrick, completedTricks, currentRound, totalRounds }: GameState): readonly PlayedTile[] {
  const isMatchPlayed = completedTricks.length === 7 && currentRound >= totalRounds;
  return (isMatchPlayed && completedTricks.at(-1)) || currentTrick;
}

export function spLightning({ game, lightning }: Pick<SpTable, "game" | "lightning">): LightningFrame {
  const newest = (game.currentTrick.length > 0 ? game.currentTrick : game.completedTricks.at(-1))?.at(-1);
  return {
    revealed: lightning?.revealed ?? [],
    charged: lightning && chargedTile(lightning, HUMAN_SEAT),
    newest: newest === undefined ? null : { seat: newest.playerIndex, tile: newest.tile }
  };
}

/** A press on a back, as a room and the cup are sent it: `back` counts from 0 the tiles of `seat` that lie face down, without those in `revealed` and `eyeTiles`. */
export interface EyePress {
  readonly seat: Seat;
  readonly back: number;
}

/** The player opens a tile with Crystal Eye. The very same table where the rule refuses it. Nobody else in the game learns of it. */
export function openEye(table: SpTable, { seat, back }: EyePress): SpTable {
  const answer = openTile(eyeGameOf(table), HUMAN_SEAT, seat, back);
  if (!answer.ok) return table;
  const seen = reviewEyeTile(table.game, table.game.players[HUMAN_SEAT]!.id, { seat, tile: answer.opened.tile });
  return { ...table, eye: answer.eye, seenByEye: [...table.seenByEye, seen] };
}

/** What the table shows of Crystal Eye, by the names it has in a player's view of a room and of the cup. No bot has the Eye, so there is never an `ownEyed`. */
export type SpEye = Pick<PlayerSnapshot, "eyed" | "eyeTiles" | "ownEyed" | "ownEye">;

/** Nothing at all for who plays without. */
export function spEye(table: SpTable): SpEye {
  const state = eyeGameOf(table);
  const eyeTiles = tilesSeenBy(state, HUMAN_SEAT);
  // No clock stops here between two moves: the rule itself refuses while a full trick is being shown.
  const ownEye = ownEyeOf(state, HUMAN_SEAT, true);
  return { ...(eyeTiles.length > 0 ? { eyed: eyedCounts(state), eyeTiles } : {}), ...(ownEye === undefined ? {} : { ownEye }) };
}

/** The bots' tiles the player knows by now: those Lightning turned up, and those they opened. For the player's own helpers, never for a bot. */
export const tilesInView = (table: SpTable): readonly RevealedTile[] => [
  ...(table.lightning?.revealed ?? []),
  ...tilesSeenBy(eyeGameOf(table), HUMAN_SEAT)
];

const eyeGameOf = ({ game, lightning, eye }: SpTable): EyeGame => ({ coreState: game, lightning, eye });

const handsOf = (game: GameState): readonly (readonly DominoTile[])[] => game.players.map(({ hand }) => hand);
