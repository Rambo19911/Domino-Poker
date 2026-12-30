import { CRYSTAL_BONUSES, type CrystalBonus } from "@domino-poker/shared";

import type { TeamsMessages } from "../locales/teams/types";

/** What the crystal of a team opens, as it stands in the ring round it. */
export interface RingBonus {
  readonly bonus: CrystalBonus;
  /** The loop begins with the still picture, and goes round. */
  readonly icon: { readonly still: string; readonly loop: string };
  /** It goes round as well, on clear ground, 1280 x 720. The poster is a picture out of its middle, and not its first or its last. */
  readonly film: { readonly film: string; readonly poster: string };
  /** The one line that says what it does. */
  readonly about: (typeof SHOWN)[number][1];
  /** All the rules say of it. */
  readonly rules: (typeof SHOWN)[number][2];
}

/** What the files of each are called, its line, and what the rules say of it, in the order of the levels. */
const SHOWN = [
  ["frozen-crest", "aboutFrozenCrest", "rulesFrozenCrest"],
  ["crystal-nameplate", "aboutCrystalNameplate", "rulesCrystalNameplate"],
  ["living-frame", "aboutLivingFrame", "rulesLivingFrame"],
  ["crest-hologram", "aboutCrestHologram", "rulesCrestHologram"],
  ["crystal-slam", "aboutCrystalSlam", "rulesCrystalSlam"],
  ["grand-entrance", "aboutGrandEntrance", "rulesGrandEntrance"],
  ["living-crystal", "aboutLivingCrystal", "rulesLivingCrystal"],
  ["crystal-victory", "aboutCrystalVictory", "rulesCrystalVictory"],
  ["crystal-cave", "aboutCrystalCave", "rulesCrystalCave"],
  ["crystal-eye", "aboutCrystalEye", "rulesCrystalEye"]
] as const satisfies readonly (readonly [file: string, about: keyof TeamsMessages, rules: keyof TeamsMessages])[];

const FOLDER = "/assets/teams";
/** The files are numbered by kind and place: B03 is the still of the third, B13 its loop, B23 its film. */
const numbered = (kind: 0 | 1 | 2, nth: number): string => `B${String(kind * 10 + nth + 1).padStart(2, "0")}-${SHOWN[nth]![0]}`;

/** All ten, the first level first. */
export const RING: readonly RingBonus[] = CRYSTAL_BONUSES.map((bonus, nth) => {
  const film = `${FOLDER}/films/${numbered(2, nth)}`;
  return {
    bonus,
    icon: { still: `${FOLDER}/bonus/${numbered(0, nth)}.avif`, loop: `${FOLDER}/bonus/${numbered(1, nth)}.avif` },
    film: { film: `${film}.avif`, poster: `${film}-poster.webp` },
    about: SHOWN[nth]![1],
    rules: SHOWN[nth]![2]
  };
});

/** What this level opens; `undefined`: nothing. */
export const bonusAt = (level: number): RingBonus | undefined => RING.find(({ bonus }) => bonus.level === level);

/** All that a team of this level has. */
export const bonusesTo = (level: number): readonly RingBonus[] => RING.filter(({ bonus }) => bonus.level <= level);

/** In the order a member of a team of this level is likely to look at them: those that are still to come, the next one first, and then those the team has. */
export const ringAhead = (level: number): readonly RingBonus[] => [...RING.filter(({ bonus }) => bonus.level > level), ...bonusesTo(level)];
