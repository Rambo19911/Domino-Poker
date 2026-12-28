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

/** What stands under somebody's name: where they are. The names of the games are the same in every language. */
export function whereWords(who: OnlineNow, words: FriendTexts, locale: Locale): string {
  const place = who?.place;
  if (place === undefined) return words("offline");
  if (place === null) return words("online");
  if (place.kind === "private") return words("inPrivateRoom");
  if (place.kind === "cup") return words("playing", { game: cupTexts(locale)("title") });
  const game = GAME_BRANDS[place.kind].name;
  return place.state === "playing" ? words("playing", { game }) : words("waitingAt", { game, taken: place.taken, seats: place.seats });
}

/** The table Join leads to: only where the server says that there is a seat, and in a game this build has. */
export function tableAt(who: OnlineNow): Table | null {
  const place = who?.place;
  if (!place || !("join" in place) || place.join === null) return null;
  const isHere = { poker: true, classic: CLASSIC_ON, fives: FIVES_ON }[place.kind];
  return isHere ? { game: place.kind, roomId: place.join.roomId } : null;
}

/** By name as the language has it, and who is online before the rest. `online`: null while that is not known, and all are alike. */
export function onlineFirst(people: readonly social.Person[], online: ReadonlySet<string> | null, locale: Locale): readonly social.Person[] {
  const { compare } = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const away = ({ u }: social.Person): number => Number(!online?.has(u));
  return [...people].sort((a, b) => away(a) - away(b) || compare(a.name, b.name));
}
