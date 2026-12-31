import type { social } from "@domino-poker/shared";

import { GAME_BRANDS } from "../classic/brand";
import { CLASSIC_ON } from "../classic/classicSwitch";
import { cupTexts } from "../cup/texts";
import { FIVES_ON } from "../fives/fivesSwitch";
import type { Locale } from "../i18n";
import type { Table } from "../shell/useInviteLink";
import type { SocialState } from "../social/socialState";
import type { FriendTexts } from "./texts";

/** Somebody of the reader's circle as the social line knows them; null: they are not online. */
export type OnlineNow = ReturnType<SocialState["online"]["get"]> | null;

/**
 * What stands under somebody's name: where they are. Null: at no table, and
 * whether they are here at all is told by the dot. `gameAlone`: of a table that waits, not how many are at it.
 */
export function whereWords(who: OnlineNow, words: FriendTexts, locale: Locale, gameAlone = false): string | null {
  const place = who?.place ?? null;
  if (place === null) return null;
  if (place.kind === "private") return words("inPrivateRoom");
  const game = gameAt(place, words, locale);
  if (!("state" in place) || place.state === "playing") return words("playing", { game });
  return gameAlone ? game : words("waitingAt", { game, taken: place.taken, seats: place.seats });
}

/** The name of the game somebody is at. Of a private room it is not told. */
export function gameAt(place: Exclude<social.Place, { readonly kind: "private" }>, words: FriendTexts, locale: Locale): string {
  if (place.kind === "cup") return cupTexts(locale)("title");
  if (place.kind === "league") return words("league");
  return GAME_BRANDS[place.kind].name;
}

/** The table Join leads to: only where the server says that there is a seat, and in a game this build has. */
export function tableAt(who: OnlineNow): Table | null {
  const join = joinOf(who);
  if (join === null) return null;
  const isHere = { poker: true, classic: CLASSIC_ON, fives: FIVES_ON }[join.kind];
  return isHere ? { game: join.kind, roomId: join.roomId } : null;
}

/** What a seat at that table costs; null: nothing, or there is no seat. */
export function feeOf(who: OnlineNow): number | null {
  const fee = joinOf(who)?.fee ?? 0;
  return fee > 0 ? fee : null;
}

function joinOf(who: OnlineNow) {
  const place = who?.place;
  if (!place || !("join" in place) || place.join === null) return null;
  return { kind: place.kind, ...place.join };
}

/** How near a friend is: 0, one can be at their table with a press; 1, they are online; 2, they are not. `canJoin`: the reader has no table of their own to be at. */
export function nearness(who: OnlineNow, canJoin: boolean): number {
  if (who === null) return 2;
  return canJoin && tableAt(who) !== null ? 0 : 1;
}

/** The nearest first, and by name as the language has it. `near`: the nearness of each of the people; null while that is not known, and all are alike. */
export function nearestFirst(people: readonly social.Person[], near: readonly number[] | null, locale: Locale): readonly social.Person[] {
  const { compare } = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const rows = people.map((person, nth) => ({ person, near: near?.[nth] ?? 0 }));
  return rows.sort((a, b) => a.near - b.near || compare(a.person.name, b.person.name)).map(({ person }) => person);
}
