import { chooseMove, type BotLevel, type ClassicBotView, type Play } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";

/**
 * What a bot is asked: only what its seat sees (`ClassicBotView`, never the other
 * hands), its level, and the seed of its dice for this turn. Plain data, so it
 * crosses to the bot's Worker as it is.
 */
export interface BotAsk {
  readonly view: ClassicBotView;
  readonly level: BotLevel;
  readonly seed: string;
}

/** The bot's move: the same seed always gives the same move, in the Worker or not. */
export function botMove(ask: BotAsk): Play {
  return chooseMove(ask.view, ask.level, createSeededRng(ask.seed));
}
