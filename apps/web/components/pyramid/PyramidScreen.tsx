"use client";

import type { Level } from "@domino-poker/core/pyramid";
import { useEffect, useMemo, useState } from "react";

import { lessMotion } from "../../lib/effects/motion";
import type { Locale } from "../../lib/i18n";
import { PYRAMID_MARKS } from "../../lib/pyramid/brand";
import { bestRows } from "../../lib/pyramid/dayView";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { useDayGame, usePractice, type DayGame, type PlayedGame, type PyramidGame } from "../../lib/pyramid/useDayGame";
import type { PyramidResults } from "../../lib/pyramid/usePyramidDay";
import { useGameBack } from "../../lib/shell/useLayerAddress";
import { intlLocale } from "../../lib/text/translate";
import { useCountedGame } from "../../lib/visits/useCountedGame";
import { PyramidEnd, type PyramidEndProps } from "./PyramidEnd";
import { usePyramidRules } from "./PyramidRulesDialog";
import { PyramidTable, type PyramidTableProps } from "./PyramidTable";

type Given = Pick<PyramidTableProps, "me" | "t" | "labels" | "audio" | "onHelp" | "over" | "onLeave"> & { readonly locale: Locale };

interface DayGiven {
  readonly serverNow: () => number;
  readonly results: PyramidResults;
  /** From the end of the day's pyramid to practice, at once. */
  readonly onPractice: () => void;
}

/** The Daily Pyramid's table in place of the lobby: the day's pyramid, or practice. Leaving it asks nothing. */
export function PyramidScreen({ game, serverNow, results, onPractice, onLeave, locale, ...rest }: Omit<Given, "t" | "onHelp" | "over"> & DayGiven & { readonly game: PyramidGame }) {
  const t = useMemo(() => pyramidTexts(locale), [locale]);
  useGameBack(PYRAMID_MARKS.game, true, () => {
    onLeave();
    return "leave";
  });
  const [onHelp, over] = usePyramidRules(locale);
  const given = { ...rest, locale, onHelp, over, onLeave, t };
  return game.kind === "practice" ? <Practice first={game.level} {...given} /> : <Day game={game} serverNow={serverNow} results={results} onPractice={onPractice} {...given} />;
}

/** The emblem lights up first, and the window opens in its place. */
const EMBLEM_MS = 700;

/** The end of a game, once the emblem has been seen. The game is counted here: the day's and practice alike. */
function useEndWindow({ state, end, par }: PlayedGame, given: Pick<PyramidEndProps, "locale" | "t" | "ways" | "onRetry" | "onLeave">): NonNullable<PyramidTableProps["end"]> | null {
  const isCleared = end !== null;
  useCountedGame("pyramid", state.deal, isCleared);
  const [isSeen, setSeen] = useState(false);
  useEffect(() => {
    setSeen(false);
    if (!isCleared) return undefined;
    const timer = window.setTimeout(() => setSeen(true), lessMotion() ? 0 : EMBLEM_MS);
    return () => window.clearTimeout(timer);
  }, [isCleared]);
  return end !== null && isSeen ? (place) => <PyramidEnd {...given} end={end} par={par} place={place} /> : null;
}

const NOTHING_TO_SEND = async (): Promise<void> => undefined;

function Practice({ first, locale, ...given }: Given & { readonly first: Level }) {
  const { level, onNew, ...played } = usePractice(first);
  const { t, onLeave } = given;
  const end = useEndWindow(played, {
    locale,
    t,
    ways: [{ label: t("done"), onPress: onLeave }, { label: t("newPyramid"), onPress: () => onNew(level) }],
    onRetry: NOTHING_TO_SEND,
    onLeave
  });
  return <PyramidTable {...given} {...played} end={end} panel={{ kind: "practice", level, onNew }} />;
}

function Day({ game, serverNow, results, onPractice, locale, ...given }: Given & DayGiven & { readonly game: DayGame }) {
  const { kind, day, player } = game;
  const played = useDayGame(game, serverNow, results);
  const { t, onLeave } = given;
  const end = useEndWindow(played, {
    locale,
    t,
    ways: [{ label: t("practice"), onPress: onPractice }, { label: t("done"), onPress: onLeave }],
    onRetry: () => (player === null ? NOTHING_TO_SEND() : results.send(player)),
    onLeave
  });
  const about = kind === "again" ? t("again") : dayText(day.endsAt, locale);
  return <PyramidTable {...given} {...played} end={end} panel={{ kind: "day", about, rows: played.end?.rows ?? bestRows(day), own: player }} />;
}

/** The day that ends at this midnight, as the language writes it: "24 December". The days are UTC's. */
function dayText(endsAt: number, locale: Locale): string {
  // Chrome knows no Belarusian and would write the month in English: there it is a number, written as in Ukrainian.
  const isKnown = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  return new Intl.DateTimeFormat(isKnown ? intlLocale(locale) : "uk", { day: "numeric", month: isKnown ? "long" : "numeric", timeZone: "UTC" }).format(endsAt - 1);
}
