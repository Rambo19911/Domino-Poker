import { notFound } from "next/navigation";

import { isLocale } from "../../../lib/i18n";
import { isThemeId } from "../../../lib/theme";
import { SlamTable } from "./SlamTable";

// The game's own table, the computer's or the phone's by the size of the window, with tiles
// to slam on it by hand: to judge the effects by eye, and for tests/e2e/slams.spec.ts to
// drive. `?theme=rain` puts it in a theme, `?room=mp` in the room with
// other players, `?lang=lv` in a language.

export default async function SlamsPage({ searchParams }: { readonly searchParams: Promise<{ readonly theme?: string; readonly room?: string; readonly lang?: string }> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  const { theme, room, lang = "en" } = await searchParams;
  return (
    <div data-theme={isThemeId(theme) ? theme : undefined}>
      <main className={`gameShell ${room === "mp" ? "mpRoomBg" : "spRoomBg"}`}>
        <SlamTable locale={isLocale(lang) ? lang : "en"} />
      </main>
    </div>
  );
}
