// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LobbyScreen } from "../components/LobbyScreen";
import { cupModel } from "../lib/cup/model";
import { useCupArena } from "../lib/cup/useCupArena";
import type { UseCup } from "../lib/cup/useCup";
import { getAppStrings } from "../lib/i18n";
import { usePlayerStore } from "../lib/store/usePlayerStore";
import { useAudioSettings } from "../lib/useAudioSettings";
import type { UseAuthUser } from "../lib/auth/useAuthUser";
import { WhatsNewContext } from "../lib/update/UpdateContext";
import { useBossArena } from "../lib/boss/useBossArena";
import { bossTickets } from "./boss/tickets";
import { viewOf, type ViewInput } from "./cup/views";

/**
 * Pins the lobby's layers as a player meets them: each top-bar button opens its
 * dialog and the dialog closes again; the cup's branch on the wheel and on the
 * compact panel open the cup's layer; a dialog opened from the cup's layer lies
 * over it and closes first. The Boss Arena is a branch and a layer of its own.
 */

const t = getAppStrings("en");

/** Every layer the lobby can show, by the element a player sees. */
const LAYERS = {
  settings: ".settingsDialog",
  rules: ".rulesDialog",
  leaderboard: ".leaderboardDialog",
  tasks: ".dailyDialog",
  store: ".storeDialog",
  slots: ".slotsDialog",
  auth: ".authDialog",
  news: ".whatsNewDialog",
  cup: ".cupArena:not(.bossArena)",
  boss: ".bossArena"
} as const;
type Layer = keyof typeof LAYERS;

function shownLayers(): Layer[] {
  return (Object.keys(LAYERS) as Layer[]).filter((layer) => document.querySelector(LAYERS[layer]) !== null);
}

const WEEKLY_TASKS = {
  serverWeek: "2026-W51",
  secondsUntilReset: 100_000,
  anyClaimable: false,
  tasks: [
    {
      id: "sp_win_epic_30",
      kind: "sp_win",
      difficulty: "epic",
      variant: "weekly_bosses",
      exactRounds: 30,
      threshold: 1,
      rewardCoins: 1,
      hasPlayButton: true,
      progress: 0,
      claimed: false,
      claimable: false
    }
  ]
};

function weeklyAnswer() {
  const tasks = WEEKLY_TASKS.tasks.map((task) => ({ ...task, progress: bossClaimable ? 1 : 0, claimable: bossClaimable }));
  return { ...WEEKLY_TASKS, tasks, anyClaimable: weeklyClaimable || bossClaimable };
}

/** The same functions at every render, as the real hook's are. */
const accountToken = () => "token-1";
const noToken = () => undefined;

function authOf(status: "authenticated" | "anonymous", withUser = true): UseAuthUser {
  const user = status === "authenticated" && withUser ? { id: "u1", username: "Tester", avatar: "a1", avatarVersion: 0 } : null;
  return {
    status,
    user,
    stats: null,
    rankBadge: null,
    balance: status === "authenticated" ? 1000 : null,
    language: null,
    token: status === "authenticated" ? "token-1" : null,
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    refresh: vi.fn(),
    applyBalance: vi.fn(),
    setLanguage: vi.fn(),
    getToken: status === "authenticated" ? accountToken : noToken
  } as unknown as UseAuthUser;
}

const NOW = Date.parse("2026-12-16T12:00:00Z");

function cupOf(input: ViewInput | null): UseCup {
  return {
    data: input !== null ? { status: "ready", cup: cupModel(viewOf(input)), stale: null } : { status: "absent" },
    pending: null,
    serverNow: () => NOW,
    refresh: vi.fn(),
    send: vi.fn(),
    live: null
  } as unknown as UseCup;
}

interface Setup {
  readonly status?: "authenticated" | "anonymous";
  /** False: a session whose account has not arrived yet. */
  readonly withUser?: boolean;
  /** The cup the server has; none without. */
  readonly cup?: ViewInput | null;
}

const playWeeklyBoss = vi.fn();
/** Whether the server says a weekly reward waits to be claimed. */
let weeklyClaimable = false;
/** Whether that reward is a boss's. */
let bossClaimable = false;
/** The newest version with release notes, on a server where the account has seen 8.4; none: no answer. */
let newestNotes: string | null = null;
const localeChange = vi.fn();
const difficultyChange = vi.fn();

