"use client";

import { TEAM_CONFIG, type FreeName } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import type { Locale } from "../i18n";
import { useReader } from "./mine";
import { refusalText } from "./refusals";
import { fetchFreeName } from "./teamsApi";
import { teamTexts } from "./texts";

type Field = "name" | "tag";
/** What is known of a name or a tag. `unknown`: nobody could be asked. */
export type Standing = NonNullable<FreeName[Field]> | "asking" | "unknown";

/** The server is asked once the typing has rested for so long. */
const RESTS_MS = 300;
/** And again after this, when no answer came. */
const AGAIN_MS = 3_000;

/** Whether a team could be founded with `words`, while they are typed. `times`: with another number the server is asked anew. */
export function useStanding(field: Field, words: string, times: number): Standing {
  const isShort = [...words].length < TEAM_CONFIG[`${field}Length`].min;
  const said = useAnswer(field, isShort ? null : words, times);
  return isShort ? `${field}_too_short` : said;
}

/** What the server says of `words`. `null`: it is not asked. */
function useAnswer(field: Field, words: string | null, times: number): Standing {
  const token = useReader();
  const [answer, setAnswer] = useState<{ readonly question: string; readonly standing: Standing } | null>(null);
  const question = `${times} ${words}`;
  useEffect(() => {
    if (token === null || words === null) return undefined;
    let isOver = false;
    const ask = async (): Promise<void> => {
      const said = await fetchFreeName(token, { [field]: words });
      // Only what was asked last counts, however late the others are answered.
      if (isOver) return;
      setAnswer({ question, standing: said?.[field] ?? "unknown" });
      if (said === null) timer = setTimeout(ask, AGAIN_MS);
    };
    let timer = setTimeout(ask, RESTS_MS);
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [token, field, words, question]);
  return answer?.question === question ? answer.standing : "asking";
}

/** What stands in the way of founding. What nobody knows does not: the server has the last word. */
export const isInTheWay = (standing: Standing): boolean => standing !== "free" && standing !== "unknown";

/** What is said of it beside its field, in as few words as there is room for. `null`: nothing yet. */
export function standingText(locale: Locale, standing: Standing): string | null {
  const t = teamTexts(locale);
  switch (standing) {
    case "asking":
    case "unknown":
      return null;
    case "free":
      return t("free");
    case "name_taken":
    case "tag_taken":
      return t("taken");
    case "name_not_allowed":
    case "tag_not_allowed":
      return t("notAllowed");
    default:
      return refusalText(locale, "create", { error: standing });
  }
}
