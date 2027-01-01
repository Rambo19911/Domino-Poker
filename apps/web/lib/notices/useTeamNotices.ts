"use client";

import type { MyTeam } from "@domino-poker/shared";

import { crestAddress, RIM_CREST_WIDTH } from "../teams/crest";
import { mine } from "../teams/mine";
import type { NoticeQueue } from "./NoticeQueue";
import { placeAfter, sayMany, sayOf } from "./teamWords";
import { isLoaded, useNewsSource, type Hearer } from "./useNewsSource";

/** The crest is asked for as wide as the lobby has it: then it is the same picture, and there already. */
export const CREST_WIDTH = RIM_CREST_WIDTH;

/** Puts into the queue whatever the social line tells of the player's team. */
export function useTeamNotices(queue: NoticeQueue, { token, me, locale }: Hearer): void {
  useNewsSource(queue, (message) => {
    const say = sayOf(message, me);
    if (say === null) return null;
    const place = placeAfter(message, me);
    // Asked now: a moment later the team of who was put out of it is not known any more.
    const known = knownTeam(token, place);
    return async () => {
      const [team, { teamNewsTexts }] = await Promise.all([known ?? askForTeam(token, place), import("../teams/newsTexts")]);
      if (team === null) return null;
      if (team.crest !== null) await isLoaded(crestAddress(team.crest, CREST_WIDTH));
      const t = teamNewsTexts(locale);
      const picture = team.crest === null ? ({ is: "sign", of: "teams" } as const) : ({ is: "crest", of: team.crest } as const);
      return { about: "teams", words: say({ t, locale, team: team.name }), picture, isOwn: say.isOwn === true, many: sayMany(t) };
    };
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
