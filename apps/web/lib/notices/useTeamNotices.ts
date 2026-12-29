"use client";

import type { MyTeam, PublicKey } from "@domino-poker/shared";
import { useRef } from "react";

import type { Locale } from "../i18n";
import { useSocialNews } from "../social/useSocial";
import { crestAddress, RIM_CREST_WIDTH } from "../teams/crest";
import { mine } from "../teams/mine";
import type { NoticeQueue } from "./NoticeQueue";
import { placeAfter, sayMany, sayOf } from "./teamWords";

export interface Hearer {
  readonly token: string;
  readonly me: PublicKey;
  readonly locale: Locale;
}

/** The crest is asked for as wide as the lobby has it: then it is the same picture, and there already. */
export const CREST_WIDTH = RIM_CREST_WIDTH;
/** For so long a notice waits for its picture: in the 1.5 s it is on the screen, that would come too late. */
const PICTURE_MS = 1_000;

/** Puts into the queue whatever the social line tells of the player's team, in the order it came. */
export function useTeamNotices(queue: NoticeQueue, { token, me, locale }: Hearer): void {
  const before = useRef<Promise<unknown>>(Promise.resolve());
  useSocialNews((message) => {
    const say = sayOf(message, me);
    if (say === null) return;
    const place = placeAfter(message, me);
    // Asked now: a moment later the team of who was put out of it is not known any more.
    const known = knownTeam(token, place);
    const tell = async (): Promise<void> => {
      const [team, { teamNewsTexts }] = await Promise.all([known ?? askForTeam(token, place), import("../teams/newsTexts")]);
      if (team === null) return;
      if (team.crest !== null) await isLoaded(crestAddress(team.crest, CREST_WIDTH));
      const reader = { t: teamNewsTexts(locale), locale, team: team.name };
      queue.add({ words: say(reader), crest: team.crest, isOwn: say.isOwn === true, many: (count) => sayMany(count)(reader) });
    };
    // Without a connection nothing is told: the dots do it once it is back.
    before.current = before.current.then(tell).catch(() => undefined);
  });
}

type Place = ReturnType<typeof placeAfter>;
interface Team {
  readonly name: string;
  readonly crest: string | null;
}

/** The team it happened in, by what the server has said. Of one the player is out of only the name is left. */
function teamIn(said: MyTeam | null, place: Place): Team | null {
  if (said === null) return null;
  if (said.role !== "none") return said;
  return place === "out" && said.ended !== null ? { name: said.ended.team, crest: null } : null;
}

/** `null`: it has to be asked for. So has the team of who is new in it: what is known is of the time before. */
const knownTeam = (token: string, place: Place): Team | null => (place === "in" ? null : teamIn(mine.known(token), place));

/** What came just before may have asked already. */
const askForTeam = async (token: string, place: Place): Promise<Team | null> => knownTeam(token, place) ?? teamIn(await mine.ask(token), place);

const isLoaded = (address: string): Promise<unknown> =>
  Promise.race([Object.assign(new Image(), { src: address }).decode().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, PICTURE_MS))]);
