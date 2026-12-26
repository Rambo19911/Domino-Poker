import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { expect, vi } from "vitest";

import { LobbyScreen } from "../components/LobbyScreen";
import type { UseAuthUser } from "../lib/auth/useAuthUser";
import type { UseCup } from "../lib/cup/useCup";
import { useBossArena } from "../lib/boss/useBossArena";
import { bossTickets } from "./boss/tickets";
import { useCupArena } from "../lib/cup/useCupArena";
import { getAppStrings, type Locale } from "../lib/i18n";
import { usePlayerStore } from "../lib/store/usePlayerStore";
import { useAudioSettings } from "../lib/useAudioSettings";

/**
 * The lobby's links to the site's public pages, as a player of the given language is
 * shown them in Settings, under About: each link's address, words and language. The
 * game's own screen shows none, and has the same ones in its HTML for a crawler.
 *
 * Not a `*.test.tsx` file: the tests that use it differ in the switches the lobby's
 * modules are loaded under (a build with Classic Domino, with the Weekly Cup, with
 * both, with neither), and a switch is read once, when a module loads.
 */

const NO_AUTH = {
  status: "anonymous",
  user: null,
  stats: null,
  rankBadge: null,
  balance: null,
  language: null,
  token: null,
  getToken: () => undefined
} as unknown as UseAuthUser;

const NO_CUP = { data: { status: "absent" }, pending: null, serverNow: () => 0, refresh: vi.fn(), send: vi.fn(), live: null } as unknown as UseCup;

function Lobby({ locale }: { readonly locale: Locale }) {
  const audio = useAudioSettings();
  const cupArena = useCupArena();
  return (
    <LobbyScreen
      audio={audio}
      labels={getAppStrings(locale)}
      locale={locale}
      auth={NO_AUTH}
      store={usePlayerStore(NO_AUTH)}
      cup={NO_CUP}
      cupArena={cupArena}
      bossArena={useBossArena()}
      bossTickets={bossTickets()}
      onPlayBossTicket={() => undefined}
      cupTable={null}
      classic={null}
      tasksRefreshSignal={0}
      selectedRoundCount={7}
      onRoundCountChange={vi.fn()}
      difficulty="medium"
      onDifficultyChange={vi.fn()}
      onStartSinglePlayer={vi.fn()}
      onStartMultiplayer={vi.fn()}
      onPlayWeeklyBoss={vi.fn()}
      onLocaleChange={vi.fn()}
    />
  );
}

export interface LobbyLink {
  readonly href: string | null;
  readonly text: string | null;
  readonly lang: string | null;
}

export function lobbyPublicLinks(locale: Locale): LobbyLink[] {
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  try {
    render(<Lobby locale={locale} />);
    const inTheHtml = linksIn("main");
    expect([...document.querySelectorAll("main a")].filter((link) => link.closest("[hidden]") === null), "links on the game's own screen").toEqual([]);
    fireEvent.click(document.querySelector(".lobbySettingsButton")!);
    fireEvent.click(screen.getByRole("button", { name: getAppStrings(locale).about }));
    const shown = linksIn(".settingsDialog");
    expect(inTheHtml).toEqual(shown);
    return shown;
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
}

const linksIn = (part: string): LobbyLink[] =>
  [...document.querySelectorAll(`${part} nav a`)].map((link) => ({
    href: link.getAttribute("href"),
    text: link.textContent,
    lang: link.closest("[lang]")?.getAttribute("lang") ?? null
  }));
