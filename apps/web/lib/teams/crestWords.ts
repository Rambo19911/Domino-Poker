import { CREST_PARTS, type CrestDesign } from "@domino-poker/shared";

import type { TeamsMessages } from "../locales/teams/types";

/** What each part of a crest and each of its choices is called, by the key of its words. */

export type CrestPart = keyof CrestDesign;
type Key = { readonly [Name in keyof TeamsMessages]: TeamsMessages[Name] extends string ? Name : never }[keyof TeamsMessages];

/** In the order they are chosen in: the two colours stand under the pattern they are of. */
export const PARTS = ["shield", "pattern", "figure", "ground", "accent", "frame"] as const satisfies readonly CrestPart[];

export const PART_WORDS: Readonly<Record<CrestPart, Key>> = {
  shield: "partShield",
  pattern: "partPattern",
  figure: "partFigure",
  ground: "partField",
  accent: "partPatternColour",
  frame: "partFrame"
};

const COLOURS = {
  emerald: "colourEmerald",
  turquoise: "colourTurquoise",
  sapphire: "colourSapphire",
  midnight: "colourMidnight",
  amethyst: "colourAmethyst",
  rose: "colourRose",
  ruby: "colourRuby",
  copper: "colourCopper",
  gold: "colourGold",
  ivory: "colourIvory",
  silver: "colourSilver",
  black: "colourBlack"
} as const satisfies Readonly<Record<CrestDesign["ground"], Key>>;

const CHOICES: { readonly [Part in CrestPart]: Readonly<Record<CrestDesign[Part], Key>> } = {
  shield: {
    heater: "shieldHeater",
    round: "shieldRound",
    kite: "shieldKite",
    spanish: "shieldSpanish",
    french: "shieldFrench",
    hexagon: "shieldHexagon",
    lozenge: "shieldLozenge",
    banner: "shieldBanner"
  },
  pattern: {
    plain: "patternPlain",
    "per-pale": "patternPale",
    "per-fess": "patternFess",
    quarterly: "patternQuarterly",
    chevron: "patternChevron",
    bend: "patternBend",
    cross: "patternCross",
    saltire: "patternSaltire",
    stripes: "patternStripes",
    checks: "patternChecks",
    rays: "patternRays",
    border: "patternBorder"
  },
  figure: {
    owl: "figureOwl",
    horse: "figureHorse",
    crown: "figureCrown",
    tile: "figureDomino",
    anchor: "figureAnchor",
    lion: "figureLion",
    wolf: "figureWolf",
    bear: "figureBear",
    eagle: "figureEagle",
    stag: "figureStag",
    fox: "figureFox",
    raven: "figureRaven",
    dragon: "figureDragon",
    phoenix: "figurePhoenix",
    bull: "figureBull",
    shark: "figureShark",
    tower: "figureTower",
    key: "figureKey",
    star: "figureStar",
    flame: "figureFlame",
    lightning: "figureLightning",
    clover: "figureClover",
    rose: "figureRose",
    "winged-sword": "figureSword"
  },
  ground: COLOURS,
  accent: COLOURS,
  frame: { gold: "colourGold", silver: "colourSilver", copper: "colourCopper", malachite: "frameMalachite", obsidian: "frameObsidian", laurel: "frameLaurel" }
};

/** One thing to choose: the crest with it in place of what it has now, and what it is called. */
export interface Choice {
  readonly id: string;
  readonly words: Key;
  readonly design: CrestDesign;
}

/** All that can be chosen for a part of `design`. */
export const choicesOf = <Part extends CrestPart>(part: Part, design: CrestDesign): readonly Choice[] =>
  (CREST_PARTS[part] as readonly CrestDesign[Part][]).map((id) => ({ id, words: CHOICES[part][id], design: { ...design, [part]: id } }));
