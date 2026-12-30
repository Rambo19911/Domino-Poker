import type { DominoTile } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";

import { stillOf } from "../store/shopArt";
import { BONUS_SOUNDS, type BonusSound } from "./effectFiles";
import { PICTURE_FADE_MS, soundEffects } from "./soundEffects";

/**
 * When the bonuses of a team's crystal are heard at a table. One that the game does not draw yet is silent as well. The
 * slam and the victory sound with their pictures (`SlamFx`, `VictoryFx`), and so are not here.
 */

type Bonus = keyof typeof BONUS_SOUNDS;

const isWorn = (item: string | undefined, bonus: Bonus): boolean => item === bonus && stillOf(bonus) === undefined;

/** The sounds that a table needs at hand. `worn`: the items its players wear. */
export function bonusSounds(worn: readonly string[]): readonly BonusSound[] {
  return Object.entries(BONUS_SOUNDS).flatMap(([bonus, sounds]) => (worn.includes(bonus) && stillOf(bonus) === undefined ? sounds : []));
}

/**
 * What is heard over a deal: frost over the backs, once however many wear it, and the hologram as it is switched on.
 * `emblem`: the item in the middle of the table. `opens`: the table opens with this deal.
 */
export function dealSounds(looks: readonly (PublicLoadout | undefined)[], emblem: string | undefined, opens: boolean): readonly BonusSound[] {
  const hasFrost = looks.some((look) => isWorn(look?.back, "reward.back.frozen-crest"));
  return [...(hasFrost ? (["frozenCrest"] as const) : []), ...(opens && isWorn(emblem, "reward.emblem.crest-hologram") ? (["crestHologram"] as const) : [])];
}

/** How fast the one glass is played for a tile, and so how high it rings. The tones are of the scale of all the bonuses. */
const TONES = [0.6674, 0.7492, 0.8909, 1, 1.4983, 1.7818, 2] as const;

/** The tone of a tile's glass; undefined for a tile that is not of Living Crystal. Two tiles of one suit never have the same. */
export function toneOf({ side1, side2 }: DominoTile, material: string | undefined): number | undefined {
  return isWorn(material, "reward.mat.living-crystal") ? TONES[(side1 + side2) % TONES.length] : undefined;
}

/** The gate of a player opens: the viewer's own is heard in full, and each of the others at half. It is gone once `signal` ends. */
export function playGate(isOwn: boolean, signal: AbortSignal): void {
  soundEffects.play("grandEntrance", { loud: isOwn ? 1 : 0.5, signal, fade: PICTURE_FADE_MS });
}
