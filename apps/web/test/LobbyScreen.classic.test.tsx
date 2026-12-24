// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLASSIC_CONFIG, FIVES_CONFIG } from "@domino-poker/core/classic";

import { LobbyScreen } from "../components/LobbyScreen";
import { CLASSIC_EMBLEM_SRC } from "../components/classic/ClassicTable";
import type { LobbyParts } from "../components/classic/hub/lobbyParts";
import { COIN_EDGE_MS } from "../components/classic/hub/useCoinTurn";
import { FIRST_TARGETS } from "../lib/classic/targets";
import { classicTexts } from "../lib/classic/texts";
import { fivesTexts } from "../lib/fives/texts";
import { useBossArena } from "../lib/boss/useBossArena";
import { bossTickets } from "./boss/tickets";
import { useCupArena } from "../lib/cup/useCupArena";
import type { UseCup } from "../lib/cup/useCup";
import { getAppStrings } from "../lib/i18n";
import { LOGO_SRC } from "../lib/site";
import type { LobbyClassic } from "../lib/shell/useClassicStack";
import { usePlayerStore } from "../lib/store/usePlayerStore";
import { useAudioSettings, type AudioSettings } from "../lib/useAudioSettings";
import type { UseAuthUser } from "../lib/auth/useAuthUser";

/**
 * Classic Domino in the lobby, as a player meets it: the wheel's centre shows
 * one of two games, and the arc, the wheel's two halves and the words under the
 * wheel follow the game shown. Without Classic the lobby is the one it was.
 */

// The lobby reaches Classic's side through one lazy door, so that a lobby without Classic loads none of it
// (the end-to-end runs check both sides of that). Here the door is open already: these tests are of what it shows.
const { openDoor } = vi.hoisted(() => ({
  openDoor: async () => ({ LazyClassicLobbyFace: (await import("../components/classic/hub/ClassicLobbyFace")).ClassicLobbyFace })
}));
vi.mock("../components/classic/hub/LazyClassicLobbyFace", openDoor);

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
  rooms: vi.fn(),
  play: vi.fn(),
  cancel: vi.fn()
};

/** `target`: the points chosen for Classic Domino; All Fives' stay the first ones. */
function classicOf(game: LobbyClassic["game"], target: number = CLASSIC_CONFIG.target.default, flips = 0): LobbyClassic {
  return { game, flips, onSwitch: calls.flip, targets: { ...FIRST_TARGETS, classic: target }, onTargetChange: calls.target, onStartBots: calls.bots, setup: null, onOpenRooms: calls.rooms };
}

/** The lobby with the setup of a match against bots open over it. */
function settingUp(target: number = CLASSIC_CONFIG.target.default, busy = false, game: LobbyClassic["game"] = "classic"): LobbyClassic {
  return { ...classicOf(game, target), setup: { rules: "classic", busy, onPlay: calls.play, onCancel: calls.cancel } };
}

interface LobbyProps {
  readonly classic: LobbyClassic | null;
  readonly status?: "authenticated" | "anonymous";
  /** The lobby of another build than this one. */
  readonly Screen?: typeof LobbyScreen;
}