function Lobby({ status = "authenticated", withUser = true, cup = null }: Setup) {
  const audio = useAudioSettings();
  const cupArena = useCupArena();
  const auth = authOf(status, withUser);
  return (
    <LobbyScreen
      audio={audio}
      labels={t}
      locale="en"
      auth={auth}
      store={usePlayerStore(auth)}
      cup={cupOf(cup)}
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
      onDifficultyChange={difficultyChange}
      onStartSinglePlayer={vi.fn()}
      onStartMultiplayer={vi.fn()}
      onPlayWeeklyBoss={playWeeklyBoss}
      onLocaleChange={localeChange}
    />
  );
}

function topBarButton(name: string): HTMLElement {
  const bar = document.querySelector<HTMLElement>(".lobbyTopBar");
  if (bar === null) throw new Error("no top bar");
  const button = Array.from(bar.querySelectorAll<HTMLElement>("button")).find(
    (candidate) => candidate.getAttribute("aria-label") === name
  );
  if (button === undefined) throw new Error(`no top-bar button ${name}`);
  return button;
}

function click(element: Element): void {
  act(() => {
    fireEvent.click(element);
  });
}

function escape(): void {
  act(() => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.__dominoInstallPromptEvent = {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome: "dismissed" })
  } as unknown as NonNullable<Window["__dominoInstallPromptEvent"]>;
  // A desktop window that asks for no motion: a closed dialog leaves at once.
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined
      }) as unknown as MediaQueryList
  );
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (newestNotes !== null && url.includes("/update/releases")) {
        return Promise.resolve(Response.json({ hasMore: false, releases: [{ version: newestNotes, appliedAt: 1, hourKnown: true }] }));
      }
      if (newestNotes !== null && url.includes("/update/notes")) {
        const sections = { new: ["Something new."], fixes: [], changes: [] };
        return Promise.resolve(Response.json({ lang: "en", hasMore: false, notes: [{ version: newestNotes, appliedAt: 1, appliedWith: null, sections }] }));
      }
      if (newestNotes !== null && url.includes("/update/seen")) return Promise.resolve(Response.json({ version: "8.4" }));
      return String(url).endsWith("/weekly/tasks")
        ? Promise.resolve(new Response(JSON.stringify(weeklyAnswer()), { status: 200, headers: { "Content-Type": "application/json" } }))
        : new Promise<Response>(() => undefined);
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  playWeeklyBoss.mockReset();
  weeklyClaimable = false;
  bossClaimable = false;
  newestNotes = null;
  localeChange.mockReset();
  difficultyChange.mockReset();
  window.__dominoInstallPromptEvent = undefined;
});

