"use client";

import type { Level } from "@domino-poker/core/pyramid";
import { useMemo } from "react";

import type { Locale } from "../../lib/i18n";
import { PYRAMID_MARKS } from "../../lib/pyramid/brand";
import { bestRows } from "../../lib/pyramid/dayView";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { useDayGame, usePractice, type DayGame, type PyramidGame } from "../../lib/pyramid/useDayGame";
import { useGameBack } from "../../lib/shell/useLayerAddress";
import { intlLocale } from "../../lib/text/translate";
import { PyramidTable, type PyramidTableProps } from "./PyramidTable";

type Given = Pick<PyramidTableProps, "me" | "t" | "labels" | "onLeave"> & { readonly locale: Locale };

/** The Daily Pyramid's table in place of the lobby: the day's pyramid, or practice. Leaving it asks nothing. */
export function PyramidScreen({ game, serverNow, onLeave, locale, ...rest }: Omit<Given, "t"> & { readonly game: PyramidGame; readonly serverNow: () => number }) {
  const t = useMemo(() => pyramidTexts(locale), [locale]);
  useGameBack(PYRAMID_MARKS.game, true, () => {
    onLeave();
    return "leave";
  });
  const given = { ...rest, locale, onLeave, t };
  return game.kind === "practice" ? <Practice first={game.level} {...given} /> : <Day game={game} serverNow={serverNow} {...given} />;
}

function Practice({ first, locale: _, ...given }: Given & { readonly first: Level }) {
  const { level, onNew, ...played } = usePractice(first);
  return <PyramidTable {...given} {...played} panel={{ kind: "practice", level, onNew }} />;
}

function Day({ game, serverNow, locale, ...given }: Given & { readonly game: DayGame; readonly serverNow: () => number }) {
  const { kind, day, player } = game;
  const played = useDayGame(game, serverNow);
  const about = kind === "again" ? given.t("again") : dayText(day.endsAt, locale);
  return <PyramidTable {...given} {...played} panel={{ kind: "day", about, rows: bestRows(day), own: player }} />;
}

/** The day that ends at this midnight, as the language writes it: "24 December". The days are UTC's. */
function dayText(endsAt: number, locale: Locale): string {
  // Chrome knows no Belarusian and would write the month in English: there it is a number, written as in Ukrainian.
  const isKnown = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  return new Intl.DateTimeFormat(isKnown ? intlLocale(locale) : "uk", { day: "numeric", month: isKnown ? "long" : "numeric", timeZone: "UTC" }).format(endsAt - 1);
}
