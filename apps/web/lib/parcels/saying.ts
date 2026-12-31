import { league, parcelThing, PUZZLE_CONFIG, type Parcel, type ParcelThing, type ParcelWhy, type ThingKind, type TrophyId } from "@domino-poker/shared";

import type { ParcelReward } from "../../components/parcels/ParcelWords";
import { friendTexts, type FriendTexts } from "../friends/texts";
import type { Locale } from "../i18n";
import type { ParcelsMessages } from "../locales/parcels/types";
import { weekDates } from "../league/ownWeek";
import { trophyCondition } from "../profile/trophyTexts";
import { picturePath } from "../store/shopArt";
import { shopTexts } from "../store/texts";
import { parcelTexts, type ParcelTexts } from "./texts";

/**
 * What a parcel of the server says as it opens. A module of its own, read only when one waits: the words of the
 * friends' window, in every language, are no part of what the lobby starts with.
 */

interface Tongue {
  readonly parcels: ParcelTexts;
  readonly friends: FriendTexts;
}

/** What it was earned with, for each reason there is. A new one does not compile here without its words. */
const WORDS: { readonly [Of in Exclude<ParcelWhy["of"], "newThing">]: (why: Extract<ParcelWhy, { readonly of: Of }>, tongue: Tongue) => string } = {
  invitedBy: ({ name }, { parcels }) => parcels("invitedBy", { name }),
  friendInvited: (_why, { friends }) => friends("previewFriend"),
  fiveGames: (_why, { parcels }) => parcels("fiveGames"),
  bonusCame: ({ name }, { friends }) => friends("bonusCame", { name }),
  friendsPlay: ({ count }, { friends }) => friends("rewardCame", { count }),
  crystalBack: ({ level }, { parcels }) => parcels("crystalLevel", { level }),
  // More days than the prize asks for bring no more.
  leagueWeek: ({ level, days }, { parcels }) => parcels("leagueWeek", { level, done: Math.min(days, league.LEAGUE_CONFIG.prizeDays), days: league.LEAGUE_CONFIG.prizeDays })
};

/** What a thing is, where nothing else is said of it. Without a word here it is one of those that say which team's crystal opened them. */
const NEW: Readonly<Partial<Record<ThingKind, keyof ParcelsMessages>>> = { title: "newTitle", avatar_frame: "newFrame", medallion: "newEmblem", trophy: "newTrophy" };

/** How a thing was earned, where neither its name nor its reason says it. A trophy says it itself. */
const EARNED_BY: Readonly<Record<string, (locale: Locale) => string>> = {
  "reward.title.lord-of-doubles": (locale) => shopTexts(locale)("vaultDoubles"),
  "reward.emblem.club-patron": (locale) => trophyCondition(locale, "trophy.club-patron"),
  "reward.title.grand-champion": (locale) => shopTexts(locale)("fromLeagueTop"),
  "reward.title.the-solver": (locale) => shopTexts(locale)("titlePuzzles", { right: PUZZLE_CONFIG.titleAt }),
  "reward.emblem.domino-league": (locale) => shopTexts(locale)("fromLeagueTop")
};
const howEarned = ({ id, kind }: ParcelThing, locale: Locale): string =>
  kind === "trophy" ? trophyCondition(locale, id as TrophyId) : (EARNED_BY[id]?.(locale) ?? parcelTexts(locale)("bossTask"));

/** The words of a reason, whichever it is. */
const reasonIn = (why: Exclude<ParcelWhy, { readonly of: "newThing" }>, tongue: Tongue): string => (WORDS[why.of] as (why: ParcelWhy, tongue: Tongue) => string)(why, tongue);

/** What came and what for, in a language. */
export type Saying = (locale: Locale) => ParcelReward;

/** What else there is to say of coins: whose crystal it was, for they may be in another team by now, and which week, for the prizes of two may wait. */
function noteOf(why: ParcelWhy, locale: Locale): { readonly note?: string } {
  if (why.of === "crystalBack") return { note: why.team };
  return why.of === "leagueWeek" ? { note: weekDates(locale, why.week) } : {};
}

/** Undefined for a thing this page does not know or has no words for: it waits for a newer one. */
export function sayingOf({ coins, item, why }: Parcel): Saying | undefined {
  const tongueOf = (locale: Locale): Tongue => ({ parcels: parcelTexts(locale), friends: friendTexts(locale) });
  if (item === null) return why.of === "newThing" ? undefined : (locale) => ({ coins, why: reasonIn(why, tongueOf(locale)), ...noteOf(why, locale) });
  const thing = parcelThing(item);
  if (thing === undefined) return undefined;
  const picture = picturePath(item);
  const shown = { name: thing.name, ...(picture === undefined ? {} : { picture }) };
  if (why.of === "crystalBack") {
    return (locale) => {
      const tongue = tongueOf(locale);
      return { item: shown, why: reasonIn(why, tongue), note: tongue.parcels("whileMember", { team: why.team }) };
    };
  }
  const word = NEW[thing.kind];
  if (word === undefined) return undefined;
  return (locale) => {
    const tongue = tongueOf(locale);
    const isNew = tongue.parcels(word);
    return why.of === "newThing" ? { item: shown, why: isNew, note: howEarned(thing, locale) } : { item: shown, why: reasonIn(why, tongue), note: isNew };
  };
}
