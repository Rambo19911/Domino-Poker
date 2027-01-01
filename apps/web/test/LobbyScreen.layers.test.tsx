// @vitest-environment happy-dom
import { social, type DailyRewards, type TreeView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { LobbyScreen } from "../components/LobbyScreen";
import { cupModel } from "../lib/cup/model";
import { useCupArena } from "../lib/cup/useCupArena";
import type { UseCup } from "../lib/cup/useCup";
import { getAppStrings } from "../lib/i18n";
import { dailyTexts } from "../lib/daily/texts";
import { friendTexts } from "../lib/friends/texts";
import { SwitchBoard } from "../lib/switches/SwitchBoard";
import { SwitchesContext } from "../lib/switches/useSwitches";
import { usePlayerStore } from "../lib/store/usePlayerStore";
import { useAudioSettings } from "../lib/useAudioSettings";
import type { UseAuthUser } from "../lib/auth/useAuthUser";
import { WhatsNewContext } from "../lib/update/UpdateContext";
import { useBossArena } from "../lib/boss/useBossArena";
import { PYRAMID_HASH, PYRAMID_MARKS } from "../lib/pyramid/brand";
import type { PyramidToday } from "../lib/pyramid/usePyramidDay";
import { takeAfterAuth } from "../lib/auth/afterAuth";
import { LEAGUE_HASH, LEAGUE_MARKS } from "../lib/league/brand";
import { useLayerAddress } from "../lib/shell/useLayerAddress";
import { SocialLineProvider } from "../lib/social/SocialLineProvider";
// The words of what waits come once it does, and the first test would not wait for the file to be read.
import "../lib/teams/newsTexts";
import { useTeamsAddress } from "../lib/teams/teamLink";
import { bossTickets } from "./boss/tickets";
import { viewOf, type ViewInput } from "./cup/views";
import { StubSocket, stubSockets } from "./live/stubSocket";
import { keyOf } from "./publicKey";
import { ACCEPTED } from "./auth/authDialogProps";
import { groupOf, myLeague } from "./league/answers";
import { asMember, toJoin } from "./teams/answers";

/**
 * Pins the lobby's layers as a player meets them: each top-bar button opens its
 * dialog and the dialog closes again; the cup's branch on the wheel and on the
 * compact panel open the cup's layer; a dialog opened from the cup's layer lies
 * over it and closes first. The Boss Arena and the Daily Pyramid are branches
 * and layers of their own; Teams has a layer that grows from the team's crest.
 */

const t = getAppStrings("en");
const DAILY = dailyTexts("en")("dailyTitle");

/** Every layer the lobby can show, by the element a player sees. */
const LAYERS = {
  settings: ".settingsDialog",
  rules: ".rulesDialog",
  leaderboard: ".leaderboardDialog",
  tasks: ".dailyWindow",
  store: ".storeDialog",
  slots: ".slotsDialog",
  auth: ".authDialog",
  news: ".whatsNewDialog",
  cup: ".cupArena:not(.bossArena, .pyramidLayer, .teamsLayer)",
  boss: ".bossArena",
  pyramid: ".pyramidLayer",
  teams: ".teamsLayer",
  league: ".leagueDialog"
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
const refreshAccount = vi.fn();
const accountToken = () => "token-1";
const noToken = () => undefined;

const register = vi.fn();

function authOf(status: UseAuthUser["status"], withUser = true): UseAuthUser {
  const user = status === "authenticated" && withUser ? { id: "u1", username: "Tester", avatar: "a1", avatarVersion: 0 } : null;
  return {
    status,
    user,
    stats: null,
    rankBadge: null,
    balance: status === "authenticated" ? coins : null,
    language: null,
    token: status === "authenticated" ? "token-1" : null,
    register,
    login: vi.fn(),
    logout: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    refresh: refreshAccount,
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
  readonly status?: UseAuthUser["status"];
  /** False: a session whose account has not arrived yet. */
  readonly withUser?: boolean;
  /** The cup the server has; none without. */
  readonly cup?: ViewInput | null;
  /** The shell offers the Daily Pyramid. */
  readonly pyramid?: boolean;
  /** A cup table that stood in the lobby's place is over: the shell opens the cup, as `useCupStack` does. */
  readonly afterCupTable?: boolean;
}

/** The day's pyramid before the server has answered. */
const TODAY: PyramidToday = { data: { status: "loading" }, serverNow: () => NOW, refresh: async () => undefined };

const playWeeklyBoss = vi.fn();
const playLeague = vi.fn();
/** Whether the server says a weekly reward waits to be claimed. */
let weeklyClaimable = false;
/** Whether that reward is a boss's. */
let bossClaimable = false;
/** The newest version with release notes, on a server where the account has seen 8.4; none: no answer. */
let newestNotes: string | null = null;
/** What the server says of the day's spins and of the tree; none: no answer. */
let rewards: DailyRewards | null = null;
/** The account's coins as the page knows them. */
let coins = 1000;
const localeChange = vi.fn();
const difficultyChange = vi.fn();

function Lobby({ status = "authenticated", withUser = true, cup = null, pyramid = false, afterCupTable = false }: Setup) {
  const audio = useAudioSettings();
  const cupArena = useCupArena();
  const layer = useLayerAddress(PYRAMID_HASH, PYRAMID_MARKS);
  const teams = useTeamsAddress();
  const league = useLayerAddress(LEAGUE_HASH, LEAGUE_MARKS);
  const auth = authOf(status, withUser);
  const enterCup = cupArena.enter;
  useEffect(() => {
    if (afterCupTable) enterCup();
  }, [afterCupTable, enterCup]);
  return (
    <LobbyScreen
      key={afterCupTable ? "after" : "before"}
      audio={audio}
      labels={t}
      locale="en"
      auth={auth}
      store={usePlayerStore(auth)}
      cup={cupOf(cup)}
      cupArena={cupArena}
      bossArena={useBossArena()}
      bossTickets={bossTickets()}
      {...(pyramid ? { pyramid: { open: layer.open, onOpen: layer.enter, onClose: layer.leave, day: TODAY } } : {})}
      teams={{ open: teams.open, invite: teams.invite, onOpen: teams.enter, onClose: teams.leave }}
      league={{ open: league.open, onClose: league.leave, onPlay: playLeague }}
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
      if (rewards !== null && url.endsWith("/daily/rewards")) return Promise.resolve(Response.json(rewards));
      if (url.endsWith("/league/me")) return Promise.resolve(Response.json(myLeague()));
      if (url.endsWith("/league/group")) return Promise.resolve(Response.json(groupOf(23)));
      if (url.endsWith("/teams/mine")) return Promise.resolve(Response.json(asMember()));
      if (url.endsWith("/teams/by-invite/K7QM2X")) return Promise.resolve(Response.json({ team: toJoin("Foxes") }));
      if (url.endsWith("/daily/tree/grow")) return Promise.resolve(Response.json({ error: "insufficient_coins" }, { status: 409 }));
      return String(url).endsWith("/weekly/tasks")
        ? Promise.resolve(new Response(JSON.stringify(weeklyAnswer()), { status: 200, headers: { "Content-Type": "application/json" } }))
        : new Promise<Response>(() => undefined);
    })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  playWeeklyBoss.mockReset();
  playLeague.mockReset();
  weeklyClaimable = false;
  bossClaimable = false;
  newestNotes = null;
  rewards = null;
  coins = 1000;
  refreshAccount.mockReset();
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
    ["tasks", DAILY],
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
    expect(() => topBarButton(DAILY)).toThrow();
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
    click(topBarButton(DAILY));
    await settle();
    const dialog = document.querySelector<HTMLElement>(LAYERS.tasks);
    if (dialog === null) throw new Error("no tasks dialog");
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

describe("the way to one's friends", () => {
  const [ANNA, BEN, CARL] = [keyOf("anna"), keyOf("ben"), keyOf("carl")];
  const online = (u: typeof ANNA, friend = true): social.PersonState => ({ u, friend, online: true, place: null });
  const state = (people: readonly social.PersonState[], friends = 0) => ({ type: "SOCIAL_STATE", now: 1, online: people, unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends } });
  const tell = (frame: object): void => act(() => void StubSocket.last.emit(frame));

  /** The first button of the bar, and a phone's last plate. */
  const buttons = (): readonly HTMLButtonElement[] => [".lobbyTopBar > .lobbyFriendsButton", ".lobbyPlates > button:last-child"].map((selector) => document.querySelector<HTMLButtonElement>(selector)!);
  /** What each of the two is called, the number on it, and whether it has a dot. */
  const shown = () => buttons().map((button) => [button.getAttribute("aria-label"), button.querySelector(".friendsOnline")?.textContent ?? "no number", button.hasAttribute("data-dot") ? "a dot" : "no dot"]);
  const both = (...said: readonly string[]) => [said, said];
  const isThere = () => vi.waitFor(() => expect(buttons().map(({ disabled, className }) => [disabled, /lobbyFriends/u.test(className)])).toEqual([[false, true], [false, true]]));

  async function open(setup: Setup = {}) {
    stubSockets();
    const page = render(
      <SocialLineProvider token={setup.status === "anonymous" ? null : "token-1"}>
        <Lobby {...setup} />
      </SocialLineProvider>
    );
    await isThere();
    return page;
  }

  it("is a place alone until it is known who looks", async () => {
    render(<Lobby status="loading" />);
    await settle();
    expect(buttons().map(({ disabled }) => disabled)).toEqual([true, true]);
    click(buttons()[0]!);
    expect(shownLayers()).toEqual([]);
  });

  it("is there for a guest, who is asked to register and told why", async () => {
    await open({ status: "anonymous" });
    expect(shown()).toEqual(both("Friends and letters", "no number", "no dot"));
    // Under a phone's plate there is one row for a name.
    expect([buttons()[0]!.title, buttons()[1]!.textContent]).toEqual(["Friends and letters", "Friends"]);
    for (const button of buttons()) {
      click(button);
      expect(shownLayers()).toEqual(["auth"]);
      expect(screen.getByRole("tab", { name: t.register }).getAttribute("aria-selected")).toBe("true");
      expect(screen.queryByText(friendTexts("en")("reasonFriends"))).not.toBeNull();
      escape();
    }
  });

  it("is not a way to sign in for who has an account", async () => {
    await open();
    for (const button of buttons()) click(button);
    expect(shownLayers()).toEqual([]);
  });

  it("has a dot while a friend calls to their table, and says who", async () => {
    await open();
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA)]));
    const call = { type: "SOCIAL_CALL", player: { u: ANNA, name: "Anna", avatar: "avatar-01" }, code: "ABCD2345" };
    tell(call);
    expect(shown()).toEqual(both("Friends and letters, Anna calls you to a table, 1 online", "1", "a dot"));
    tell({ ...call, over: true });
    expect(shown()).toEqual(both("Friends and letters, 1 online", "1", "no dot"));
  });

  it("says how many friends are online, team mates left out, and nothing while that is nobody or not known", async () => {
    await open();
    expect(shown(), "before the server's first word").toEqual(both("Friends and letters", "no number", "no dot"));
    act(() => void StubSocket.last.up());
    tell(state([online(CARL, false)]));
    expect(shown()).toEqual(both("Friends and letters", "no number", "no dot"));
    tell({ type: "SOCIAL_PRESENCE", changes: [online(ANNA), online(BEN)] });
    expect(shown()).toEqual(both("Friends and letters, 2 online", "2", "no dot"));
    tell({ type: "SOCIAL_PRESENCE", changes: [{ u: ANNA, friend: true, online: false, seenAt: null }] });
    expect(shown()).toEqual(both("Friends and letters, 1 online", "1", "no dot"));
  });

  it("has a dot while somebody asks, said in the same name as the number", async () => {
    await open();
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA)], 1));
    expect(shown()).toEqual(both("Friends: somebody wants to be your friend, 1 online", "1", "a dot"));
    tell({ type: "SOCIAL_FRIEND", kind: "gone", player: { u: CARL, name: "Carl", avatar: "avatar-01" }, waiting: 0 });
    expect(shown()).toEqual(both("Friends and letters, 1 online", "1", "no dot"));
  });

  const letters = (count: number, requests = 0) => ({ ...state([]), unread: { letters: count, requests, team: 0, teamRequests: 0, friends: 0 } });

  it("has a dot while letters or strangers' requests wait, also those that came while the player was away, and says how many", async () => {
    await open();
    act(() => void StubSocket.last.up());
    tell(letters(2, 1));
    await vi.waitFor(() => expect(shown()).toEqual(both("Friends and letters, 3 new letters", "no number", "a dot")));
    tell({ ...letters(0, 1), online: [online(ANNA)] });
    expect(shown()).toEqual(both("Friends and letters, 1 new letter, 1 online", "1", "a dot"));
    tell(letters(0));
    expect(shown()).toEqual(both("Friends and letters", "no number", "no dot"));
    tell({ ...letters(1), unread: { ...letters(1).unread, friends: 1 } });
    expect(shown()).toEqual(both("Friends: somebody wants to be your friend, 1 new letter", "no number", "a dot"));
  });

  it("has no dot for letters while they are switched off, or before that is known; who asks to be a friend has one", async () => {
    const board = new SwitchBoard(async () => []);
    stubSockets();
    render(
      <SocialLineProvider token="token-1">
        <SwitchesContext.Provider value={board}>
          <Lobby />
        </SwitchesContext.Provider>
      </SocialLineProvider>
    );
    await isThere();
    act(() => void StubSocket.last.up());
    tell(letters(2, 1));
    expect(shown()).toEqual(both("Friends and letters", "no number", "no dot"));
    act(() => board.told(["letters"]));
    expect(shown()).toEqual(both("Friends and letters", "no number", "no dot"));
    act(() => board.told([]));
    await vi.waitFor(() => expect(shown()).toEqual(both("Friends and letters, 3 new letters", "no number", "a dot")));
    act(() => board.told(["letters"]));
    tell({ ...letters(1), unread: { ...letters(1).unread, friends: 1 } });
    expect(shown()).toEqual(both("Friends: somebody wants to be your friend", "no number", "a dot"));
  });

  it("stays without number and dot when the server ends the line, as it does when that part is switched off", async () => {
    await open();
    act(() => void StubSocket.last.up());
    tell(state([online(ANNA)], 1));
    act(() => StubSocket.last.end(social.FINAL_CLOSE_CODES.switchedOff));
    expect(shown()).toEqual(both("Friends and letters", "no number", "no dot"));
    expect(buttons().map(({ disabled }) => disabled)).toEqual([false, false]);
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
  const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/daily/rewards")).length;
  const tabs = () => screen.getAllByRole("tab").map(({ textContent }) => textContent);
  /** A day with no spin that waits, one hour before its end; without `tree` the server has none yet. */
  const dayWith = (tree?: TreeView): DailyRewards => ({
    serverDay: "20261225",
    secondsUntilReset: 3_600,
    wheel: { day: "20261225", earned: 0, used: 0, next: null, goldenDays: 0, goldenReady: 0 },
    ...(tree === undefined ? {} : { tree })
  });

  it("offers the wheel's and the compact panel's buttons enabled", () => {
    render(<Lobby />);
    const modes = Array.from(document.querySelectorAll<HTMLButtonElement>(".modeWheel button, .compactLobbyPanel button"));
    expect(modes.length).toBeGreaterThan(4);
    expect(modes.filter((button) => button.disabled)).toEqual([]);
  });

  it("does not let the tasks button pulse when a weekly reward waits: that has a parcel of its own", async () => {
    render(<Lobby />);
    await settle();
    expect(topBarButton(DAILY).className).not.toContain("dailyPulse");
    expect(topBarButton(DAILY).hasAttribute("data-claimable")).toBe(false);
    cleanup();
    weeklyClaimable = true;
    render(<Lobby />);
    await settle();
    expect(topBarButton(DAILY).className).not.toContain("dailyPulse");
    expect(topBarButton(DAILY).hasAttribute("data-claimable")).toBe(false);
  });

  it("asks what waits again each time the daily rewards open: a spin may have been made on another device", async () => {
    render(<Lobby />);
    await settle();
    const before = asked();
    click(topBarButton(DAILY));
    await settle();
    expect(asked()).toBe(before + 1);
    escape();
    expect(shownLayers()).toEqual([]);
    click(topBarButton(DAILY));
    await settle();
    expect(asked()).toBe(before + 2);
  });

  it("has the tree beside the wheel once the server tells of it, and with only fruit waiting the button pulses and the window opens on it", async () => {
    // On a busy computer a second goes by before the window opens.
    vi.useFakeTimers({ toFake: ["Date"] });
    rewards = dayWith();
    const view = render(<Lobby />);
    await settle();
    expect(topBarButton(DAILY).className).not.toContain("dailyPulse");
    click(topBarButton(DAILY));
    expect(tabs()).toEqual(["Tasks", "Wheel"]);
    view.unmount();

    rewards = dayWith({ step: 2, playedDays: 8, waiting: [{ day: "20261224", coins: 3_000 }], playedToday: false });
    render(<Lobby />);
    await settle();
    expect(topBarButton(DAILY).className).toContain("dailyPulse");
    click(topBarButton(DAILY));
    expect(tabs()).toEqual(["Tasks", "Wheel", "Tree"]);
    expect(within(screen.getByRole("tabpanel", { name: "Tree" })).getByText("Collect 3,000")).toBeTruthy();
    expect(document.querySelector(".dailyFoot")?.textContent).toBe("A new day in 01:00:00");
  });

  it("asks for the tree and the coins again when a step is refused: they were spent on another device", async () => {
    rewards = dayWith({ step: 0, playedDays: 0, waiting: [], playedToday: false });
    coins = 100_000;
    render(<Lobby />);
    await settle();
    click(topBarButton(DAILY));
    await settle();
    click(screen.getByRole("tab", { name: "Tree" }));
    click(screen.getByText("Plant it for 100,000"));
    const before = asked();
    // The question takes no answer in its first moment.
    vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1_000);
    click(screen.getByRole("button", { name: "Grow" }));
    vi.mocked(performance.now).mockRestore();
    await settle();
    expect(within(screen.getByRole("tabpanel")).getByRole("status").textContent).toBe("Could not do that right now. Try again.");
    expect(asked()).toBe(before + 1);
    expect(refreshAccount).toHaveBeenCalledTimes(1);
  });
});

