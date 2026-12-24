import {
  chargeHands,
  chargedTile,
  createLightning,
  createNewGame,
  strike,
  type DominoTile,
  type GameState,
  type LightningState,
  type NewGameOptions,
  type PlayedTile
} from "@domino-poker/core";
import { reviewDecision, reviewRound, type ReviewDecision, type ReviewRound } from "@domino-poker/shared";

import type { LightningFrame } from "../slam/strike";

/** The player's seat; the bots sit at 1 to 3. */
export const HUMAN_SEAT = 0;

/** A game against the computer, with Lightning beside it for a player who owns it. */
export interface SpTable {
  readonly game: GameState;
  /** Missing: the player had no Lightning as the game began, and gets none in the middle of it. */
  readonly lightning: LightningState | undefined;
  /** The latest thing that happened is a tile that turned one of a bot up. Not so for a charge that turned nothing up. */
  readonly hasJustStruck: boolean;
  /** Every tile the player has played in the whole game, with what they knew then: what its review is made of. */
  readonly decisions: readonly ReviewDecision[];
  /** The rounds that are over, whole. The player makes every bid of theirs here. */
  readonly playedRounds: readonly ReviewRound[];
}

/** `botNames`: of the bots at seats 1 to 3, where they have names of their own. */
export function startSpTable(options: NewGameOptions, ownsLightning: boolean, botNames?: readonly [string, string, string]): SpTable {
  const game = named(createNewGame(options), botNames);
  if (!ownsLightning) return { game, lightning: undefined, hasJustStruck: false, decisions: [], playedRounds: [] };
  // From the chance that dealt the tiles, after it: the deal is the same with Lightning and without.
  const chance = options.rng ?? Math.random;
  const lightning = createLightning({ seed: `${chance()}:${chance()}:lightning`, seats: [HUMAN_SEAT] }, game.totalRounds);
  return { game, lightning: lightning && chargeHands(lightning, game.currentRound, handsOf(game)), hasJustStruck: false, decisions: [], playedRounds: [] };
}

const named = (game: GameState, botNames: readonly string[] | undefined): GameState =>
  botNames === undefined ? game : { ...game, players: game.players.map((player, seat) => ({ ...player, name: botNames[seat - 1] ?? player.name })) };

/** The game has gone on to `game`: a tile played may strike, and a new hand may be charged. */
export function stepSpTable(table: SpTable, game: GameState): SpTable {
  if (game === table.game) return table;
  const play = newPlay(table.game, game);
  const { lightning, hit } = table.lightning === undefined ? NO_STRIKE : stepLightning(table.lightning, table.game, game, play);
  const decisions = play?.playerIndex === HUMAN_SEAT ? [...table.decisions, reviewDecision(table.game, table.lightning?.revealed ?? [], play)] : table.decisions;
  const over = table.game.completedTricks.length < 7 ? reviewRound(game, true) : undefined;
  return { game, lightning, hasJustStruck: hit !== undefined, decisions, playedRounds: over === undefined ? table.playedRounds : [...table.playedRounds, over] };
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

export function spLightning({ game, lightning }: Pick<SpTable, "game" | "lightning">): LightningFrame {
  const newest = (game.currentTrick.length > 0 ? game.currentTrick : game.completedTricks.at(-1))?.at(-1);
  return {
    revealed: lightning?.revealed ?? [],
    charged: lightning && chargedTile(lightning, HUMAN_SEAT),
    newest: newest === undefined ? null : { seat: newest.playerIndex, tile: newest.tile }
  };
}

const handsOf = (game: GameState): readonly (readonly DominoTile[])[] => game.players.map(({ hand }) => hand);
