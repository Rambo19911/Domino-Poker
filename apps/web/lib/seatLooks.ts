import { botLoadout, type BotLookTier, type PublicLoadout } from "@domino-poker/shared";
import type { BotLevel } from "@domino-poker/core/classic";

import type { BotDifficulty } from "./bot/difficulty";

type Look = PublicLoadout | undefined;

/** What each seat of a table wears, from seat 0 on; `undefined`: the standard look. */
export type SeatLooks = readonly [Look, Look, Look, Look];

/** What the bots of a game against them wear: they sit at seats 1 to 3. */
export type BotLooks = readonly [Look, Look, Look];

/** The picture in each seat's avatar, from seat 0 on; null: an empty circle. */
export type SeatFaces = readonly [string | null, ...BotFaces];
export type BotFaces = readonly [string | null, string | null, string | null];

/** An ordinary bot has no face. */
export const NO_FACES: BotFaces = [null, null, null];

/** In the first game's tutorial nothing draws the eye from its hints. */
export const PLAIN_BOTS: BotLooks = [undefined, undefined, undefined];

const POKER_TIERS: Readonly<Record<BotDifficulty, BotLookTier>> = { medium: "low", hard: "middle", epic: "high" };
const CLASSIC_TIERS: Readonly<Record<BotLevel, BotLookTier>> = { easy: "low", normal: "low", hard: "middle" };

export const pokerBotLooks = (seed: string, difficulty: BotDifficulty): BotLooks => botLooks(seed, POKER_TIERS[difficulty]);
export const classicBotLooks = (seed: string, level: BotLevel): BotLooks => botLooks(seed, CLASSIC_TIERS[level]);

function botLooks(seed: string, tier: BotLookTier): BotLooks {
  return [botLoadout(seed, 1, tier), botLoadout(seed, 2, tier), botLoadout(seed, 3, tier)];
}
