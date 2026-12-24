import { chooseMove, type BotLevel, type ClassicBotView, type fives } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";

/**
 * What a bot is asked: only what its seat sees (never the other hands; what the
 * view holds says which game it plays), its level, and the seed of its dice for this
 * turn. Plain data, so it crosses to the bot's Worker as it is.
 */
export interface BotAsk {
  readonly view: ClassicBotView | fives.FivesBotView;
  readonly level: BotLevel;
  readonly seed: string;
}

/** The bot's move: the same seed always gives the same move, in the Worker or not. */
export function botMove(ask: BotAsk): fives.FivesPlay {
  return chooseMove(ask.view, ask.level, createSeededRng(ask.seed));
}
