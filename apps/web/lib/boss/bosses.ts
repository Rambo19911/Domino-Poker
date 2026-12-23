import type { SeatTuple } from "@domino-poker/engine";
import type { PublicLoadout } from "@domino-poker/shared";

import type { BotBehaviorChoice } from "../bot/difficulty";
import { defaultLocale, isLocale } from "../i18n";
import type { ShopMessages } from "../locales/shop/types";
import type { BotLooks } from "../seatLooks";
import { bossFacePath } from "../store/shopArt";
import { shopTexts } from "../store/texts";

/** What makes a game one against the bosses: what it is played for. */
export interface BossMatch {
  readonly kind: "weekly" | "silver" | "obsidian";
}

export interface Boss {
  readonly id: "boss.architect" | "boss.warden" | "boss.raider";
  readonly name: keyof ShopMessages;
  readonly about: keyof ShopMessages;
  readonly behavior: BotBehaviorChoice;
  readonly look: PublicLoadout;
}

/** A relic engraved on each of the 28 tiles. */
const FULL_VAULT = "3".repeat(28);

/** The three bosses, in the order they sit: seats 1, 2 and 3. The arena, the table and the results all read who they are from here. */
export const BOSSES: readonly [Boss, Boss, Boss] = [
  {
    id: "boss.architect",
    name: "bossArchitect",
    about: "bossArchitectAbout",
    behavior: { objective: "inclusion" },
    look: { frame: "frame.astrolabe", back: "back.golden-filigree", material: "mat.marble", plate: "plate.gold", slam: "slam.gold-sparks", victory: "victory.coin-rain", vault: FULL_VAULT }
  },
  {
    id: "boss.warden",
    name: "bossWarden",
    about: "bossWardenAbout",
    behavior: { objective: "denyHuman" },
    look: { frame: "frame.clockwork", back: "back.obsidian-circuit", material: "mat.obsidian", plate: "plate.steel", slam: "slam.frost", victory: "victory.fireworks", vault: FULL_VAULT }
  },
  {
    id: "boss.raider",
    name: "bossRaider",
    about: "bossRaiderAbout",
    behavior: { objective: "aggressiveVsHuman" },
    look: { frame: "frame.molten-obsidian", back: "back.crimson-deco", material: "mat.gold", plate: "plate.amethyst", slam: "slam.phoenix", victory: "victory.fireworks", vault: FULL_VAULT }
  }
];

const ofEach = <T>(what: (boss: Boss) => T): readonly [T, T, T] => [what(BOSSES[0]), what(BOSSES[1]), what(BOSSES[2])];

/** By the seat: the player's own, seat 0, is there only to be counted. */
export const BOSS_BEHAVIORS: SeatTuple<BotBehaviorChoice> = [{ objective: "inclusion" }, ...ofEach(({ behavior }) => behavior)];
const ALL_ATTACK: SeatTuple<BotBehaviorChoice> = [{ objective: "inclusion" }, ...ofEach(() => ({ objective: "aggressiveVsHuman" }) as const)];

/** How they play: each in its own way, but on an obsidian ticket all three attack. */
export function bossBehaviors({ kind }: BossMatch): SeatTuple<BotBehaviorChoice> {
  return kind === "obsidian" ? ALL_ATTACK : BOSS_BEHAVIORS;
}

export const BOSS_LOOKS: BotLooks = ofEach(({ look }) => look);
export const BOSS_FACES = ofEach(({ id }) => bossFacePath(id));

/** How hard a boss's tile must come down to slam: the top trump of a trick, or the tile that decides a bid. Three bosses slamming every ace and trump would tire the player and drown the player's own slams. */
export const BOSS_SLAMS_FROM = 1;

/** What they are called in a language, as the arena calls them. `localeCode` is the one the app's labels carry. */
export function bossNames(localeCode: string): readonly [string, string, string] {
  const text = shopTexts(isLocale(localeCode) ? localeCode : defaultLocale);
  return ofEach(({ name }) => text(name));
}
