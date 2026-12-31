"use client";

import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";

import { DailyWindow } from "../../../components/daily/DailyWindow";
import { PuzzleStage } from "../../../components/puzzles/PuzzleStage";
import { getAppStrings, isLocale } from "../../../lib/i18n";
import type { DayPuzzle } from "../../../lib/puzzles/puzzleView";
import { LoadoutContext } from "../../../lib/store/LoadoutContext";
import { isThemeId, showTheme } from "../../../lib/theme";
import { answered, PUZZLES } from "../../../test/puzzles/puzzles";
import { InWindow } from "../InWindow";

// A daily puzzle in the window of daily rewards: `?puzzle=` is a key of `PUZZLES`, and the button leads on through them.
// `?choice=1` has it answered already. `?late=2000` is how long the server takes, in milliseconds; `?fails=1`: it never
// answers. `?material=mat.walnut` and `?vault=` with 28 digits are the player's tiles, `?theme=rain` a theme, `?lang=lv` a language.

type Asked = Partial<Record<"puzzle" | "choice" | "late" | "fails" | "material" | "vault" | "theme" | "lang", string>>;
type Name = keyof typeof PUZZLES;

const NAMES = Object.keys(PUZZLES) as Name[];
const noop = (): void => undefined;

function Puzzles({ asked: { puzzle, choice, late = "150", fails, material, vault, theme, lang = "" } }: { readonly asked: Asked }) {
  const locale = isLocale(lang) ? lang : "en";
  const labels = getAppStrings(locale);
  // On the page itself, as the game wears it: the lacquer of the stage asks there which look it is.
  useEffect(() => {
    if (isThemeId(theme)) showTheme(theme, false);
  }, [theme]);
  const [name, setName] = useState<Name>(NAMES.find((one) => one === puzzle) ?? "follow");
  const known = PUZZLES[name];
  const [shown, setShown] = useState<DayPuzzle>(choice === undefined ? known.question : answered(known, Number(choice)));
  const choose = async (chosen: number): Promise<void> => {
    await new Promise((come) => setTimeout(come, Number(late)));
    if (fails === undefined) setShown(answered(known, chosen));
  };
  const next = (): void => {
    const following = NAMES[(NAMES.indexOf(name) + 1) % NAMES.length]!;
    setName(following);
    setShown(PUZZLES[following].question);
  };
  const body = (
    <PuzzleStage puzzle={shown} labels={labels} locale={locale} onChoose={choose} onNext={next}>
      {/* The day's three will stand here. */}
      <div className="spinMarks" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </PuzzleStage>
  );
  return (
    <main className="lobbyShell">
      <LoadoutContext value={{ ...(material !== undefined && { material }), ...(vault !== undefined && { vault }) }}>
        <DailyWindow audio={{ play: noop }} labels={labels} locale={locale} tabs={[{ id: "wheel", waits: false, body, foot: "\u00a0" }]} onClose={noop} />
      </LoadoutContext>
    </main>
  );
}

export default function PuzzlesPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  const asked = use(searchParams);
  return (
    <InWindow>
      <Puzzles asked={asked} />
    </InWindow>
  );
}
