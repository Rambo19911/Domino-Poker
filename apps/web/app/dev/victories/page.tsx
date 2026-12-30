import { notFound } from "next/navigation";

import { isLocale } from "../../../lib/i18n";
import { isThemeId } from "../../../lib/theme";
import { InWindow } from "../InWindow";
import { VictoryTable } from "./VictoryTable";

// The end of a match in a multiplayer room, played at a click: to judge the winner's picture by eye, and for
// tests/e2e/victories.spec.ts to drive. `?effect=victory.coin-rain`, `?frame=frame.astrolabe`, `?plate=plate.gold`
// and `?name=` dress the winner, `?crest=1-2-1-1-9-1-v1` gives the winner a team, `?bot=1` makes it a bot, `?final=1` ends a cup's final for its champion and `?final=2` for a finalist, `?theme=rain` puts it in a theme and `?lang=lv` in a language.

type Asked = Partial<Record<"effect" | "frame" | "plate" | "crest" | "name" | "bot" | "final" | "theme" | "lang", string>>;

export default async function VictoriesPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  const { effect, frame, plate, crest, name = "Aleks77", bot, final, theme, lang = "en" } = await searchParams;
  return (
    <div data-theme={isThemeId(theme) ? theme : undefined}>
      <InWindow>
        <VictoryTable locale={isLocale(lang) ? lang : "en"} name={name} isBot={bot !== undefined} finalPlace={final === undefined ? null : Number(final)} look={{ victory: effect, frame, plate, ...(crest === undefined ? {} : { crest: { code: crest, setting: 20 } }) }} />
      </InWindow>
    </div>
  );
}
