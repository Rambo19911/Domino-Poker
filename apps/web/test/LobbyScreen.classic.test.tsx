// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import { LobbyScreen } from "../components/LobbyScreen";
import { classicTexts } from "../lib/classic/texts";
import { useCupArena } from "../lib/cup/useCupArena";
import type { UseCup } from "../lib/cup/useCup";
import { getAppStrings } from "../lib/i18n";
import type { LobbyClassic } from "../lib/shell/useClassicStack";
import { useAudioSettings } from "../lib/useAudioSettings";
import type { UseAuthUser } from "../lib/auth/useAuthUser";

/**
 * Classic Domino in the lobby, as a player meets it: the wheel's centre shows
 * one of two games, and the arc, the wheel's two halves and the words under the
 * wheel follow the game shown. Without Classic the lobby is the one it was.
 */

const t = getAppStrings("en");
const ct = classicTexts("en");

function authOf(status: "authenticated" | "anonymous"): UseAuthUser {
  const signedIn = status === "authenticated";
  return {
    status,
    user: signedIn ? { id: "u1", username: "Tester", avatar: "a1", avatarVersion: 0 } : null,
    stats: null,
    rankBadge: null,
    balance: signedIn ? 1000 : null,
    language: null,
    token: signedIn ? "token-1" : null,
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    refresh: vi.fn(),
    applyBalance: vi.fn(),
    setLanguage: vi.fn(),
    getToken: () => (signedIn ? "token-1" : undefined)
  } as unknown as UseAuthUser;
}

const NO_CUP = { data: { status: "absent" }, pending: null, serverNow: () => 0, refresh: vi.fn(), send: vi.fn(), live: null } as unknown as UseCup;

const calls = {
  rounds: vi.fn(),
  single: vi.fn(),
  multi: vi.fn(),
  flip: vi.fn(),
  target: vi.fn(),
  bots: vi.fn(),
  rooms: vi.fn()
};

function classicOf(game: LobbyClassic["game"], target: number = CLASSIC_CONFIG.target.default): LobbyClassic {
  return { game, onSwitch: calls.flip, target, onTargetChange: calls.target, onStartBots: calls.bots, onOpenRooms: calls.rooms };
}

function Lobby({ classic, status = "anonymous" }: { readonly classic: LobbyClassic | null; readonly status?: "authenticated" | "anonymous" }) {
  const audio = useAudioSettings();
  const cupArena = useCupArena();
  return (
    <LobbyScreen
      audio={audio}
      labels={t}
      locale="en"
      auth={authOf(status)}
      cup={NO_CUP}
      cupArena={cupArena}
      cupTable={null}
      classic={classic}
      tasksRefreshSignal={0}
      selectedRoundCount={7}
      onRoundCountChange={calls.rounds}
      difficulty="medium"
      onDifficultyChange={vi.fn()}
      onStartSinglePlayer={calls.single}
      onStartMultiplayer={calls.multi}
      onPlayWeeklyBoss={vi.fn()}
      onLocaleChange={vi.fn()}
    />
  );
}

function click(element: Element | null): void {
  if (element === null) throw new Error("nothing to click");
  act(() => {
    fireEvent.click(element);
  });
}

const one = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const labelled = (selector: string, name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(selector)].find((element) => element.getAttribute("aria-label") === name);
  if (!found) throw new Error(`no ${selector} named ${name}`);
  return found;
};

/** What the wheel's arc says it chooses. */
function arc() {
  const svg = one(".roundArcSvg");
  return {
    label: svg.getAttribute("aria-label"),
    range: [svg.getAttribute("aria-valuemin"), svg.getAttribute("aria-valuemax"), svg.getAttribute("aria-valuenow")].map(Number),
    shown: [one(".roundArcLabel").textContent, one(".roundArcValue").textContent]
  };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({ matches: query.includes("prefers-reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList
  );
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const call of Object.values(calls)) call.mockReset();
});

describe("the lobby without Classic Domino", () => {
  it("chooses rounds, starts Domino Poker from both halves, and describes Domino Poker", () => {
    render(<Lobby classic={null} />);
    expect(arc()).toEqual({ label: t.roundCount, range: [1, 50, 7], shown: [t.roundCount, "7"] });
    click(one(".singleModeControls .playButton"));
    click(one(".multiModeControls .playButton"));
    click(one(".compactPlayButton"));
    click(one(".compactMultiplayerButton"));
    expect([calls.single.mock.calls.length, calls.multi.mock.calls.length]).toEqual([2, 2]);
    expect(one(".lobbyAboutText").textContent).toBe(t.aboutDescription);
  });
});

describe("the lobby with the coin on Domino Poker", () => {
  it("is Domino Poker's lobby: rounds, its two halves, its words", () => {
    render(<Lobby classic={classicOf("poker")} />);
    expect(arc()).toEqual({ label: t.roundCount, range: [1, 50, 7], shown: [t.roundCount, "7"] });
    click(one(".singleModeControls .playButton"));
    click(one(".multiModeControls .playButton"));
    expect([calls.single.mock.calls.length, calls.multi.mock.calls.length, calls.bots.mock.calls.length, calls.rooms.mock.calls.length]).toEqual([1, 1, 0, 0]);
    expect(one(".lobbyAboutText").textContent).toBe(t.aboutDescription);
  });
});

describe("the lobby with the coin on Classic Domino", () => {
  it("chooses points on the arc, from the configuration's range, by its step", () => {
    render(<Lobby classic={classicOf("classic", 150)} />);
    const { min, max, step } = CLASSIC_CONFIG.target;
    expect(arc()).toEqual({ label: ct("target"), range: [min, max, 150], shown: [ct("target"), "150"] });
    click(labelled(".roundArcSelector button", ct("morePoints")));
    click(labelled(".roundArcSelector button", ct("fewerPoints")));
    click(labelled(".compactRoundSelector button", ct("morePoints")));
    expect(calls.target.mock.calls.map(([value]) => value)).toEqual([150 + step, 150 - step, 150 + step]);
    expect(calls.rounds).not.toHaveBeenCalled();
  });

  it("starts a match against bots from the single-player half and opens the rooms from the multiplayer half", () => {
    render(<Lobby classic={classicOf("classic")} />);
    click(one(".singleModeControls .playButton"));
    click(one(".compactPlayButton"));
    expect(calls.bots).toHaveBeenCalledTimes(2);
    click(one(".multiModeControls .playButton"));
    click(one(".compactMultiplayerButton"));
    expect(calls.rooms).toHaveBeenCalledTimes(2);
    expect([calls.single.mock.calls.length, calls.multi.mock.calls.length]).toEqual([0, 0]);
  });

  it("describes Classic Domino under the wheel, with the points chosen", () => {
    render(<Lobby classic={classicOf("classic", 200)} />);
    expect(one(".lobbyAboutText").textContent).toBe(ct("aboutClassic", { target: 200 }));
    expect(one(".lobbyAboutText").textContent).toContain("200");
  });
});