describe("the lobby's layers", () => {
  it("shows no layer, and the install offer, when it opens", () => {
    render(<Lobby />);
    expect(shownLayers()).toEqual([]);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).not.toBeNull();
  });

  const buttons: ReadonlyArray<readonly [Layer, string]> = [
    ["settings", t.settings],
    ["rules", t.rules],
    ["leaderboard", t.leaderboard],
    ["tasks", t.tasks],
    ["store", t.store],
    ["slots", t.slots],
    ["news", "What's new"]
  ];

  it.each(buttons)("opens %s from its top-bar button, hides the install offer, and closes it on Escape", (layer, name) => {
    render(<Lobby />);
    click(topBarButton(name));
    expect(shownLayers()).toEqual([layer]);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    escape();
    expect(shownLayers()).toEqual([]);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).not.toBeNull();
  });

  it("opens the login from its top-bar button for a guest, and closes it on Escape", () => {
    render(<Lobby status="anonymous" />);
    click(topBarButton(t.logIn));
    expect(shownLayers()).toEqual(["auth"]);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    escape();
    expect(shownLayers()).toEqual([]);
  });

  it("offers a guest neither tasks nor slots", () => {
    render(<Lobby status="anonymous" />);
    expect(() => topBarButton(t.tasks)).toThrow();
    expect(() => topBarButton(t.slots)).toThrow();
  });

  it("closes the slots when the session ends while they are open", () => {
    const view = render(<Lobby />);
    click(topBarButton(t.slots));
    expect(shownLayers()).toEqual(["slots"]);
    view.rerender(<Lobby status="anonymous" />);
    expect(shownLayers()).toEqual([]);
  });

  it("swaps the store for the login when a guest tries to buy", () => {
    render(<Lobby status="anonymous" />);
    click(topBarButton(t.store));
    expect(shownLayers()).toEqual(["store"]);
    click(screen.getByRole("button", { name: "Create a free account to buy" }));
    expect(shownLayers()).toEqual(["auth"]);
  });

  it("swaps the profile for the store, at its themes, from the link under the player's own", () => {
    render(<Lobby />);
    click(screen.getByRole("button", { name: t.profile }));
    click(screen.getByRole("tab", { name: t.personalization }));
    click(screen.getByRole("button", { name: "More in the Store" }));
    expect(shownLayers()).toEqual(["store"]);
    expect(screen.getByRole("tab", { name: "Table" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Themes" }).getAttribute("aria-selected")).toBe("true");
  });

  it("closes the tasks and opens the Boss Arena from the bosses' row, where Play starts their room", async () => {
    render(<Lobby />);
    await settle();
    click(topBarButton(t.tasks));
    await settle();
    const dialog = document.querySelector<HTMLElement>(LAYERS.tasks);
    if (dialog === null) throw new Error("no tasks dialog");
    click(within(dialog).getByRole("button", { name: t.weeklyTab }));
    expect(within(dialog).queryByRole("button", { name: t.weeklyPlay })).toBeNull();
    click(within(dialog).getByRole("button", { name: "Open" }));
    expect(shownLayers()).toEqual(["boss"]);
    const arena = document.querySelector<HTMLElement>(LAYERS.boss);
    if (arena === null) throw new Error("no arena");
    expect(arena.contains(document.activeElement)).toBe(true);
    click(within(arena).getByRole("button", { name: t.weeklyPlay }));
    expect(playWeeklyBoss).toHaveBeenCalledWith(30);
  });
});

describe("the settings dialog", () => {
  function settings(): HTMLElement {
    click(topBarButton(t.settings));
    const dialog = document.querySelector<HTMLElement>(LAYERS.settings);
    if (dialog === null) throw new Error("no settings dialog");
    return dialog;
  }

  it("hands a newly picked language to the shell, and not the one already shown", () => {
    render(<Lobby />);
    const select = within(settings()).getByRole("combobox", { name: t.language });
    act(() => {
      fireEvent.change(select, { target: { value: "en" } });
    });
    expect(localeChange).not.toHaveBeenCalled();
    act(() => {
      fireEvent.change(select, { target: { value: "lv" } });
    });
    expect(localeChange).toHaveBeenCalledWith("lv");
  });

  it("hands a newly picked bot difficulty to the shell, and not the one already chosen", () => {
    render(<Lobby />);
    const dialog = settings();
    click(within(dialog).getByRole("button", { name: new RegExp(t.difficultyMedium) }));
    expect(difficultyChange).not.toHaveBeenCalled();
    click(within(dialog).getByRole("button", { name: new RegExp(t.difficultyEpic) }));
    expect(difficultyChange).toHaveBeenCalledWith("epic");
  });

  it("shows the About page from its tab", () => {
    render(<Lobby />);
    const dialog = settings();
    click(within(dialog).getByRole("button", { name: t.about }));
    expect(within(dialog).getByText(t.versionLabel)).toBeTruthy();
  });
});

describe("what's new", () => {
  /** The lobby in a shell that keeps the way to "What's new" the lobby offers. */
  function offering() {
    const offered: { open: (() => void) | null } = { open: null };
    render(
      <WhatsNewContext.Provider value={(open) => (offered.open = open)}>
        <Lobby />
      </WhatsNewContext.Provider>
    );
    return offered;
  }

  it("is the button before the settings, for a guest too", () => {
    for (const status of ["authenticated", "anonymous"] as const) {
      render(<Lobby status={status} />);
      const names = Array.from(document.querySelectorAll(".lobbyTopBar button"), (button) => button.getAttribute("aria-label"));
      expect(names.slice(-2)).toEqual(["What's new", t.settings]);
      cleanup();
    }
  });

  it("has a dot that is said aloud too, until the dialog opens", async () => {
    newestNotes = "8.5";
    render(<Lobby />);
    await settle();
    const button = topBarButton("What's new: you have not read the latest yet");
    expect(button.dataset.unread).toBe("true");
    click(button);
    expect(topBarButton("What's new").dataset.unread).toBeUndefined();
    await settle();
    expect(document.querySelector(LAYERS.news)?.textContent).toContain("Something new.");
  });

  it("has no dot when the newest was seen", async () => {
    newestNotes = "8.4";
    render(<Lobby />);
    await settle();
    expect(topBarButton("What's new").dataset.unread).toBeUndefined();
  });

  it("opens from the version in Settings -> About, in the settings' place, and gives the focus to its button after", () => {
    render(<Lobby />);
    click(topBarButton(t.settings));
    click(screen.getByRole("button", { name: t.about }));
    const row = screen.getByText(t.versionLabel).parentElement as HTMLElement;
    click(within(row).getByRole("button", { name: /What's new/u }));
    expect(shownLayers()).toEqual(["news"]);
    escape();
    expect(shownLayers()).toEqual([]);
    expect(document.activeElement).toBe(topBarButton("What's new"));
  });

  it("is offered to the update's bar only while no dialog is open", () => {
    const offered = offering();
    click(topBarButton(t.settings));
    expect(offered.open).toBeNull();
    escape();
    act(() => offered.open?.());
    expect(shownLayers()).toEqual(["news"]);
    expect(offered.open).toBeNull();
    cleanup();
    expect(offered.open).toBeNull();
  });
});

describe("the wheel's branches", () => {
  it("draws no branch, and a bare compact logo, while there is no cup", () => {
    render(<Lobby />);
    expect(document.querySelectorAll("[data-cup-branch]")).toHaveLength(0);
    expect(document.querySelector(".cupCompactHub")).toBeNull();
    expect(document.querySelector(".compactLobbyPanel > .compactLobbyLogo")).not.toBeNull();
  });

  it("draws the same cup branch on the wheel and on the compact panel", () => {
    render(<Lobby cup={{}} />);
    const onWheel = document.querySelectorAll<HTMLElement>(".modeWheel [data-cup-branch]");
    const onPanel = document.querySelectorAll<HTMLElement>(".compactLobbyPanel .cupCompactHub [data-cup-branch]");
    expect(onWheel).toHaveLength(1);
    expect(onPanel).toHaveLength(1);
    expect(onWheel[0]?.className).toBe("cupBranch cupBranchWheel");
    expect(onPanel[0]?.className).toBe("cupBranch cupBranchCompact");
    expect(onWheel[0]?.getAttribute("aria-label")).toBe(onPanel[0]?.getAttribute("aria-label"));
    expect(onWheel[0]?.getAttribute("aria-label")).toMatch(/\S/);
    expect(document.querySelectorAll(".modeWheel .cupBranchArt")).toHaveLength(1);
    expect(document.querySelector(".compactLobbyPanel .cupCompactHub > .compactLobbyLogo")).not.toBeNull();
  });

  it.each([".modeWheel", ".compactLobbyPanel"])("opens the cup's layer from the branch in %s and closes it from its dock", (where) => {
    render(<Lobby cup={{}} />);
    const branch = document.querySelector(`${where} [data-cup-branch]`);
    if (branch === null) throw new Error("no branch");
    click(branch);
    expect(shownLayers()).toEqual(["cup"]);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    const dock = document.querySelector(".cupDock");
    if (dock === null) throw new Error("no dock");
    click(dock);
    expect(shownLayers()).toEqual([]);
  });
});

describe("the lobby around its layers", () => {
  it("offers the wheel's and the compact panel's buttons enabled", () => {
    render(<Lobby />);
    const modes = Array.from(document.querySelectorAll<HTMLButtonElement>(".modeWheel button, .compactLobbyPanel button"));
    expect(modes.length).toBeGreaterThan(4);
    expect(modes.filter((button) => button.disabled)).toEqual([]);
  });

  it("makes the tasks button pulse when a weekly reward waits, and only then", async () => {
    render(<Lobby />);
    await settle();
    expect(topBarButton(t.tasks).className).not.toContain("dailyPulse");
    expect(topBarButton(t.tasks).hasAttribute("data-claimable")).toBe(false);
    cleanup();
    weeklyClaimable = true;
    render(<Lobby />);
    await settle();
    expect(topBarButton(t.tasks).className).toContain("dailyPulse");
    expect(topBarButton(t.tasks).getAttribute("data-claimable")).toBe("true");
  });
});

describe("the cup's layer over the lobby", () => {
  function openCup(): void {
    const branch = document.querySelector(".modeWheel [data-cup-branch]");
    if (branch === null) throw new Error("no branch");
    click(branch);
  }
  const shell = (): HTMLElement | null => document.querySelector("main.lobbyShell");

  it("marks the page while the layer is open, keeping no scrollbar room where the page had none", () => {
    render(<Lobby cup={{}} />);
    const width = vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(window.innerWidth);
    expect(shell()?.hasAttribute("data-cup-open")).toBe(false);
    openCup();
    expect(shell()?.getAttribute("data-cup-open")).toBe("plain");
    click(document.querySelector(".cupDock") as Element);
    expect(shell()?.hasAttribute("data-cup-open")).toBe(false);
    width.mockRestore();
  });

  it("keeps the scrollbar's room where the page had a scrollbar", () => {
    render(<Lobby cup={{}} />);
    const width = vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(window.innerWidth - 15);
    openCup();
    expect(shell()?.getAttribute("data-cup-open")).toBe("gutter");
    width.mockRestore();
  });

  it("gives focus back to the branch it was opened from, without scrolling, and not before", () => {
    const rects = vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    render(<Lobby cup={{}} />);
    expect(focus).not.toHaveBeenCalled();
    openCup();
    click(document.querySelector(".cupDock") as Element);
    const branch = document.querySelector(".modeWheel [data-cup-branch]");
    expect(document.activeElement).toBe(branch);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
    rects.mockRestore();
  });

  it("closes quietly when no branch is drawn to take the focus back", () => {
    const rects = vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", onError);
    render(<Lobby cup={{}} />);
    openCup();
    click(document.querySelector(".cupDock") as Element);
    window.removeEventListener("error", onError);
    rects.mockRestore();
    expect(document.querySelector(".cupArena")).toBeNull();
    expect(errors).toEqual([]);
  });

  it("shows a signed-in player's own picture in the layer, and none for a guest or an account not yet arrived", () => {
    render(<Lobby cup={{}} />);
    openCup();
    expect(document.querySelector(".cupYou .cupAvatar[data-own]")).not.toBeNull();
    cleanup();
    window.history.replaceState(null, "", "/");
    render(<Lobby cup={{ guest: true }} status="anonymous" />);
    openCup();
    expect(document.querySelector(".cupArena")).not.toBeNull();
    expect(document.querySelector(".cupYou .cupAvatar[data-own]")).toBeNull();
    cleanup();
    window.history.replaceState(null, "", "/");
    render(<Lobby cup={{}} withUser={false} />);
    openCup();
    expect(document.querySelector(".cupArena")).not.toBeNull();
    expect(document.querySelector(".cupYou .cupAvatar[data-own]")).toBeNull();
  });
});

describe("a dialog over the cup's layer", () => {
  function openCup(): void {
    const branch = document.querySelector(".modeWheel [data-cup-branch]");
    if (branch === null) throw new Error("no branch");
    click(branch);
  }

  it("keeps the layer under the store it leads an account short of coins to, and Escape closes the store first", () => {
    render(<Lobby cup={{ balance: 5_000 }} />);
    openCup();
    click(screen.getByRole("button", { name: "Open the store" }));
    expect(shownLayers().sort()).toEqual(["cup", "store"]);
    escape();
    expect(shownLayers()).toEqual(["cup"]);
  });

  it("keeps the layer under the login it offers a guest, and Escape closes the login first", () => {
    render(<Lobby cup={{ guest: true }} status="anonymous" />);
    openCup();
    click(screen.getByRole("button", { name: "Log in to register" }));
    expect(shownLayers().sort()).toEqual(["auth", "cup"]);
    escape();
    expect(shownLayers()).toEqual(["cup"]);
  });
});

describe("the Boss Arena's branch and layer", () => {
  const PLACES = [".modeWheel", ".compactLobbyPanel"] as const;
  const branch = (place: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(`${place} [data-boss-branch]`);
    if (found === null) throw new Error(`no arena in ${place}`);
    return found;
  };
  const shell = (): HTMLElement | null => document.querySelector("main.lobbyShell");

  it.each(["authenticated", "anonymous"] as const)("stands by its name on the wheel and on a phone, with the cup and without, for one who is %s", (status) => {
    for (const cup of [null, {}]) {
      render(<Lobby cup={cup} status={status} />);
      for (const place of PLACES) {
        expect(document.querySelectorAll(`${place} [data-boss-branch]`)).toHaveLength(1);
        expect(branch(place).textContent).toBe("Boss Arena");
      }
      cleanup();
    }
  });

  it("is a button under Multiplayer on a phone, not a third plate beside the logo", () => {
    render(<Lobby cup={{}} />);
    expect(document.querySelector(".cupCompactHub [data-boss-branch]")).toBeNull();
    expect(document.querySelector(".compactMultiplayerButton")?.nextElementSibling).toBe(branch(".compactLobbyPanel"));
  });

  it.each(PLACES)("opens the arena from %s over a lobby that can not be reached, and closes it from the wheel", (place) => {
    render(<Lobby />);
    click(branch(place));
    expect(shownLayers()).toEqual(["boss"]);
    expect(window.location.hash).toBe("#boss-arena");
    expect(shell()?.hasAttribute("data-cup-open")).toBe(true);
    expect(document.querySelector(".lobbyContent")?.hasAttribute("inert")).toBe(true);
    expect(document.querySelector(".lobbyAbout")?.hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    click(document.querySelector(".cupDock") as Element);
    expect(shownLayers()).toEqual([]);
    expect(shell()?.hasAttribute("data-cup-open")).toBe(false);
  });

  it("gives the focus back to its branch, not to the cup's", () => {
    const rects = vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    render(<Lobby cup={{}} />);
    click(branch(".modeWheel"));
    escape();
    expect(document.activeElement).toBe(branch(".modeWheel"));
    rects.mockRestore();
  });

  it("asks for the tasks again as it opens: a reward may have been claimed in another tab", async () => {
    render(<Lobby />);
    await settle();
    const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/weekly/tasks")).length;
    const before = asked();
    click(branch(".modeWheel"));
    await settle();
    expect(asked()).toBe(before + 1);
  });

  it("is marked while a boss's reward waits, and only then, and says so aloud", async () => {
    weeklyClaimable = true;
    render(<Lobby />);
    await settle();
    for (const place of PLACES) {
      expect(branch(place).hasAttribute("data-dot")).toBe(false);
      expect(branch(place).getAttribute("aria-label")).toBe("Boss Arena");
    }
    cleanup();
    weeklyClaimable = false;
    bossClaimable = true;
    render(<Lobby />);
    await settle();
    for (const place of PLACES) {
      expect(branch(place).hasAttribute("data-dot")).toBe(true);
      expect(branch(place).getAttribute("aria-label")).toBe("Boss Arena: Claim");
    }
    expect(topBarButton(t.tasks).className).toContain("dailyPulse");
  });

  it("loads no boss's portrait before the arena is open", () => {
    render(<Lobby cup={{}} />);
    const portraits = () => [...document.querySelectorAll("img")].filter((image) => /boss\/(?:architect|warden|raider)/u.test(image.src)).length;
    expect(portraits()).toBe(0);
    click(branch(".modeWheel"));
    expect(portraits()).toBe(3);
  });

  it("leads a guest from the arena to the login, over it", () => {
    render(<Lobby status="anonymous" />);
    click(branch(".modeWheel"));
    click(screen.getByRole("button", { name: "Sign in to earn these coins" }));
    expect(shownLayers()).toEqual(["auth", "boss"]);
    escape();
    expect(shownLayers()).toEqual(["boss"]);
  });
});
