import { CRYSTAL_BACK, CRYSTAL_LEVELS, KEEPER_TROPHIES, parcelThing, type Parcel, type ParcelKind } from "@domino-poker/shared";

import type { CrystalSound } from "../audio/effectFiles";
import type { TeamsMessages } from "../locales/teams/types";
import type { Translate } from "../text/translate";

/** What is known of the growth of a crystal to another level before anything of it is shown. */

/** How large it is shown: every fifth level is more than the others, and most is where one age ends and the next begins. */
export type SceneSize = "small" | "middle" | "great";

const GREAT: ReadonlySet<number> = new Set([10, 11, 20, 21]);
const MIDDLE: ReadonlySet<number> = new Set([5, 15]);

export function sizeOf(level: number): SceneSize {
  if (GREAT.has(level)) return "great";
  return MIDDLE.has(level) ? "middle" : "small";
}

/** How long its film is, and how long after its beginning the words come: the last blow has been struck then, and the picture is calm. */
export const SCENES: Readonly<Record<SceneSize, { readonly film: number; readonly words: number }>> = {
  small: { film: 2_500, words: 1_500 },
  middle: { film: 3_500, words: 2_550 },
  great: { film: 5_000, words: 3_000 }
};

/** The levels without a sound of their own have that of their age. */
export function soundOf(level: number): CrystalSound {
  if (sizeOf(level) !== "small") return `crystal${level}` as CrystalSound;
  if (level < 10) return "crystal1";
  return level < 20 ? "crystal12" : "crystal22";
}

/** The texts of Teams, and the few that are there without its screens. */
type LevelTexts = Translate<Pick<TeamsMessages, "eventLevel" | "nextPays" | "levelPays">>;

const paysAt = (level: number): number => CRYSTAL_LEVELS[level - 1]?.income ?? 0;

/** What a new level brings the bank, the same in the hall, in the chat and in the notices. `from`: what it is compared with, the one before it unless another is said. */
export function levelWords(t: LevelTexts, level: number, from = level - 1): string {
  const [now, before] = [paysAt(level), paysAt(from)];
  if (now === before) return t("eventLevel", { level });
  return before === 0 ? t("nextPays", { next: level, coins: now }) : t("levelPays", { level, now, before });
}

/** One's own that has come with a level, and waits in the lobby to be opened. */
export interface OwnGift {
  readonly kind: ParcelKind;
  /** 0: it is a trophy. */
  readonly coins: number;
  /** What the trophy is called, in English in every language. */
  readonly name: string | null;
}

/** Any of the levels after `from` up to `level` gives the members something of their own. */
export const givesOwn = (from: number, level: number): boolean => CRYSTAL_BACK.levels.some((one) => one > from && one <= level);

/** Which of all that waits for the player the crystal of this team has given with the levels after `from`: first the coins, level by level, and then what stays. */
export function giftsOf(waiting: readonly Parcel[], team: string, from: number, level: number): readonly OwnGift[] {
  const isNew = (one: number): boolean => one > from && one <= level;
  const coins = waiting.flatMap(({ why, kind, coins }) => (why.of === "crystalBack" && why.team === team && isNew(why.level) ? [{ level: why.level, gift: { kind, coins, name: null } }] : []));
  const trophies = waiting.flatMap(({ item, kind }) => {
    const reached = KEEPERS.get(item);
    return reached !== undefined && isNew(reached) ? [{ level: reached, gift: { kind, coins: 0, name: parcelThing(item!)!.name } }] : [];
  });
  return [coins, trophies].flatMap((some) => some.sort((one, other) => one.level - other.level).map(({ gift }) => gift));
}
const KEEPERS: ReadonlyMap<string | null, number> = new Map(Object.entries(KEEPER_TROPHIES));