describe("the cup's layer over the lobby", () => {
  function openCup(): void {
    const branch = document.querySelector(".modeWheel [data-cup-branch]");
    if (branch === null) throw new Error("no branch");
    click(branch);
  }
  const shell = (): HTMLElement | null => document.querySelector("main.lobbyShell");

  it("marks the page while the layer is open", () => {
    render(<Lobby cup={{}} />);
    expect(shell()?.hasAttribute("data-cup-open")).toBe(false);
    openCup();
    expect(shell()?.hasAttribute("data-cup-open")).toBe(true);
    click(document.querySelector(".cupDock") as Element);
    expect(shell()?.hasAttribute("data-cup-open")).toBe(false);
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

  it("is a small plate in the row under Multiplayer on a phone, not a third plate beside the logo", () => {
    render(<Lobby cup={{}} />);
    expect(document.querySelector(".cupCompactHub [data-boss-branch]")).toBeNull();
    expect(document.querySelector(".compactMultiplayerButton")?.nextElementSibling?.className).toBe("lobbyPlates");
    const plates = document.querySelectorAll<HTMLElement>(".compactLobbyPanel > .lobbyPlates > .lobbyPlate:not(.lobbyFriendsPlate)");
    expect([...plates]).toEqual([branch(".compactLobbyPanel")]);
    click(branch(".lobbyPlates"));
    expect(shownLayers()).toEqual(["boss"]);
  });

  it.each(PLACES)("opens the arena from %s over a lobby that can not be reached, and closes it from the wheel", (place) => {
    render(<Lobby />);
    click(branch(place));
    expect(shownLayers()).toEqual(["boss"]);
    expect(window.location.hash).toBe("#boss-arena");
    expect(shell()?.hasAttribute("data-cup-open")).toBe(true);
    expect(document.querySelector(".lobbyContent")?.hasAttribute("inert")).toBe(true);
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
    expect(topBarButton(DAILY).className).not.toContain("dailyPulse");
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

describe("the Daily Pyramid's branch and layer", () => {
  const PLACES = [".modeWheel", ".compactLobbyPanel"] as const;
  const branch = (place: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(`${place} [data-pyramid-branch]`);
    if (found === null) throw new Error(`no pyramid in ${place}`);
    return found;
  };
  /** The system's Back, over an entry a layer added. */
  const backTo = (address: string): void =>
    act(() => {
      window.history.replaceState(null, "", address);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

  it.each(PLACES)("opens the layer from %s over a lobby that can not be reached; Back closes it, and the focus is on the circle again", (place) => {
    // Only the layout of this place is drawn, as in a browser.
    const rects = vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return (this.closest(PLACES.find((other) => other !== place)!) === null ? [{}] : []) as unknown as DOMRectList;
    });
    render(<Lobby pyramid cup={{}} />);
    click(branch(place));
    expect(shownLayers()).toEqual(["pyramid"]);
    expect(window.location.hash).toBe("#daily-pyramid");
    expect(document.querySelector(LAYERS.pyramid)?.contains(document.activeElement)).toBe(true);
    expect(document.querySelector(".lobbyContent")?.hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    backTo("/");
    expect(shownLayers()).toEqual([]);
    expect(document.activeElement).toBe(branch(place));
    rects.mockRestore();
  });

  it("is the first small plate of a phone's row, before the arena's", () => {
    render(<Lobby pyramid />);
    const plates = document.querySelectorAll<HTMLElement>(".compactLobbyPanel > .lobbyPlates > .lobbyPlate:not(.lobbyFriendsPlate)");
    expect([...plates].map((plate) => plate.textContent)).toEqual(["Daily Pyramid", "Boss Arena"]);
  });

  it("gives way to the Boss Arena, opened over it from the tasks", async () => {
    render(<Lobby pyramid />);
    await settle();
    click(branch(".modeWheel"));
    click(topBarButton(DAILY));
    await settle();
    const dialog = document.querySelector<HTMLElement>(LAYERS.tasks);
    if (dialog === null) throw new Error("no tasks dialog");
    click(within(dialog).getByRole("button", { name: "Open" }));
    expect(shownLayers()).toEqual(["boss"]);
  });

  it("gives way to the cup a player comes back to from its table, and is there again after it", () => {
    const view = render(<Lobby pyramid cup={{}} />);
    click(branch(".modeWheel"));
    view.rerender(<Lobby pyramid cup={{}} afterCupTable />);
    expect(shownLayers()).toEqual(["cup"]);
    expect(document.querySelector(LAYERS.cup)?.contains(document.activeElement)).toBe(true);
    backTo("/#daily-pyramid");
    expect(shownLayers()).toEqual(["pyramid"]);
  });

  it("is not the only one that gives way to it: the arena does too, and has the focus when it is there again", () => {
    const view = render(<Lobby cup={{}} />);
    click(document.querySelector<HTMLButtonElement>(".bossBranch")!);
    const arena = shownLayers();
    view.rerender(<Lobby cup={{}} afterCupTable />);
    expect(shownLayers()).toEqual(["cup"]);
    backTo("/#boss-arena");
    expect(shownLayers()).toEqual(arena);
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("the crest of one's team and the layer of Teams", () => {
  const PLACES = [".lobbyCrestRim", ".lobbyCrestPlate"] as const;
  const crest = (place: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(place)!;
  const layer = (): HTMLElement | null => document.querySelector<HTMLElement>(LAYERS.teams);
  const isLobbyReached = (): boolean => !document.querySelector(".lobbyContent")!.hasAttribute("inert");
  // How long its code takes to come the first time depends on how busy the computer is.
  beforeAll(() => import("../components/teams/TeamsLayer"), 60_000);
  /** The layer is code of its own, and comes a moment after it is asked for. */
  const comes = (): Promise<void> =>
    vi.waitFor(async () => {
      await settle();
      expect(layer()).not.toBeNull();
    });
  /** Only this one of the two crests is drawn, as in a browser. */
  const drawOnly = (place: string): void =>
    void vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return (PLACES.some((other) => other !== place && this.matches(other)) ? [] : [{}]) as unknown as DOMRectList;
    });
  afterEach(() => vi.restoreAllMocks());

  it.each(PLACES)("opens from %s over a lobby that can not be reached; Escape closes it, and the focus is on the crest again", async (place) => {
    drawOnly(place);
    render(<Lobby />);
    await vi.waitFor(() => expect(crest(place).disabled).toBe(false));
    click(crest(place));
    await comes();
    expect(shownLayers()).toEqual(["teams"]);
    expect(window.location.hash).toBe("#teams");
    expect(isLobbyReached()).toBe(false);
    // By this the style sheet hides the lobby's buttons: its own way out stands there.
    expect(layer()!.dataset.state).toBe("open");
    expect(layer()!.contains(document.activeElement)).toBe(true);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    escape();
    expect(shownLayers()).toEqual([]);
    expect(window.location.hash).toBe("");
    expect(isLobbyReached()).toBe(true);
    expect(document.activeElement).toBe(crest(place));
  });

  it("opens by its address", async () => {
    window.history.replaceState(null, "", "/#teams");
    render(<Lobby />);
    await comes();
    expect(shownLayers()).toEqual(["teams"]);
    expect(isLobbyReached()).toBe(false);
  });

  /** The window to register, and why it is there. */
  const asked = (): HTMLElement => {
    expect(screen.getByRole("tab", { name: t.register }).getAttribute("aria-selected")).toBe("true");
    return document.querySelector<HTMLElement>(LAYERS.auth)!;
  };

  it("asks a guest to register at the crest, says why, and knows the way after the page was loaded again", async () => {
    render(<Lobby status="anonymous" />);
    await vi.waitFor(() => expect(crest(PLACES[0]).disabled).toBe(false));
    await settle();
    click(crest(PLACES[0]));
    expect(shownLayers()).toEqual(["auth"]);
    expect(asked().textContent).toContain(friendTexts("en")("reasonTeam"));
    expect(takeAfterAuth()).toEqual({ to: "teams" });
    escape();
    expect(shownLayers()).toEqual([]);
  });

  it("is open for who has registered on the way to it", async () => {
    register.mockResolvedValue(ACCEPTED);
    render(<Lobby status="anonymous" />);
    await vi.waitFor(() => expect(crest(PLACES[0]).disabled).toBe(false));
    click(crest(PLACES[0]));
    fireEvent.submit(document.querySelector(`${LAYERS.auth} form`)!);
    await comes();
    expect(shownLayers()).toEqual(["teams"]);
    expect(window.location.hash).toBe("#teams");
  });

  it("shows a guest the team of a leader's link, asks them to register for it over the layer, and opens Teams with it for the new account", async () => {
    window.history.replaceState(null, "", "/#team=K7QM2X");
    const view = render(<Lobby status="anonymous" />);
    await comes();
    await settle();
    click(within(layer()!).getByRole("button", { name: t.register }));
    expect(shownLayers()).toEqual(["auth", "teams"]);
    expect(asked().textContent).toContain(friendTexts("en")("reasonTeamLink", { team: "Foxes" }));
    escape();
    expect(shownLayers(), "Escape closes the window alone").toEqual(["teams"]);
    view.rerender(<Lobby />);
    await settle();
    expect(window.location.hash).toBe("#team=K7QM2X");
    click(within(layer()!).getByRole("button", { name: t.close }));
    expect(window.location.hash).toBe("");
  });
});

describe("the league's window", () => {
  beforeAll(() => import("../components/league/LeagueLayer"), 60_000);
  const comes = (): Promise<void> =>
    vi.waitFor(async () => {
      await settle();
      expect(shownLayers()).toContain("league");
    });
  const asked = (): Promise<void> => vi.waitFor(() => expect(shownLayers()).toEqual(["auth"]));
  beforeEach(() => window.history.replaceState(null, "", "/#league"));

  it("opens by its address, as every dialog in front of the install offer, and closes with it", async () => {
    render(<Lobby />);
    await comes();
    expect(shownLayers()).toEqual(["league"]);
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).toBeNull();
    await vi.waitFor(() => expect(screen.getByText("Level 7")).toBeTruthy());
    click(screen.getByRole("button", { name: "Play today's 7 rounds" }));
    expect(playLeague).toHaveBeenCalledOnce();
    // A press on somebody's row shows who they are in its place, and it is there again after that.
    click(screen.getByRole("button", { name: /DoubleBlank/u }));
    expect(shownLayers()).toEqual([]);
    escape();
    expect(shownLayers()).toEqual(["league"]);
    escape();
    expect(shownLayers()).toEqual([]);
    expect(window.location.hash).toBe("");
    expect(screen.queryByRole("region", { name: t.installPromptTitle })).not.toBeNull();
  });

  it("asks a guest to register first, and is not there without an account", async () => {
    render(<Lobby status="anonymous" />);
    await asked();
    expect(document.querySelector(LAYERS.auth)!.textContent).toContain(friendTexts("en")("reasonLeague"));
    expect(screen.getByRole("tab", { name: t.register }).getAttribute("aria-selected")).toBe("true");
    escape();
    expect(shownLayers()).toEqual([]);
    expect(window.location.hash).toBe("");
  });

  it("is open for who has registered on the way to it", async () => {
    register.mockResolvedValue(ACCEPTED);
    const view = render(<Lobby status="anonymous" />);
    await asked();
    fireEvent.submit(document.querySelector(`${LAYERS.auth} form`)!);
    await settle();
    expect(shownLayers()).toEqual([]);
    view.rerender(<Lobby />);
    await comes();
    expect(shownLayers()).toEqual(["league"]);
  });
});