function Lobby({ classic, status = "anonymous", Screen = LobbyScreen }: LobbyProps) {
  const audio = useAudioSettings();
  const cupArena = useCupArena();
  const auth = authOf(status);
  return (
    <Screen
      audio={audio}
      labels={t}
      locale="en"
      auth={auth}
      store={usePlayerStore(auth)}
      cup={NO_CUP}
      cupArena={cupArena}
      bossArena={useBossArena()}
      bossTickets={bossTickets()}
      onPlayBossTicket={() => undefined}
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

/** Every path the lobby asked the server for. */
const asked: string[] = [];
const askedOfClassic = (): string[] => asked.filter((path) => path.startsWith("/classic"));

function topBarButton(name: string): HTMLElement {
  return labelled(".lobbyTopBar button", name);
}

function escape(): void {
  act(() => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  });
}

/** The two places the lobby draws its hub: the wheel of a computer and the compact panel of a phone. */
const PLACES = [".modeWheel", ".compactLobbyPanel"] as const;

/** What the right branch offers, as it is drawn in one place. */
function branch(place: (typeof PLACES)[number]) {
  const button = one(`${place} [data-game-branch]`);
  return {
    button,
    spoken: button.getAttribute("aria-label"),
    emblem: button.querySelector("img")?.getAttribute("src"),
    words: [...button.querySelectorAll(".gameBranchText > span")].map((line) => line.textContent)
  };
}

const coin = (place: (typeof PLACES)[number]): HTMLElement => one(`${place} .gameCoin`);

/** The player's wish for less motion, as the browser reports it. */
function motion(reduced: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({ matches: reduced && query.includes("prefers-reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  motion(true);
  asked.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      asked.push(new URL(String(url)).pathname);
      return new Promise<Response>(() => undefined);
    })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

  it("has no coin and no branch: its centre is the bare logo it always was", () => {
    render(<Lobby classic={null} />);
    expect(document.querySelector("[data-game-branch], .gameCoin, .gameBranchArt")).toBeNull();
    const drawn = (element: Element | null | undefined) => [element?.tagName, element?.className, element?.getAttribute("src"), element?.childElementCount];
    expect(drawn(one(".modeWheelLogo"))).toEqual(["DIV", "modeWheelLogo", null, 1]);
    expect(drawn(one(".modeWheelLogo").firstElementChild)).toEqual(["IMG", "", LOGO_SRC, 0]);
    expect(drawn(one(".compactLobbyPanel").firstElementChild)).toEqual(["IMG", "compactLobbyLogo", LOGO_SRC, 0]);
  });
});

describe("the lobby with the coin on Domino Poker", () => {
  it("offers Classic Domino on the right branch: the game's name and what the branch does, nothing else", () => {
    render(<Lobby classic={classicOf("poker", 150)} />);
    for (const place of PLACES) {
      expect(coin(place).dataset.game).toBe("poker");
      const { spoken, emblem, words } = branch(place);
      expect(spoken).toBe("Switch game to Classic Domino");
      expect(emblem).toBe(CLASSIC_EMBLEM_SRC);
      expect(words).toEqual(["Classic Domino", ct("switchGame")]);
    }
  });

  it("flips the coin from the branch, on the wheel and on the compact panel", () => {
    render(<Lobby classic={classicOf("poker")} />);
    for (const place of PLACES) click(branch(place).button);
    expect(calls.flip).toHaveBeenCalledTimes(2);
  });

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
  it("shows Classic Domino on the coin and offers Domino Poker on the branch", () => {
    render(<Lobby classic={classicOf("classic")} />);
    for (const place of PLACES) {
      expect(coin(place).dataset.game).toBe("classic");
      const { spoken, emblem, words } = branch(place);
      expect(spoken).toBe("Switch game to Domino Poker");
      expect(emblem).toBe(LOGO_SRC);
      expect(words).toEqual(["Domino Poker", ct("switchGame")]);
    }
  });

  it("chooses points on the arc, from the configuration's range, by its step", () => {
    render(<Lobby classic={classicOf("classic", 150)} />);
    const { min, max, step } = CLASSIC_CONFIG.target;
    expect(arc()).toEqual({ label: ct("target"), range: [min, max, 150], shown: [ct("target"), "150"] });
    click(labelled(".roundArcSelector button", ct("morePoints")));
    click(labelled(".roundArcSelector button", ct("fewerPoints")));
    click(labelled(".compactRoundSelector button", ct("morePoints")));
    expect(calls.target.mock.calls).toEqual([150 + step, 150 - step, 150 + step].map((points) => ["classic", points]));
    expect(calls.rounds).not.toHaveBeenCalled();
  });

  it("starts a match against bots from the single-player half and opens the rooms from the multiplayer half", () => {
    render(<Lobby classic={classicOf("classic")} />);
    click(one(".singleModeControls .playButton"));
    click(one(".compactPlayButton"));
    expect(calls.bots).toHaveBeenCalledTimes(2);
    expect(calls.bots).toHaveBeenLastCalledWith("classic");
    click(one(".multiModeControls .playButton"));
    click(one(".compactMultiplayerButton"));
    expect(calls.rooms).toHaveBeenCalledTimes(2);
    expect(calls.rooms).toHaveBeenLastCalledWith("classic");
    expect([calls.single.mock.calls.length, calls.multi.mock.calls.length]).toEqual([0, 0]);
  });

  it("describes Classic Domino under the wheel, with the points chosen", () => {
    render(<Lobby classic={classicOf("classic", 200)} />);
    expect(one(".lobbyAboutText").textContent).toBe(ct("aboutClassic", { target: 200 }));
    expect(one(".lobbyAboutText").textContent).toContain("200");
  });
});

describe("the setup of a match against bots", () => {
  const setup = () => screen.getByRole("dialog", { name: "Classic Domino" });
  const pressed = (name: string) => within(setup()).getByRole("button", { name }).getAttribute("aria-pressed");
  const press = (name: string) => click(within(setup()).getByRole("button", { name }));

  it("is not there until the single-player half asks for it", () => {
    render(<Lobby classic={classicOf("classic")} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lies over the lobby, which stays behind it, and says what the match is", () => {
    render(<Lobby classic={settingUp()} />);
    expect(within(setup()).getByText(ct("subtitle"))).toBeTruthy();
    for (const place of PLACES) expect(coin(place).dataset.game).toBe("classic");
    expect(one(".lobbyAboutText").textContent).toBe(ct("aboutClassic", { target: 100 }));
  });

  it("offers the three bot levels, Normal at first, and the points from 50 to 300, the wheel's chosen", () => {
    render(<Lobby classic={settingUp(250)} />);
    expect(["Easy", "Normal", "Hard"].map(pressed)).toEqual(["false", "true", "false"]);
    expect(["50", "100", "150", "200", "250", "300"].map(pressed)).toEqual(["false", "false", "false", "false", "true", "false"]);
    expect(within(setup()).getByText("The first to 250 points wins.")).toBeTruthy();
    expect(arc().shown).toEqual([ct("target"), "250"]);
  });

  it("changes the points where the wheel keeps them: one choice for both", () => {
    render(<Lobby classic={settingUp(100)} />);
    press("300");
    expect(calls.target.mock.calls).toEqual([["classic", 300]]);
  });

  it("starts the match with the level chosen, only when Play is pressed", () => {
    render(<Lobby classic={settingUp()} />);
    press("Hard");
    expect(pressed("Hard")).toBe("true");
    expect(calls.play).not.toHaveBeenCalled();
    press("Play");
    expect(calls.play.mock.calls).toEqual([["hard"]]);
    expect(calls.cancel).not.toHaveBeenCalled();
  });

  it("starts against Normal bots when the level is left as it is", () => {
    render(<Lobby classic={settingUp()} />);
    press("Play");
    expect(calls.play.mock.calls).toEqual([["normal"]]);
  });

  it("closes by Cancel, by the button in its corner and by Escape, starting nothing", () => {
    render(<Lobby classic={settingUp()} />);
    press(ct("cancel"));
    press(t.close);
    escape();
    expect(calls.cancel).toHaveBeenCalledTimes(3);
    expect(calls.play).not.toHaveBeenCalled();
  });

  it("waits once it is confirmed: nothing can be chosen or confirmed again while the table is on its way", () => {
    render(<Lobby classic={settingUp(100, true)} />);
    const play = within(setup()).getByRole<HTMLButtonElement>("button", { name: "Play" });
    expect(play.disabled).toBe(true);
    expect(play.getAttribute("aria-busy")).toBe("true");
    expect(within(setup()).getAllByRole<HTMLFieldSetElement>("group").map((group) => group.disabled)).toEqual([true, true]);
    // The way out stays open.
    press(ct("cancel"));
    expect(calls.cancel).toHaveBeenCalledTimes(1);
  });

  it("is busy only while it waits", () => {
    render(<Lobby classic={settingUp()} />);
    const play = within(setup()).getByRole<HTMLButtonElement>("button", { name: "Play" });
    expect(play.disabled).toBe(false);
    expect(play.hasAttribute("aria-busy")).toBe(false);
    expect(within(setup()).getAllByRole<HTMLFieldSetElement>("group").map((group) => group.disabled)).toEqual([false, false]);
  });

  it("takes the focus while it is open and gives it back to the half that opened it", () => {
    const view = render(<Lobby classic={classicOf("classic")} />);
    const half = one(".singleModeControls .playButton");
    half.focus();
    view.rerender(<Lobby classic={settingUp()} />);
    expect(setup().contains(document.activeElement)).toBe(true);
    view.rerender(<Lobby classic={classicOf("classic")} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(half);
  });

  it("opens over Domino Poker's face too, when its address asked for it", () => {
    render(<Lobby classic={settingUp(100, false, "poker")} />);
    expect(setup()).toBeTruthy();
    expect(arc().label).toBe(t.roundCount);
  });

  it("keeps the install offer away while it is open", () => {
    const offer = { prompt: vi.fn(), userChoice: new Promise(() => undefined) } as unknown as NonNullable<Window["__dominoInstallPromptEvent"]>;
    window.__dominoInstallPromptEvent = offer;
    const view = render(<Lobby classic={classicOf("classic")} />);
    expect(screen.getByText(t.installPromptText)).toBeTruthy();
    view.rerender(<Lobby classic={settingUp()} />);
    expect(screen.queryByText(t.installPromptText)).toBeNull();
    window.__dominoInstallPromptEvent = undefined;
  });
});

describe("the coin's turn", () => {
  it("is not played on arrival: a coin that was left on Classic Domino is simply there", () => {
    render(<Lobby classic={classicOf("classic", 100, 3)} />);
    for (const place of PLACES) {
      expect(coin(place).hasAttribute("data-moved")).toBe(false);
      expect(document.querySelector(`${place} .gameCoinRing`)).toBeNull();
    }
  });

  it("is played when the player flips it, with a ring around the coin", () => {
    const view = render(<Lobby classic={classicOf("poker")} />);
    view.rerender(<Lobby classic={classicOf("classic", 100, 1)} />);
    for (const place of PLACES) {
      expect(coin(place).dataset.game).toBe("classic");
      expect(coin(place).hasAttribute("data-moved")).toBe(true);
      expect(document.querySelectorAll(`${place} .gameCoinRing`).length).toBe(1);
    }
  });

  it("goes there and back between two games, each on a face of its own", () => {
    const lies = () => PLACES.map((place) => [coin(place).style.getPropertyValue("--coin-half-turns"), ...[...coin(place).querySelectorAll("img")].map((img) => img.getAttribute("src"))]);
    const at = (halfTurns: string) => PLACES.map(() => [halfTurns, LOGO_SRC, CLASSIC_EMBLEM_SRC]);
    const view = render(<Lobby classic={classicOf("poker")} />);
    expect(lies()).toEqual(at("0"));
    view.rerender(<Lobby classic={classicOf("classic", 100, 1)} />);
    expect(lies()).toEqual(at("1"));
    view.rerender(<Lobby classic={classicOf("poker", 100, 2)} />);
    expect(lies()).toEqual(at("0"));
  });

  it("changes the wheel's words when the coin is edge-on, not before", () => {
    motion(false);
    vi.useFakeTimers();
    const view = render(<Lobby classic={classicOf("poker")} />);
    view.rerender(<Lobby classic={classicOf("classic", 100, 1)} />);
    expect(coin(".modeWheel").dataset.game).toBe("classic");
    expect(arc().label).toBe(t.roundCount);
    expect(branch(".modeWheel").words[0]).toBe("Classic Domino");
    act(() => {
      vi.advanceTimersByTime(COIN_EDGE_MS - 1);
    });
    expect(arc().label).toBe(t.roundCount);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(arc().label).toBe(ct("target"));
    expect(branch(".modeWheel").words[0]).toBe("Domino Poker");
    expect(one(".lobbyAboutText").textContent).toBe(ct("aboutClassic", { target: 100 }));
  });

  it("ends on the game the coin shows when it is flipped twice in a hurry", () => {
    motion(false);
    vi.useFakeTimers();
    const view = render(<Lobby classic={classicOf("poker")} />);
    view.rerender(<Lobby classic={classicOf("classic", 100, 1)} />);
    act(() => {
      vi.advanceTimersByTime(COIN_EDGE_MS - 1);
    });
    view.rerender(<Lobby classic={classicOf("poker", 100, 2)} />);
    expect(arc().label).toBe(t.roundCount);
    act(() => {
      vi.advanceTimersByTime(COIN_EDGE_MS * 3);
    });
    expect(arc().label).toBe(t.roundCount);
    expect(branch(".modeWheel").words[0]).toBe("Classic Domino");
  });

  it("waits for the last flip's own edge when it is flipped to and fro in a hurry", () => {
    motion(false);
    vi.useFakeTimers();
    const view = render(<Lobby classic={classicOf("poker")} />);
    for (const [flip, game] of (["classic", "poker", "classic"] as const).entries()) {
      view.rerender(<Lobby classic={classicOf(game, 100, flip + 1)} />);
      act(() => {
        vi.advanceTimersByTime(100);
      });
    }
    act(() => {
      vi.advanceTimersByTime(COIN_EDGE_MS - 101);
    });
    expect(arc().label).toBe(t.roundCount);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(arc().label).toBe(ct("target"));
  });

  it("changes the words at once for a player who asked for less motion", () => {
    const view = render(<Lobby classic={classicOf("poker")} />);
    view.rerender(<Lobby classic={classicOf("classic", 100, 1)} />);
    expect(arc().label).toBe(ct("target"));
    expect(branch(".modeWheel").words[0]).toBe("Domino Poker");
  });

  it("shows a kept game at once: the device's choice is no flip", () => {
    motion(false);
    const view = render(<Lobby classic={classicOf("poker")} />);
    view.rerender(<Lobby classic={classicOf("classic")} />);
    expect(arc().label).toBe(ct("target"));
    expect(coin(".modeWheel").hasAttribute("data-moved")).toBe(false);
  });
});

describe("the coin of three games, in a build with All Fives", () => {
  /** The hub as such a build has it: the switches are read once, when it loads. */
  async function withFives() {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", "on");
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", "on");
    const { GameCoin } = await import("../components/classic/hub/GameCoin");
    const { useCoinTurn } = await import("../components/classic/hub/useCoinTurn");
    const { ClassicLobbyFace } = await import("../components/classic/hub/ClassicLobbyFace");
    const { GAME_BRANDS } = await import("../lib/classic/brand");
    vi.unstubAllEnvs();
    return { GameCoin, useCoinTurn, ClassicLobbyFace, gameOf: (src: string | null) => Object.entries(GAME_BRANDS).find(([, { emblem }]) => emblem === src)?.[0] };
  }

  /** How the coin lies: the half turns it goes to, and the games on its front and its back. */
  function lies(gameOf: (src: string | null) => string | undefined) {
    const [front, back] = [...document.querySelectorAll(".gameCoinFace img")].map((img) => gameOf(img.getAttribute("src")));
    return { halfTurns: Number(one(".gameCoin").style.getPropertyValue("--coin-half-turns")), front, back };
  }

  /** The coin caught in a turn, as the browser reports it: the cosine of its angle. */
  function caughtAt(cosine: number): void {
    vi.stubGlobal("getComputedStyle", () => ({ transform: `matrix3d(${cosine}, 0, -0.8, 0, 0, 1, 0, 0, 0.8, 0, ${cosine}, 0, 0, 0, 0, 1)` }));
  }

  it("goes round always the same way, each game coming on the face that was hidden", async () => {
    const { GameCoin, gameOf } = await withFives();
    const view = render(<GameCoin game="poker" flips={0} />);
    expect(lies(gameOf)).toEqual({ halfTurns: 0, front: "poker", back: "classic" });
    const turns = (["classic", "fives", "poker", "classic"] as const).map((game, turn) => {
      view.rerender(<GameCoin game={game} flips={turn + 1} />);
      return lies(gameOf);
    });
    expect(turns).toEqual([
      { halfTurns: 1, front: "poker", back: "classic" },
      { halfTurns: 2, front: "fives", back: "classic" },
      { halfTurns: 3, front: "fives", back: "poker" },
      { halfTurns: 4, front: "classic", back: "poker" }
    ]);
  });

  it("changes only the face that is hidden when it is flipped again in the middle of a turn", async () => {
    const { GameCoin, gameOf } = await withFives();
    const view = render(<GameCoin game="poker" flips={0} />);
    view.rerender(<GameCoin game="classic" flips={1} />);
    // Domino Poker is still seen: the turn goes on, now to All Fives.
    caughtAt(0.6);
    view.rerender(<GameCoin game="fives" flips={2} />);
    expect(lies(gameOf)).toEqual({ halfTurns: 1, front: "poker", back: "fives" });
    // All Fives is seen, the turn not yet over: another half turn, with the next game on the other side.
    caughtAt(-0.6);
    view.rerender(<GameCoin game="poker" flips={3} />);
    expect(lies(gameOf)).toEqual({ halfTurns: 2, front: "poker", back: "fives" });
    view.rerender(<GameCoin game="classic" flips={4} />);
    expect(lies(gameOf)).toEqual({ halfTurns: 2, front: "classic", back: "fives" });
  });

  it("has every emblem fetched before a first press", async () => {
    const { GameCoin, gameOf } = await withFives();
    const fetched: (string | undefined)[] = [];
    vi.stubGlobal(
      "Image",
      class {
        set src(src: string) {
          fetched.push(gameOf(src));
        }
      }
    );
    render(<GameCoin game="poker" flips={0} />);
    expect(fetched).toEqual(["poker", "classic", "fives"]);
  });

  it("has Classic's rules on All Fives too, not Domino Poker's", async () => {
    const { ClassicLobbyFace } = await withFives();
    const poker = { branches: [], rules: () => <p>Domino Poker rules</p> } as unknown as LobbyParts;
    const audio = { play: vi.fn() } as unknown as AudioSettings;
    render(
      <ClassicLobbyFace classic={classicOf("fives")} audio={audio} labels={t} locale="en" user={null} getToken={() => undefined} poker={poker}>
        {(parts) => parts.rules(() => undefined)}
      </ClassicLobbyFace>
    );
    expect(screen.getByRole("dialog", { name: ct("guideTitle") })).toBeTruthy();
  });

  it("is simply there on the game the device kept, with no turn", async () => {
    const { GameCoin, gameOf } = await withFives();
    const view = render(<GameCoin game="poker" flips={0} />);
    view.rerender(<GameCoin game="fives" flips={0} />);
    expect(lies(gameOf)).toMatchObject({ halfTurns: 0, front: "fives" });
    expect(one(".gameCoin").hasAttribute("data-moved")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("All Fives");
  });

  it("changes the lobby's words once, as it comes edge-on, to the game flipped to last", async () => {
    motion(false);
    vi.useFakeTimers();
    const { useCoinTurn } = await withFives();
    const Words = (props: Pick<LobbyClassic, "game" | "flips">) => <p>{useCoinTurn(props)}</p>;
    const view = render(<Words game="poker" flips={0} />);
    const after = (ms: number) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
      return one("p").textContent;
    };
    view.rerender(<Words game="classic" flips={1} />);
    expect(after(COIN_EDGE_MS - 1)).toBe("poker");
    view.rerender(<Words game="fives" flips={2} />);
    expect(one("p").textContent).toBe("poker");
    expect(after(1)).toBe("fives");
    view.rerender(<Words game="poker" flips={3} />);
    expect(after(COIN_EDGE_MS - 1)).toBe("fives");
    expect(after(1)).toBe("poker");
  });

  it.each([
    ["poker", "fives"],
    ["classic", "poker"],
    ["fives", "classic"]
  ] as const)("keeps the words of %s until the edge when one flip leads past the next game, to %s", async (from, to) => {
    motion(false);
    vi.useFakeTimers();
    const { useCoinTurn } = await withFives();
    const Words = (props: Pick<LobbyClassic, "game" | "flips">) => <p>{useCoinTurn(props)}</p>;
    // The lobby starts on Domino Poker and gets the game the device kept without a flip.
    const view = render(<Words game="poker" flips={0} />);
    view.rerender(<Words game={from} flips={0} />);
    expect(one("p").textContent).toBe(from);
    view.rerender(<Words game={to} flips={1} />);
    act(() => {
      vi.advanceTimersByTime(COIN_EDGE_MS - 1);
    });
    expect(one("p").textContent).toBe(from);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(one("p").textContent).toBe(to);
  });
});

describe("the lobby of a build with All Fives", () => {
  /** The whole lobby as such a build has it: the switches are read once, when it loads. */
  async function lobbyWithFives(): Promise<typeof LobbyScreen> {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", "on");
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", "on");
    // What a mock gave once is kept: registered anew, the door leads to this build's hub.
    vi.doMock("../components/classic/hub/LazyClassicLobbyFace", openDoor);
    const { LobbyScreen: built } = await import("../components/LobbyScreen");
    vi.unstubAllEnvs();
    return built;
  }
  const ft = fivesTexts("en");
  /** The games offered beside the coin in one place, in the order they stand. */
  const offers = (place: (typeof PLACES)[number]) => [...document.querySelectorAll<HTMLElement>(`${place} .gameBranch`)].map((plate) => plate.getAttribute("aria-label"));

  it.each([
    ["poker", "Classic Domino", "All Fives"],
    ["classic", "All Fives", "Domino Poker"],
    ["fives", "Domino Poker", "Classic Domino"]
  ] as const)("offers the two other games on the wheel with the coin on %s, the next one first, and the next one alone on a phone", async (game, next, other) => {
    render(<Lobby Screen={await lobbyWithFives()} classic={classicOf(game)} />);
    expect(offers(".modeWheel")).toEqual([`Switch game to ${next}`, `Switch game to ${other}`]);
    expect(offers(".compactLobbyPanel")).toEqual([`Switch game to ${next}`]);
  });

  it("flips on to the next game from the upper plate, and to the very game the lower one shows", async () => {
    render(<Lobby Screen={await lobbyWithFives()} classic={classicOf("poker")} />);
    for (const plate of document.querySelectorAll<HTMLElement>(".modeWheel .gameBranch")) click(plate);
    expect(calls.flip.mock.calls).toEqual([[], ["fives"]]);
  });

  it("chooses All Fives' own points on the arc and describes All Fives with them, whatever was chosen for Classic Domino", async () => {
    render(<Lobby Screen={await lobbyWithFives()} classic={classicOf("fives", 250)} />);
    const { min, max, step } = FIVES_CONFIG.target;
    expect(arc()).toEqual({ label: ct("target"), range: [min, max, 150], shown: [ct("target"), "150"] });
    click(labelled(".roundArcSelector button", ct("morePoints")));
    expect(calls.target.mock.calls).toEqual([["fives", 150 + step]]);
    expect(one(".lobbyAboutText").textContent).toBe(ft("about", { target: 150 }));
  });

  it("starts a match of All Fives from the single-player half, and opens its rooms from the multiplayer half", async () => {
    render(<Lobby Screen={await lobbyWithFives()} classic={classicOf("fives")} />);
    click(one(".singleModeControls .playButton"));
    click(one(".compactPlayButton"));
    expect(calls.bots.mock.calls).toEqual([["fives"], ["fives"]]);
    click(one(".multiModeControls .playButton"));
    click(one(".compactMultiplayerButton"));
    expect([calls.rooms.mock.calls, calls.multi.mock.calls.length]).toEqual([[["fives"], ["fives"]], 0]);
  });

  it("sets up the game its setup names, over any game on the coin", async () => {
    const setup = { rules: "fives", busy: false, onPlay: calls.play, onCancel: calls.cancel } as const;
    render(<Lobby Screen={await lobbyWithFives()} classic={{ ...classicOf("classic", 250), setup }} />);
    const dialog = within(screen.getByRole("dialog", { name: "All Fives" }));
    expect(dialog.getByRole("button", { name: "150" }).getAttribute("aria-pressed")).toBe("true");
    click(dialog.getByRole("button", { name: "300" }));
    expect(calls.target.mock.calls).toEqual([["fives", 300]]);
  });

  it.each([
    ["poker", "Classic Domino"],
    ["classic", "Classic Domino"],
    ["fives", "All Fives"]
  ] as const)("opens the profile's statistics, with the coin on %s, on those of %s", async (game, name) => {
    render(<Lobby Screen={await lobbyWithFives()} classic={classicOf(game)} status="authenticated" />);
    click(one(".lobbyProfile"));
    click(screen.getByRole("tab", { name: t.statistics }));
    expect(screen.getByRole("region", { name })).toBeTruthy();
  });

  it.each([
    ["classic", ct("lbTitle")],
    ["fives", ft("lbTitle")]
  ] as const)("opens the leaderboard on the coin's game: %s", async (game, name) => {
    render(<Lobby Screen={await lobbyWithFives()} classic={classicOf(game)} status="authenticated" />);
    click(topBarButton(t.leaderboard));
    expect(screen.getByRole("dialog", { name })).toBeTruthy();
  });
});

describe("the Boss Arena beside the coin", () => {
  const arenas = () => PLACES.map((place) => document.querySelectorAll(`${place} [data-boss-branch]`).length);

  it("stands in both places whichever game the coin shows, and through its turn", () => {
    motion(false);
    vi.useFakeTimers();
    const view = render(<Lobby classic={classicOf("poker")} />);
    expect(arenas()).toEqual([1, 1]);
    view.rerender(<Lobby classic={classicOf("classic", 100, 1)} />);
    expect(arenas()).toEqual([1, 1]);
    act(() => {
      vi.advanceTimersByTime(COIN_EDGE_MS);
    });
    expect(arc().label).toBe(ct("target"));
    expect(arenas()).toEqual([1, 1]);
  });

  it("opens the arena from Classic Domino's side, and closing it leaves the lobby on Classic Domino", () => {
    render(<Lobby classic={classicOf("classic")} />);
    click(one(".modeWheel [data-boss-branch]"));
    expect(window.location.hash).toBe("#boss-arena");
    click(screen.getByRole("button", { name: "Back to the lobby" }));
    expect(coin(".modeWheel").dataset.game).toBe("classic");
    expect(arc().label).toBe(ct("target"));
    expect(calls.flip).not.toHaveBeenCalled();
  });
});

describe("the top bar's rules follow the coin", () => {
  it("are Classic Domino's while the coin shows Classic Domino, with the game's own numbers", () => {
    render(<Lobby classic={classicOf("classic")} />);
    click(topBarButton(t.rules));
    const dialog = screen.getByRole("dialog", { name: ct("guideTitle") });
    expect(within(dialog).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(
      [...["guideGameTitle", "guideDealTitle", "guideStartTitle", "guideTurnTitle", "guideEndTitle", "guideScoreTitle", "guideRoomsTitle", "guideCoinsTitle"].map((key) => ct(key as "guideGameTitle")), "Lightning"]
    );
    const { handSize, target } = CLASSIC_CONFIG;
    expect(within(dialog).getByText(ct("guideDeal", { tiles: handSize * 4, hand: handSize }))).toBeTruthy();
    expect(within(dialog).getByText(ct("guideScoreTarget", target))).toBeTruthy();
    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual([ct("guideEndOut"), ct("guideEndBlocked")]);
    escape();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("close from their own button", () => {
    render(<Lobby classic={classicOf("classic")} />);
    click(topBarButton(t.rules));
    click(within(screen.getByRole("dialog")).getByRole("button", { name: t.close }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["the coin shows Domino Poker", classicOf("poker")],
    ["there is no Classic Domino", null]
  ])("are Domino Poker's while %s", (_, classic) => {
    render(<Lobby classic={classic} />);
    click(topBarButton(t.rules));
    const dialog = screen.getByRole("dialog", { name: t.rules });
    expect(within(dialog).getByText(t.rulesDescription)).toBeTruthy();
    expect(within(dialog).queryByText(ct("guideGameTitle"))).toBeNull();
  });
});

describe("the top bar's leaderboard follows the coin", () => {
  it("is Classic Domino's while the coin shows Classic Domino", () => {
    render(<Lobby classic={classicOf("classic")} status="authenticated" />);
    click(topBarButton(t.leaderboard));
    const dialog = screen.getByRole("dialog", { name: ct("lbTitle") });
    expect(within(dialog).getByText(ct("lbRule", { min: 10 }))).toBeTruthy();
    expect(askedOfClassic().sort()).toEqual(["/classic/leaderboard", "/classic/stats/me"]);
    escape();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["the coin shows Domino Poker", classicOf("poker")],
    ["there is no Classic Domino", null]
  ])("is Domino Poker's while %s, and asks nothing of Classic Domino", (_, classic) => {
    render(<Lobby classic={classic} status="authenticated" />);
    click(topBarButton(t.leaderboard));
    expect(screen.getByRole("dialog", { name: new RegExp(t.leaderboard, "u") })).toBeTruthy();
    expect(screen.queryByText(ct("lbRule", { min: 10 }))).toBeNull();
    expect(asked).toContain("/auth/leaderboard");
    expect(askedOfClassic()).toEqual([]);
  });
});

describe("the profile's statistics", () => {
  const openStatistics = () => {
    click(one(".lobbyProfile"));
    click(screen.getByRole("tab", { name: t.statistics }));
  };

  it("have a Classic Domino part of their own, whichever game the coin shows", () => {
    for (const game of ["poker", "classic"] as const) {
      const view = render(<Lobby classic={classicOf(game)} status="authenticated" />);
      openStatistics();
      expect(screen.getByRole("region", { name: "Classic Domino" })).toBeTruthy();
      expect(askedOfClassic()).toEqual(["/classic/stats/me"]);
      view.unmount();
      asked.length = 0;
    }
  });

  it("have none without Classic Domino, and ask nothing of it", () => {
    render(<Lobby classic={null} status="authenticated" />);
    openStatistics();
    expect(screen.queryByRole("region", { name: "Classic Domino" })).toBeNull();
    expect(askedOfClassic()).toEqual([]);
  });
});
