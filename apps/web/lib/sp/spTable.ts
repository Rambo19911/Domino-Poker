import {
  chargeHands,
  chargedTile,
  createLightning,
  createNewGame,
  strike,
  type DominoTile,
  type GameState,
  type LightningState,
  type NewGameOptions
} from "@domino-poker/core";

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
}

/** `botNames`: of the bots at seats 1 to 3, where they have names of their own. */
export function startSpTable(options: NewGameOptions, ownsLightning: boolean, botNames?: readonly [string, string, string]): SpTable {
  const game = named(createNewGame(options), botNames);
  if (!ownsLightning) return { game, lightning: undefined, hasJustStruck: false };
  // From the chance that dealt the tiles, after it: the deal is the same with Lightning and without.
  const chance = options.rng ?? Math.random;
  const lightning = createLightning({ seed: `${chance()}:${chance()}:lightning`, seats: [HUMAN_SEAT] }, game.totalRounds);
  return { game, lightning: lightning && chargeHands(lightning, game.currentRound, handsOf(game)), hasJustStruck: false };
}

const named = (game: GameState, botNames: readonly string[] | undefined): GameState =>
  botNames === undefined ? game : { ...game, players: game.players.map((player, seat) => ({ ...player, name: botNames[seat - 1] ?? player.name })) };

/** The game has gone on to `game`: a tile played may strike, and a new hand may be charged. */
export function stepSpTable(table: SpTable, game: GameState): SpTable {
  if (game === table.game) return table;
  const { lightning, hit } = table.lightning === undefined ? NO_STRIKE : stepLightning(table.lightning, table.game, game);
  return { game, lightning, hasJustStruck: hit !== undefined };
}

const NO_STRIKE = { lightning: undefined, hit: undefined };

function stepLightning(lightning: LightningState, before: GameState, after: GameState): ReturnType<typeof strike> {
  if (after.currentRound !== before.currentRound) return { lightning: chargeHands(lightning, after.currentRound, handsOf(after)) };
  const play = after.currentTrick.at(-1);
  if (play === undefined || after.currentTrick.length !== before.currentTrick.length + 1) return { lightning };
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
