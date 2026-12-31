// @vitest-environment happy-dom
import type { ReactNode } from "react";
import type { PublicKey } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { PyramidResults } from "../lib/pyramid/usePyramidDay";
import type { InviteLink } from "../lib/shell/useInviteLink";
import type { AudioSettings } from "../lib/useAudioSettings";

/**
 * Pins what the app shell does between its screens: which screen the same
 * state opens, what each screen is handed (language, bot difficulty, rounds,
 * the SP reward), where the shell keeps the player's choices, the account's
 * theme, and that coming back from a cup table lands in the cup's arena.
 *
 * The screens themselves are stand-ins that draw what the shell handed them
 * and offer the shell's callbacks as buttons: the shell is what is under test,
 * and the screens have tests of their own. Every outside call (auth, the SP
 * reward API, the store's owned items, the games' socket, the cup's tables) is
 * faked at its module. The social line is the real one, on a stand-in for the
 * browser's socket.
 */

interface FakeAuth {
  status: "loading" | "anonymous" | "authenticated";
  user: { id: string; publicKey?: string; username: string; avatar: string; avatarVersion: number } | null;
  stats: { wins: number; losses: number; gamesPlayed?: number } | null;
  language: string | null;
  token: string | null;
}

const fake = vi.hoisted(() => ({
  auth: {} as FakeAuth,
  refresh: vi.fn(),
  setLanguage: vi.fn(),
  register: vi.fn(),
  /** The same functions at every render, as the real hook's are. */
  applyBalance: vi.fn(),
  getToken: (): string | undefined => fake.auth.token ?? undefined,
  table: { kind: "none", shown: null as "seat" | "watch" | null, ownMatch: "none" },
  /** Who the cup's tables were last told is playing. */
  tableIdentity: undefined as string | null | undefined,
  spStart: vi.fn(),
  spComplete: vi.fn(),
  tickets: vi.fn(),
  startTicket: vi.fn(),
  askForMatch: vi.fn(),
  sendWaitingRecords: vi.fn(),
  finishTicket: vi.fn(),
  pyramidDay: vi.fn(),
  openPyramid: vi.fn(),
  finishPyramid: vi.fn(),
  /** What playing the pyramid threw at the layer. */
  playFailed: vi.fn(),
  /** How the pyramid's table comes from the network: `null` is at once. */
  pyramidCode: null as Promise<never> | Promise<void> | null,
  fetchOwned: vi.fn(),
  /** What is known of the cup; undefined: this build has none. */
  cup: undefined as object | undefined,
  /** What the server says the others see on the account. */
  look: {} as { readonly frame?: string },
  /** The parts of the game an admin has switched off. */
  switchedOff: [] as readonly string[],
  /** The build's Classic Domino switch (NEXT_PUBLIC_CLASSIC_MODE). */
  classic: false,
  /** The build's All Fives switch (NEXT_PUBLIC_CLASSIC_FIVES). */
  fives: false,
  /** The connection's link changes. */
  link: (_link: string): void => undefined,
  /** What the page sends of the league, what it hears on the games' line, and for whom that is held. */
  sendLeague: vi.fn(),
  leagueFrame: (_frame: object): void => undefined,
  classicFrame: (_frame: object): void => undefined,
  cupFrame: (_frame: object): void => undefined,
  holds: [] as string[],
  /** The multiplayer room the player is in, as the games' socket tells it. */
  room: undefined as object | undefined,
  wantReload: vi.fn(),
  /** How many times the rooms' screen was put on the page: once while it is held. */
  roomsMounts: 0
}));

vi.mock("../lib/classic/classicSwitch", () => ({
  get CLASSIC_ON() {
    return fake.classic;
  }
}));
vi.mock("../lib/fives/fivesSwitch", () => ({
  get FIVES_ON() {
    return fake.fives;
  }
}));
vi.mock("../components/classic/ClassicScreen", () => ({
  ClassicScreen: (props: Props) => {
    const me = props.me as { name: string; avatarUrl: string | null; loadout?: { frame?: string } };
    return (
      <div
        data-testid="screen"
        data-screen="classic"
        data-rules={String(props.rules)}
        data-seed={String(props.seed)}
        data-dealt={JSON.stringify(props.dealt)}
        data-token={String(call(props, "getToken"))}
        data-level={String(props.level)}
        data-target={String(props.target)}
        data-player={me.name}
        data-avatar={String(me.avatarUrl !== null)}
        data-frame={String(me.loadout?.frame)}
        data-lightning={String(props.ownsLightning)}
      >
        <button type="button" onClick={() => call(props, "onExit")}>leave classic</button>
        <button type="button" onClick={() => call(props, "onResult", true)}>classic result</button>
        <button type="button" onClick={() => call(props, "onResult", false)}>classic again</button>
      </div>
    );
  }
}));
vi.mock("../components/classic/rooms/ClassicRoomsScreen", async () => {
  const { useEffect } = await import("react");
  return {
    ClassicRoomsScreen: (props: Props) => {
      useEffect(() => {
        fake.roomsMounts += 1;
      }, []);
      return (
        <div data-testid="screen" data-screen="classic-rooms" data-game={String(props.game)} data-invite={JSON.stringify((props.coming as { invite: InviteLink }).invite.table)}>
          <button type="button" onClick={() => call(props, "onExit")}>leave rooms</button>
          <button type="button" onClick={() => call(props, "onSeated", true)}>sit down</button>
          <button type="button" onClick={() => call(props, "onSeated", false)}>stand up</button>
        </div>
      );
    }
  };
});

vi.mock("../lib/auth/useAuthUser", () => ({
  useAuthUser: () => ({
    ...fake.auth,
    rankBadge: null,
    balance: null,
    refresh: fake.refresh,
    setLanguage: fake.setLanguage,
    register: fake.register,
    login: vi.fn(),
    logout: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    applyBalance: fake.applyBalance,
    getToken: fake.getToken
  })
}));
vi.mock("../lib/live/browserConnection", () => ({
  createBrowserConnection: () => ({
    setAuthToken: () => undefined,
    retry: () => undefined,
    onServerRestart: () => () => undefined,
    onLink: (listener: (link: string) => void) => {
      fake.link = listener;
      return () => undefined;
    },
    link: () => "open",
    hold: (holder: string) => {
      fake.holds.push(holder);
      return () => void fake.holds.splice(fake.holds.indexOf(holder), 1);
    },
    sendLeague: fake.sendLeague,
    onLeagueFrame: (listener: (frame: object) => void) => {
      fake.leagueFrame = listener;
      return () => undefined;
    },
    onClassicFrame: (listener: (frame: object) => void) => {
      fake.classicFrame = listener;
      return () => undefined;
    },
    onCupFrame: (listener: (frame: object) => void) => {
      fake.cupFrame = listener;
      return () => undefined;
    },
    onGameView: () => () => undefined,
    gameView: () => ({ lastError: { code: "PROTOCOL_VERSION_MISMATCH", message: "" }, room: fake.room, game: {}, identity: { displayId: "Marta" } })
  })
}));
vi.mock("../lib/cup/useCup", async (original) => {
  const real = await original<typeof import("../lib/cup/useCup")>();
  return {
    ...real,
    useCup: (options: Parameters<typeof real.useCup>[0]) => {
      const cup = real.useCup(options);
      return fake.cup === undefined ? cup : { ...cup, data: fake.cup };
    }
  };
});
vi.mock("../lib/cup/table/useCupTable", () => ({
  useCupTable: (_cup: unknown, identity: string | null) => {
    fake.tableIdentity = identity;
    return { screen: { kind: fake.table.kind }, state: { shown: fake.table.shown }, ownMatch: fake.table.ownMatch };
  }
}));
vi.mock("../lib/boss/ticketApi", () => ({ apiBossTickets: fake.tickets, apiStartBossTicket: fake.startTicket, apiFinishBossTicket: fake.finishTicket }));
vi.mock("../lib/pyramid/api", () => ({ apiPyramidDay: fake.pyramidDay, apiOpenPyramid: fake.openPyramid, apiFinishPyramid: fake.finishPyramid }));
vi.mock("../components/pyramid/PyramidScreen", () => {
  const PyramidScreen = (props: Props) => {
    const game = props.game as { kind: string; level?: string; player?: string | null };
    const me = props.me as { name: string } | null;
    const audio = props.audio as AudioSettings;
    return (
      <div data-testid="screen" data-screen="pyramid" data-game={game.kind} data-level={String(game.level)} data-whose={String(game.player)} data-player={String(me?.name)} data-muted={audio.isMuted}>
        <button type="button" onClick={audio.toggleMute}>mute pyramid</button>
        <button type="button" onClick={() => call(props, "onLeave")}>leave pyramid</button>
        <button type="button" onClick={() => call(props, "onPractice")}>practice next</button>
        <button type="button" onClick={() => void (props.results as PyramidResults).send(game.player as PublicKey, { day: "20261224", moves: ["t0"], undos: 0 })}>clear pyramid</button>
      </div>
    );
  };
  // A module loads once in a test file. The shell takes the table out of it in a promise's `then`,
  // so a promise in its place keeps the shell waiting, or fails, as the module's own would.
  return {
    get PyramidScreen() {
      return fake.pyramidCode?.then(() => PyramidScreen) ?? PyramidScreen;
    }
  };
});
vi.mock("../lib/classic/soloRecord", () => ({ askForMatch: fake.askForMatch, sendWaitingRecords: fake.sendWaitingRecords }));
vi.mock("../lib/profile/profileApi", () => ({ fetchOwnProfile: async () => ({ publicStats: true, showcase: null, earned: [] }) }));
vi.mock("../lib/sp/spReward", () => ({ apiSpStart: fake.spStart, apiSpComplete: fake.spComplete }));
/** An account that has never chosen what to wear, and whose choice is saved. */
vi.mock("../lib/store/storeApi", () => ({
  apiFetchOwned: fake.fetchOwned,
  apiFetchLoadout: async () => ({ ok: true, data: { loadout: {}, public: fake.look, saved: false } }),
  apiSaveLoadout: async (_token: string, loadout: unknown) => ({ ok: true, data: { loadout, public: {}, saved: true } })
}));

type Props = Readonly<Record<string, unknown>>;
/** The setup of a match against bots, as the lobby was handed it. */
const setupOf = (classic: LobbyClassic | null): string => {
  if (classic === null || classic.setup === null) return "closed";
  return classic.setup.busy ? "busy" : "open";
};
const call = (props: Props, name: string, ...args: unknown[]) => (props[name] as (...rest: unknown[]) => unknown)(...args);

vi.mock("../components/LobbyScreen", () => ({
  LobbyScreen: (props: Props) => {
    const cupArena = props.cupArena as { open: boolean };
    const bossArena = props.bossArena as { open: boolean; enter: () => void };
    const auth = props.auth as { register: (input: unknown) => Promise<unknown> };
    const classic = props.classic as LobbyClassic | null;
    const pyramid = props.pyramid as { open: boolean; onOpen: () => void; onClose: () => void; onPlay: () => Promise<void>; onPractice: (level: string) => void; day: { data: { status: string }; refresh: () => Promise<void> } };
    const league = props.league as { open: boolean; onPlay: (() => void) | undefined };
    const teams = props.teams as { open: boolean; invite: string | null; onOpen: () => void; onClose: () => void };
    return (
      <div
        data-testid="screen"
        data-screen="lobby"
        data-teams={teams.open ? "open" : "closed"}
        data-team-link={String(teams.invite)}
        data-league={league.open ? "open" : "closed"}
        data-locale={String(props.locale)}
        data-lang-label={(props.labels as { localeCode: string }).localeCode}
        data-difficulty={String(props.difficulty)}
        data-rounds={String(props.selectedRoundCount)}
        data-tasks-signal={String(props.tasksRefreshSignal)}
        data-arena={cupArena.open ? "open" : "closed"}
        data-boss-arena={bossArena.open ? "open" : "closed"}
        data-pyramid={pyramid.open ? "open" : "closed"}
        data-pyramid-day={pyramid.day.data.status}
        data-classic={classic === null ? "none" : `${classic.game}:${classic.targets[classic.game === "fives" ? "fives" : "classic"]}`}
        data-flips={classic === null ? "none" : String(classic.flips)}
        data-setup={setupOf(classic)}
        data-earned={String(useEarnedTitle())}
        data-asked={String(useSocial((now) => now?.unread.friends))}
      >
        {classic === null ? null : (
          <>
            <button type="button" onClick={() => classic.onSwitch()}>switch game</button>
            <button type="button" onClick={() => classic.onTargetChange("classic", 150)}>pick 150 points</button>
            <button type="button" onClick={() => classic.onTargetChange("classic", 250)}>pick 250 points</button>
            <button type="button" onClick={() => classic.onStartBots("classic")}>classic bots</button>
            <button type="button" onClick={() => classic.onOpenRooms("classic")}>classic rooms</button>
            <button type="button" onClick={() => classic.setup?.onPlay("hard")}>play hard</button>
            <button type="button" onClick={() => classic.setup?.onCancel()}>close setup</button>
          </>
        )}
        <button type="button" onClick={() => call(props, "onStartSinglePlayer")}>play</button>
        <button type="button" onClick={() => call(props, "onStartMultiplayer")}>multiplayer</button>
        {props.onJoin === undefined
          ? null
          : (["poker", "classic", "fives"] as const).map((game) => (
              <button key={game} type="button" onClick={() => call(props, "onJoin", { game, roomId: "room-1" })}>join {game}</button>
            ))}
        <button type="button" onClick={bossArena.enter}>boss arena</button>
        <button type="button" onClick={pyramid.onOpen}>pyramid</button>
        <button type="button" onClick={pyramid.onClose}>close pyramid</button>
        {league.onPlay === undefined ? null : <button type="button" onClick={league.onPlay}>play league</button>}
        <button type="button" onClick={teams.onOpen}>teams</button>
        <button type="button" onClick={teams.onClose}>close teams</button>
        <button type="button" onClick={() => void pyramid.onPlay().catch(fake.playFailed)}>play pyramid</button>
        <button type="button" onClick={() => void pyramid.day.refresh()}>try pyramid again</button>
        <button type="button" onClick={() => pyramid.onPractice("hard")}>practice hard</button>
        <button type="button" onClick={() => call(props, "onPlayWeeklyBoss", 30)}>weekly boss</button>
        <button type="button" onClick={() => call(props, "onPlayBossTicket")}>ticket game</button>
        <button type="button" onClick={() => call(props, "onLocaleChange", "de")}>pick de</button>
        <button type="button" onClick={() => call(props, "onDifficultyChange", "epic")}>pick epic</button>
        <button type="button" onClick={() => call(props, "onRoundCountChange", 12)}>pick 12 rounds</button>
        <button type="button" onClick={() => void auth.register({ username: "new" })}>register</button>
      </div>
    );
  }
}));
vi.mock("../components/MultiplayerLobby", () => ({
  MultiplayerLobby: (props: Props) => (
    <div data-testid="screen" data-screen="mp-lobby" data-invite={JSON.stringify((props.invite as InviteLink).table)} data-has-played={String(props.hasPlayed)}>
      <button type="button" onClick={() => call(props, "onExit")}>leave multiplayer</button>
      <button type="button" onClick={() => call(props, "onPlayBots")}>play bots instead</button>
    </div>
  )
}));
vi.mock("../components/share/InviteWindows", () => ({
  OtherTableWindow: (props: Props) => (props.isOpen === true ? <button type="button" onClick={() => call(props, "onClose")}>another table</button> : null)
}));
vi.mock("../components/DominoPokerGame", () => ({
  DominoPokerGame: (props: Props) => {
    const look = useLoadout();
    const profile = props.humanProfile as { displayName: string; avatarUrl: string | null; title: string | null };
    const finish = (placement: number) => call(props, "onGameEnd", { placement, bidMet: 0, bidExceeded: 0, bidMissed: 0 });
    return (
      <div
        data-testid="screen"
        data-screen="game"
        data-difficulty={String(props.difficulty)}
        data-rounds={String(props.numberOfRounds)}
        data-award={String(props.spAward)}
        data-behaviors={props.bossMatch === undefined ? "none" : JSON.stringify(BOSS_BEHAVIORS)}
        data-boss-match={JSON.stringify(props.bossMatch)}
        data-exit-warning={String(props.exitWarning)}
        data-player={profile.displayName}
        data-title={String(profile.title)}
        data-avatar={String(profile.avatarUrl !== null)}
        data-authed={String(props.isAuthed)}
        data-lightning={String(props.ownsLightning)}
        data-eye={String(props.hasEye)}
        data-frame={String(look.frame)}
      >
        <button
          type="button"
          onClick={() => call(props, "onGameEnd", { placement: 1, bidMet: 2, bidExceeded: 1, bidMissed: 0 })}
        >
          finish first
        </button>
        {[0, 4, 5].map((placement) => (
          <button key={placement} type="button" onClick={() => finish(placement)}>
            finish {placement}
          </button>
        ))}
        <button type="button" onClick={() => call(props, "onExitToLobby")}>back to lobby</button>
        {props.outcome as ReactNode}
      </div>
    );
  }
}));
vi.mock("../lib/pwa/versionReload", () => ({ versionReload: { serverIs: () => undefined, want: fake.wantReload, cameFor: () => null } }));
vi.mock("../lib/update/updateApi", () => ({ fetchUpdateStatus: async () => ({ kind: "absent" }) }));
vi.mock("../lib/switches/switchesApi", () => ({ fetchSwitchedOff: async () => fake.switchedOff }));
vi.mock("../components/cup/table/CupTableScreen", () => ({
  CupTableScreen: (props: Props) => <div data-testid="screen" data-screen="cup-table" data-viewer={String(props.viewerId)} />
}));
vi.mock("../components/league/LeagueTableScreen", () => ({
  LeagueTableScreen: (props: Props) => {
    const { state, game } = props.seat as LeagueSeat;
    return (
      <div data-testid="screen" data-screen="league-table" data-round={String(state.table?.view.currentRound)} data-has-game={String(game !== null)} data-player={String((props.auth as FakeAuth).user?.username)}>
        <button type="button" onClick={() => call(props, "onLeave")}>leave league</button>
      </div>
    );
  }
}));
vi.mock("../components/auth/ResetPasswordScreen", () => ({
  ResetPasswordScreen: (props: Props) => (
    <div data-testid="screen" data-screen="reset" data-token={String(props.token)}>
      <button type="button" onClick={() => call(props, "onDone")}>done</button>
    </div>
  )
}));

import { AppShell } from "../components/AppShell";
import { BOSS_BEHAVIORS } from "../lib/boss/bosses";
import { reloadGate } from "../lib/pwa/reloadGate";
import { titleLabel } from "../lib/auth/titleLabel";
import { getAppStrings } from "../lib/i18n";
import { useEarnedTitle, useLoadout } from "../lib/store/LoadoutContext";
import type { LobbyClassic } from "../lib/shell/useClassicStack";
import { useSocial } from "../lib/social/useSocial";
import type { LeagueSeat } from "../lib/league/useLeagueGame";
import { roomFrame } from "./classic/rooms/frames";
import { seatFrame } from "./cup/table/messages";
import { tableFrame } from "./league/leagueServer";
import { StubSocket, stubSockets } from "./live/stubSocket";
import { PUBLIC_KEY } from "./publicKey";

const en = getAppStrings("en");

const SIGNED_IN: FakeAuth = {
  status: "authenticated",
  user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01", avatarVersion: 0 },
  stats: { wins: 3, losses: 1 },
  language: null,
  token: "token-1"
};
/** The player is in the cup, whose stage is played. */
const IN_THE_CUP = { status: "ready", stale: null, cup: { player: { code: "playing" }, phase: "running" } };
const GUEST: FakeAuth = { status: "anonymous", user: null, stats: null, language: null, token: null };

function shown(): HTMLElement {
  return screen.getByTestId("screen");
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function press(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  await settle();
}

/** The address changes under the app, as the browser's Back or a typed address does it. */
async function address(hash: string): Promise<void> {
  await act(async () => {
    window.history.replaceState(null, "", `/${hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

async function mount(auth: FakeAuth = GUEST) {
  fake.auth = { ...auth };
  const view = render(<AppShell />);
  await settle();
  return {
    ...view,
    /** The session changes: the shell is drawn again with the new auth. */
    async become(next: FakeAuth) {
      fake.auth = { ...next };
      view.rerender(<AppShell />);
      await settle();
    }
  };
}

beforeEach(() => {
  stubSockets();
  fake.classic = false;
  fake.fives = false;
  fake.cup = undefined;
  fake.room = undefined;
  fake.holds = [];
  fake.sendLeague.mockReturnValue(true);
  fake.look = {};
  fake.switchedOff = [];
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  delete document.documentElement.dataset.theme;
  fake.table = { kind: "none", shown: null, ownMatch: "none" };
  fake.spStart.mockResolvedValue({ ok: true, data: { gameToken: "game-1" } });
  fake.spComplete.mockResolvedValue({ ok: true, data: { coinsAwarded: 50 } });
  fake.tickets.mockResolvedValue({ ok: false, status: 404, error: "not_found" });
  fake.askForMatch.mockResolvedValue(null);
  fake.pyramidDay.mockResolvedValue({ ok: false, status: 0, error: "network_error" });
  fake.pyramidCode = null;
  fake.fetchOwned.mockResolvedValue({ ok: true, data: { owned: [] } });
  fake.register.mockResolvedValue({ ok: true, data: { token: "new", user: { publicKey: PUBLIC_KEY } } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("the social line", () => {
  it("is one and the same on every screen while somebody is signed in, and is read there without props", async () => {
    const shell = await mount(SIGNED_IN);
    act(() => StubSocket.last.up().emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: { friends: 2 } }));
    expect(shown().dataset.asked).toBe("2");

    for (const [there, back] of [["multiplayer", "leave multiplayer"], ["play", "back to lobby"]] as const) {
      await press(there);
      expect(shown().dataset.screen).not.toBe("lobby");
      expect(StubSocket.last.closed).toBe(false);
      await press(back);
    }
    expect(StubSocket.all).toHaveLength(1);

    await shell.become(GUEST);
    expect(StubSocket.last.closed).toBe(true);
    expect(shown().dataset.asked).toBe("undefined");
  });

  it("is not there for a guest", async () => {
    await mount(GUEST);
    expect(StubSocket.all).toHaveLength(0);
  });
});

describe("which screen the shell shows", () => {
  it("opens on the lobby, safe to reload, and refreshes the account there", async () => {
    await mount(SIGNED_IN);
    expect(shown().dataset.screen).toBe("lobby");
    expect(reloadGate.isOpen()).toBe(true);
    expect(fake.refresh).toHaveBeenCalled();
  });

  it("goes to the multiplayer lobby and back, and remembers it for a reload of the tab", async () => {
    await mount();
    await press("multiplayer");
    expect(shown().dataset.screen).toBe("mp-lobby");
    expect(window.sessionStorage.getItem("domino-poker-screen")).toBe("mp-lobby");
    expect(reloadGate.isOpen()).toBe(false);
    await press("leave multiplayer");
    expect(shown().dataset.screen).toBe("lobby");
    expect(window.sessionStorage.getItem("domino-poker-screen")).toBe("lobby");
  });

  it("lets the page reload in the multiplayer lobby once the server speaks another protocol, and not in a single-player game", async () => {
    await mount();
    await press("multiplayer");
    await act(async () => fake.link("lost"));
    expect(reloadGate.isOpen()).toBe(false);
    await act(async () => fake.link("stopped"));
    expect(reloadGate.isOpen()).toBe(true);
    expect(fake.wantReload).toHaveBeenCalledWith(expect.stringMatching(/^protocol-/u));
    await press("leave multiplayer");
    await press("play");
    expect(reloadGate.isOpen()).toBe(false);
  });

  it("comes back to the multiplayer lobby when the tab reloads there", async () => {
    window.sessionStorage.setItem("domino-poker-screen", "mp-lobby");
    await mount();
    expect(shown().dataset.screen).toBe("mp-lobby");
  });

  it("starts a single-player game with the chosen difficulty and rounds, and returns to the lobby", async () => {
    await mount();
    await press("pick 12 rounds");
    await press("play");
    const game = await screen.findByTestId("screen");
    expect(game.dataset.screen).toBe("game");
    expect(game.dataset.difficulty).toBe("medium");
    expect(game.dataset.rounds).toBe("12");
    expect(game.dataset.behaviors).toBe("none");
    expect(game.dataset.player).toBe("You");
    expect(game.dataset.avatar).toBe("false");
    expect(reloadGate.isOpen()).toBe(false);
    const refreshes = fake.refresh.mock.calls.length;
    await press("back to lobby");
    expect(shown().dataset.screen).toBe("lobby");
    expect(fake.refresh.mock.calls.length).toBeGreaterThan(refreshes);
  });

  it("seats a signed-in player under their own name and picture", async () => {
    await mount(SIGNED_IN);
    await press("play");
    const game = await screen.findByTestId("screen");
    expect(game.dataset.player).toBe("Marta");
    expect(game.dataset.avatar).toBe("true");
    expect(game.dataset.authed).toBe("true");
    expect(game.dataset.title).toBe(titleLabel(en, "student"));
  });

  it("tells the game whether the player owns Lightning, and a guest never does", async () => {
    fake.fetchOwned.mockResolvedValue({ ok: true, data: { owned: ["slam.lightning"] } });
    const { become } = await mount(SIGNED_IN);
    await press("play");
    expect((await screen.findByTestId("screen")).dataset.lightning).toBe("true");
    await become(GUEST);
    expect(shown().dataset.lightning).toBe("false");
  });

  it("begins a game with Crystal Eye for a member of a team that has it, plain and with the bosses; a guest, a page without a connection and a switch turned off have none", async () => {
    fake.fetchOwned.mockResolvedValue({ ok: true, data: { owned: ["reward.eye.crystal"] } });
    const eyeAt = async (button: string): Promise<string | undefined> => {
      await press(button);
      const { eye } = (await screen.findByTestId("screen")).dataset;
      await press("back to lobby");
      return eye;
    };
    const { become, unmount } = await mount(SIGNED_IN);
    expect([await eyeAt("play"), await eyeAt("weekly boss")]).toEqual(["true", "true"]);
    const line = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect([await eyeAt("play"), await eyeAt("weekly boss")]).toEqual(["false", "false"]);
    line.mockRestore();
    await become(GUEST);
    expect([await eyeAt("play"), await eyeAt("weekly boss")]).toEqual(["false", "false"]);
    unmount();
    fake.switchedOff = ["crystalEye"];
    await mount(SIGNED_IN);
    expect(await eyeAt("play")).toBe("false");
  });

  it("tells Classic Domino too, and says no until it is known", async () => {
    fake.classic = true;
    let answer: (owned: object) => void = () => undefined;
    fake.fetchOwned.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { become } = await mount(SIGNED_IN);
    await press("switch game");
    await press("classic bots");
    await press("play hard");
    expect((await screen.findByTestId("screen")).dataset.lightning).toBe("false");
    await act(async () => answer({ ok: true, data: { owned: ["slam.lightning"] } }));
    expect(shown().dataset).toMatchObject({ screen: "classic", lightning: "true" });
    await become(GUEST);
    expect(shown().dataset.lightning).toBe("false");
  });

  it("tells the game what the others see on a signed-in player, and nothing of a guest", async () => {
    fake.look = { frame: "frame.gold-casino" };
    const { become } = await mount(SIGNED_IN);
    await press("play");
    expect((await screen.findByTestId("screen")).dataset.frame).toBe("frame.gold-casino");
    await become(GUEST);
    expect(shown().dataset.frame).toBe("undefined");
  });

  it("tells the lobby, whose store shows it, the title a signed-in player has earned, and none of a guest", async () => {
    const { become } = await mount(SIGNED_IN);
    expect(shown().dataset.earned).toBe(titleLabel(en, "student"));
    await become(GUEST);
    expect(shown().dataset.earned).toBe("null");
  });

  it("gives a signed-in player without stats yet the first title", async () => {
    await mount({ ...SIGNED_IN, stats: null });
    await press("play");
    const game = await screen.findByTestId("screen");
    expect(game.dataset.title).toBe(titleLabel(en, "mushroom"));
  });

  it("seats a session without its account yet as a guest", async () => {
    await mount({ ...SIGNED_IN, user: null });
    await press("play");
    const game = await screen.findByTestId("screen");
    expect(game.dataset.player).toBe("You");
    expect(game.dataset.title).toBe("null");
  });

  it("starts the weekly boss room as epic with its own rounds and bots, without changing the player's choice", async () => {
    await mount();
    await press("weekly boss");
    const boss = await screen.findByTestId("screen");
    expect(boss.dataset.difficulty).toBe("epic");
    expect(boss.dataset.rounds).toBe("30");
    expect(JSON.parse(boss.dataset.behaviors ?? "[]")).toHaveLength(4);
    expect(boss.dataset.bossMatch).toBe('{"kind":"weekly"}');
    await press("back to lobby");
    expect(shown().dataset.difficulty).toBe("medium");
    expect(shown().dataset.rounds).toBe("7");
    await press("play");
    const plain = await screen.findByTestId("screen");
    expect(plain.dataset.difficulty).toBe("medium");
    expect(plain.dataset.rounds).toBe("7");
    expect(plain.dataset.behaviors).toBe("none");
  });

  it("comes back to the Boss Arena from a game started there, and to the plain lobby from any other", async () => {
    await mount();
    await press("weekly boss");
    await press("back to lobby");
    expect(shown().dataset.bossArena).toBe("closed");
    await press("boss arena");
    expect(shown().dataset.bossArena).toBe("open");
    await press("weekly boss");
    expect((await screen.findByTestId("screen")).dataset.rounds).toBe("30");
    await press("back to lobby");
    expect(shown().dataset.bossArena).toBe("open");
    expect(shown().dataset.arena).toBe("closed");
  });

  it("gives a game against the bosses an entry of its own in the history, and takes it away as the game is left", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    await mount();
    await press("play");
    expect(window.history.state?.bossGame).toBeUndefined();
    await press("back to lobby");
    await press("boss arena");
    await press("weekly boss");
    expect(window.history.state).toMatchObject({ bossGame: true });
    expect(window.location.hash).toBe("#boss-arena");
    expect(back).not.toHaveBeenCalled();
    await press("back to lobby");
    expect(back).toHaveBeenCalledTimes(1);
    expect(shown().dataset.bossArena).toBe("open");
    back.mockRestore();
  });

  it("opens the password reset from its link, clears the link from the address, and goes to the lobby when done", async () => {
    window.history.replaceState(null, "", "/?from=mail#reset=abc%2Bdef");
    await mount();
    expect(shown().dataset.screen).toBe("reset");
    expect(shown().dataset.token).toBe("abc+def");
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?from=mail");
    expect(reloadGate.isOpen()).toBe(false);
    await press("done");
    expect(shown().dataset.screen).toBe("lobby");
  });

  it("ignores an empty reset link", async () => {
    window.history.replaceState(null, "", "/#reset=");
    await mount();
    expect(shown().dataset.screen).toBe("lobby");
  });
});

describe("a game on a boss ticket", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  const TICKET = { id: ID, tier: "obsidian", starts: 0 };
  const started = (starts: number) => ({ ok: true, data: { ticket: { ...TICKET, status: "open", starts } } });
  const inArena = async () => {
    fake.tickets.mockResolvedValue({ ok: true, data: { open: TICKET, points: 0 } });
    fake.startTicket.mockResolvedValueOnce(started(1)).mockResolvedValueOnce(started(2));
    fake.finishTicket.mockResolvedValue({ ok: true, data: { status: "won", pointsAwarded: 5, points: 5 } });
    const page = await mount(SIGNED_IN);
    await press("boss arena");
    return page;
  };

  it("begins when the server has counted the start: 20 rounds, against all three, and says what leaving costs", async () => {
    await inArena();
    let answer: (value: unknown) => void = () => undefined;
    fake.startTicket.mockReset().mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press("ticket game");
    expect(shown().dataset.screen).toBe("lobby");
    await act(async () => answer(started(1)));
    await settle();
    expect(shown().dataset).toMatchObject({ screen: "game", rounds: "20", difficulty: "epic", bossMatch: '{"kind":"obsidian"}', award: "undefined" });
    expect(shown().dataset.exitWarning).toBe("You can start again with the same ticket, once.");
    fake.startTicket.mockResolvedValueOnce(started(2));
    await press("back to lobby");
    expect(shown().dataset.bossArena).toBe("open");
    await press("ticket game");
    expect(shown().dataset.exitWarning).toBe("This is the ticket's last start. If you leave, the ticket is lost.");
  });

  it("goes past the rewards, the tasks and the statistics of ordinary games, and shows its points", async () => {
    await inArena();
    await press("ticket game");
    await press("finish first");
    expect(fake.finishTicket.mock.calls).toEqual([["token-1", { ticketId: ID, placement: 1 }]]);
    expect(screen.getByText("+5 boss points")).toBeTruthy();
    expect(fake.spStart).not.toHaveBeenCalled();
    expect(fake.spComplete).not.toHaveBeenCalled();
    expect(fake.applyBalance).not.toHaveBeenCalled();
    await press("back to lobby");
    expect(shown().dataset.tasksSignal).toBe("0");
  });

  it("does not take the place of a game the player has begun meanwhile", async () => {
    await inArena();
    let answer: (value: unknown) => void = () => undefined;
    fake.startTicket.mockReset().mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press("ticket game");
    await press("play");
    await act(async () => answer(started(1)));
    await settle();
    expect(shown().dataset).toMatchObject({ screen: "game", rounds: "7" });
    expect(shown().dataset.bossMatch).toBeUndefined();
  });

  describe("whose player is signed out in the middle", () => {
    const AGAIN: FakeAuth = { ...SIGNED_IN, token: "token-2" };
    const OTHER: FakeAuth = { ...SIGNED_IN, user: { ...SIGNED_IN.user!, id: "u2", username: "Oskar" }, token: "other" };
    const result = (placement: number) => [["token-2", { ticketId: ID, placement }]];
    const wonAs = async (atTheEnd: FakeAuth) => {
      const page = await inArena();
      await press("ticket game");
      await page.become(atTheEnd);
      await press("finish first");
      expect(fake.finishTicket).not.toHaveBeenCalled();
      expect(screen.queryByText("+5 boss points")).toBeNull();
      return page;
    };

    it("brings its points once they have signed in again on the same page", async () => {
      const page = await wonAs(GUEST);
      await page.become(AGAIN);
      expect(fake.finishTicket.mock.calls).toEqual(result(1));
      expect(screen.getByText("+5 boss points")).toBeTruthy();
      await page.become(GUEST);
      await page.become(AGAIN);
      expect(fake.finishTicket).toHaveBeenCalledTimes(1);
    });

    it("brings them after the page was loaded anew too, and to nobody else who signs in before", async () => {
      (await wonAs(GUEST)).unmount();
      const page = await mount(OTHER);
      await press("boss arena");
      expect(fake.finishTicket).not.toHaveBeenCalled();
      page.unmount();
      await mount(AGAIN);
      expect(fake.finishTicket.mock.calls).toEqual(result(1));
    });

    it("keeps its result for them also when another account is signed in as it ends", async () => {
      const page = await wonAs(OTHER);
      await page.become(AGAIN);
      expect(fake.finishTicket.mock.calls).toEqual(result(1));
    });
  });
});

describe("Teams over the lobby", () => {
  it("follows the address, also after a game in between, and gives way to another layer", async () => {
    await mount(SIGNED_IN);
    expect(shown().dataset.teams).toBe("closed");
    await press("teams");
    expect(window.location.hash).toBe("#teams");
    expect(shown().dataset).toMatchObject({ teams: "open", pyramid: "closed" });
    await press("play");
    expect(shown().dataset.screen).toBe("game");
    await press("back to lobby");
    expect(shown().dataset).toMatchObject({ screen: "lobby", teams: "open" });
    await press("pyramid");
    expect(shown().dataset).toMatchObject({ teams: "closed", pyramid: "open" });
    await address("#teams");
    expect(shown().dataset).toMatchObject({ teams: "open", pyramid: "closed" });
    await press("close teams");
    expect(shown().dataset.teams).toBe("closed");
    expect(window.location.hash).toBe("");
  });

  it("opens with the team of a leader's link, also when it is written into the open page, until it is closed", async () => {
    window.history.replaceState(null, "", "/#team=K7QM2X");
    await mount(SIGNED_IN);
    expect(shown().dataset).toMatchObject({ screen: "lobby", teams: "open", teamLink: "K7QM2X" });
    await address("#team=ABCD23");
    expect(shown().dataset).toMatchObject({ teams: "open", teamLink: "ABCD23" });
    await press("close teams");
    expect(shown().dataset).toMatchObject({ teams: "closed", teamLink: "null" });
    await press("teams");
    expect(shown().dataset).toMatchObject({ teams: "open", teamLink: "null" });
  });
});

describe("the Daily Pyramid", () => {
  const opened = (run: unknown) => ({ ok: true, data: { day: "20261224", par: 4, pockets: 2, serverNow: Date.now(), endsAt: Date.now() + 60_000, deal: "", run, top: [], me: null } });
  const OPEN = { status: "open", startedAt: 5 };
  const inLayer = async (auth: FakeAuth = SIGNED_IN) => {
    await mount(auth);
    await press("pyramid");
    expect(shown().dataset.pyramid).toBe("open");
  };

  it("is played at its table in place of the lobby, where a reload loses nothing, and is left for its layer", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    fake.openPyramid.mockResolvedValue(opened(OPEN));
    await inLayer();
    await press("play pyramid");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "day", whose: PUBLIC_KEY, player: "Marta" });
    expect(fake.openPyramid.mock.calls).toEqual([["token-1"]]);
    expect(reloadGate.isOpen()).toBe(true);
    expect(window.history.state).toMatchObject({ pyramidGame: true });
    await press("leave pyramid");
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open" });
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("turns the game's sound off and on at its table", async () => {
    await inLayer(GUEST);
    await press("practice hard");
    expect(shown().dataset.muted).toBe("false");
    await press("mute pyramid");
    expect(shown().dataset.muted).toBe("true");
    await press("mute pyramid");
    expect(shown().dataset.muted).toBe("false");
  });

  it("is played by a guest, whom nobody seats", async () => {
    fake.openPyramid.mockResolvedValue(opened(null));
    await inLayer(GUEST);
    await press("play pyramid");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "day", whose: "null", player: "undefined" });
  });

  it("holds the page where a reload would lose the game: in practice, which asks the server nothing, and after the result", async () => {
    await inLayer();
    await press("practice hard");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "practice", level: "hard" });
    expect(fake.openPyramid).not.toHaveBeenCalled();
    expect(reloadGate.isOpen()).toBe(false);
    await press("leave pyramid");
    expect(reloadGate.isOpen()).toBe(true);
    fake.openPyramid.mockResolvedValue(opened({ status: "cleared", parks: 4, undos: 0, timeMs: 5, place: 1 }));
    await press("play pyramid");
    expect(shown().dataset.game).toBe("again");
    expect(reloadGate.isOpen()).toBe(false);
  });

  it("stays in its layer when the server does not open it, and trying again is enough", async () => {
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
    fake.openPyramid.mockResolvedValue({ ok: false, status: 0, error: "network_error" });
    await inLayer();
    await press("play pyramid");
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open", pyramidDay: "failed" });
    fake.pyramidDay.mockResolvedValue(opened(null));
    await press("try pyramid again");
    expect(shown().dataset.pyramidDay).toBe("ready");
    expect(reload).not.toHaveBeenCalled();
    reload.mockRestore();
  });

  it("does not come up once its layer is closed", async () => {
    let answer: (value: unknown) => void = () => undefined;
    fake.openPyramid.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await inLayer();
    await press("play pyramid");
    await press("close pyramid");
    await act(async () => answer(opened(OPEN)));
    await settle();
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "closed" });
  });

  it("does not start the clock of a player who left the layer while the table's code was on its way", async () => {
    let arrive: () => void = () => undefined;
    fake.pyramidCode = new Promise((resolve) => (arrive = resolve));
    fake.openPyramid.mockResolvedValue(opened(OPEN));
    await inLayer();
    await press("play pyramid");
    await press("close pyramid");
    await act(async () => arrive());
    await settle();
    expect(fake.openPyramid).not.toHaveBeenCalled();
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "closed" });
  });

  it("says in its layer that it did not load when the table's code does not come, and trying again loads the page once the server is there", async () => {
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
    fake.pyramidDay.mockResolvedValue(opened(null));
    fake.openPyramid.mockResolvedValue(opened(OPEN));
    await inLayer();
    expect(shown().dataset.pyramidDay).toBe("ready");
    fake.pyramidCode = Promise.reject(new Error("no connection"));
    await press("play pyramid");
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open", pyramidDay: "failed" });
    expect(fake.openPyramid).not.toHaveBeenCalled();
    fake.pyramidDay.mockResolvedValue({ ok: false, status: 0, error: "network_error" });
    await press("try pyramid again");
    expect(shown().dataset.pyramidDay).toBe("failed");
    expect(reload).not.toHaveBeenCalled();
    fake.pyramidDay.mockResolvedValue(opened(null));
    await press("try pyramid again");
    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
  });
});

describe("the Daily Pyramid at its end and without a connection", () => {
  const OPENED = { day: "20261224", par: 4, pockets: 2, serverNow: Date.now(), endsAt: Date.now() + 60_000, deal: "", run: { status: "open", startedAt: 5 }, top: [], me: null };
  const inLayer = async () => {
    fake.pyramidDay.mockResolvedValue({ ok: true, data: { ...OPENED, run: null } });
    fake.openPyramid.mockResolvedValue({ ok: true, data: OPENED });
    await mount(SIGNED_IN);
    await press("pyramid");
  };

  it("sends the result with the player's token, and the balance follows", async () => {
    fake.finishPyramid.mockResolvedValue({ ok: true, data: { day: OPENED, coins: 1000, balance: 1_234 } });
    await inLayer();
    await press("play pyramid");
    await press("clear pyramid");
    expect(fake.finishPyramid.mock.calls).toEqual([["token-1", { day: "20261224", moves: ["t0"], undos: 0 }]]);
    expect(fake.applyBalance.mock.calls).toEqual([[1_234]]);
  });

  it("goes on to practice at the table, where a reload would lose the game", async () => {
    await inLayer();
    await press("play pyramid");
    await press("practice next");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "practice", level: "normal" });
    expect(reloadGate.isOpen()).toBe(false);
    await press("leave pyramid");
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open" });
  });

  it("stays in its layer when practice's code does not come, and says that it did not load", async () => {
    await inLayer();
    fake.pyramidCode = Promise.reject(new Error("no connection"));
    await press("practice hard");
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open", pyramidDay: "failed" });
  });

  it("says that it did not load when the answer breaks off, and practice and Play work after it", async () => {
    const api = await vi.importActual<typeof import("../lib/pyramid/api")>("../lib/pyramid/api");
    await inLayer();
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: () => Promise.reject(new TypeError("terminated")) }));
    fake.openPyramid.mockImplementationOnce(api.apiOpenPyramid);
    await press("play pyramid");
    vi.unstubAllGlobals();
    expect(fake.playFailed).not.toHaveBeenCalled();
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open", pyramidDay: "failed" });
    await press("practice hard");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "practice", level: "hard" });
    await press("leave pyramid");
    expect(shown().dataset.pyramidDay).toBe("ready");
    await press("play pyramid");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "day" });
  });

  it("can be played after an opening that went wrong", async () => {
    await inLayer();
    fake.openPyramid.mockRejectedValueOnce(new Error("wrong"));
    await press("play pyramid");
    expect(fake.playFailed).toHaveBeenCalledTimes(1);
    expect(shown().dataset.screen).toBe("lobby");
    await press("play pyramid");
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "day" });
  });

  it("does not say so to a player who has left the layer meanwhile", async () => {
    await inLayer();
    let fail: (reason: Error) => void = () => undefined;
    fake.pyramidCode = new Promise((_resolve, reject) => (fail = reject));
    await press("practice hard");
    await press("close pyramid");
    await act(async () => fail(new Error("no connection")));
    await settle();
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramidDay: "ready" });
  });

  it("asks for the table's code as the layer opens, not in the lobby, and is quiet when it does not come", async () => {
    let asked = 0;
    const code = Promise.reject(new Error("no connection"));
    code.catch(() => undefined);
    fake.pyramidCode = { then: (...args: Parameters<typeof code.then>) => ((asked += 1), code.then(...args)) } as typeof code;
    fake.pyramidDay.mockResolvedValue({ ok: true, data: { ...OPENED, run: null } });
    await mount(SIGNED_IN);
    expect(asked).toBe(0);
    await press("pyramid");
    expect(asked).toBe(1);
    expect(shown().dataset).toMatchObject({ screen: "lobby", pyramid: "open", pyramidDay: "ready" });
  });

  it("does not open the day for a player who has pressed practice while the code was on its way", async () => {
    await inLayer();
    let arrive: () => void = () => undefined;
    fake.pyramidCode = new Promise((resolve) => (arrive = resolve));
    await press("play pyramid");
    await press("practice hard");
    await act(async () => arrive());
    await settle();
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "practice", level: "hard" });
    expect(fake.openPyramid).not.toHaveBeenCalled();
  });

  it("shows the day's table once the day was asked for, whatever is pressed after it", async () => {
    await inLayer();
    let answer: (value: unknown) => void = () => undefined;
    fake.openPyramid.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await press("play pyramid");
    await press("practice hard");
    expect(shown().dataset.screen).toBe("lobby");
    await act(async () => answer({ ok: true, data: OPENED }));
    await settle();
    expect(shown().dataset).toMatchObject({ screen: "pyramid", game: "day" });
  });
});

describe("Classic Domino", () => {
  it("is not there without its switch: its address shows the lobby", async () => {
    window.history.replaceState(null, "", "/#classic");
    await mount();
    expect(shown().dataset.screen).toBe("lobby");
    window.history.replaceState(null, "", "/#classic=seed-1");
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await settle();
    expect(shown().dataset.screen).toBe("lobby");
  });

  it("opens its setup over the lobby from its address; the table comes only once the setup is confirmed, with the player's look, and leaving clears the address", async () => {
    fake.classic = true;
    fake.look = { frame: "frame.gold-casino" };
    window.history.replaceState(null, "", "/?from=x#classic");
    await mount(SIGNED_IN);
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("open");
    expect(reloadGate.isOpen()).toBe(true);
    await press("play hard");
    expect(shown().dataset.screen).toBe("classic");
    expect(shown().dataset.level).toBe("hard");
    expect(shown().dataset.target).toBe("100");
    expect(shown().dataset.seed).toBe("null");
    expect(shown().dataset.player).toBe("Marta");
    expect(shown().dataset.avatar).toBe("true");
    expect(shown().dataset.frame).toBe("frame.gold-casino");
    expect(reloadGate.isOpen()).toBe(false);
    await press("leave classic");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("closed");
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?from=x");
  });

  it("closes a setup its address opened into the lobby, the coin on Classic and the address cleared", async () => {
    fake.classic = true;
    window.history.replaceState(null, "", "/?from=x#classic");
    await mount();
    expect(shown().dataset.setup).toBe("open");
    await press("close setup");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("closed");
    expect(shown().dataset.classic).toBe("classic:100");
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?from=x");
  });

  it("deals the match an address names, once its setup is confirmed", async () => {
    fake.classic = true;
    await mount();
    expect(shown().dataset.setup).toBe("closed");
    await address("#classic=e2e%201");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("open");
    await press("play hard");
    expect(shown().dataset.screen).toBe("classic");
    expect(shown().dataset.seed).toBe("e2e 1");
    expect(shown().dataset.player).toBe("You");
  });

  it("plays All Fives from its own address, at its table and to its own points, and leaves the coin on it", async () => {
    fake.classic = true;
    fake.fives = true;
    window.history.replaceState(null, "", "/#fives=seed-1");
    await mount();
    expect(shown().dataset).toMatchObject({ screen: "lobby", setup: "open", classic: "poker:100" });
    await press("play hard");
    expect(shown().dataset).toMatchObject({ screen: "classic", rules: "fives", target: "150", seed: "seed-1", level: "hard" });
    await press("leave classic");
    expect(shown().dataset).toMatchObject({ screen: "lobby", setup: "closed", classic: "fives:150" });
    expect(window.location.hash).toBe("");
  });

  it("deals Classic Domino at Classic's address", async () => {
    fake.classic = true;
    window.history.replaceState(null, "", "/#classic");
    await mount();
    await press("play hard");
    expect(shown().dataset.rules).toBe("classic");
  });

  it("ignores an address that only starts like Classic's", async () => {
    fake.classic = true;
    for (const hash of ["#classic=", "#classics", "#cup", "#classic=%E0%A4%A"]) {
      window.history.replaceState(null, "", `/${hash}`);
      const view = await mount();
      expect(shown().dataset.screen).toBe("lobby");
      view.unmount();
    }
  });
});

describe("Classic Domino in the lobby", () => {
  it("hands the lobby nothing of Classic without its switch, and reads no kept game", async () => {
    window.localStorage.setItem("domino-poker-game", "classic");
    const read = vi.spyOn(Storage.prototype, "getItem");
    await mount();
    expect(shown().dataset.classic).toBe("none");
    expect(read.mock.calls.map(([key]) => key)).not.toContain("domino-poker-game");
    read.mockRestore();
  });

  it("opens the lobby on Domino Poker with Classic's default points, and flips the game there and back", async () => {
    fake.classic = true;
    await mount();
    expect(shown().dataset.classic).toBe("poker:100");
    await press("switch game");
    expect(shown().dataset.classic).toBe("classic:100");
    await press("switch game");
    expect(shown().dataset.classic).toBe("poker:100");
  });

  it("keeps the chosen game on the device for the next visit", async () => {
    fake.classic = true;
    const view = await mount();
    await press("switch game");
    expect(window.localStorage.getItem("domino-poker-game")).toBe("classic");
    view.unmount();
    await mount();
    expect(shown().dataset.classic).toBe("classic:100");
  });

  it("counts the player's own flips: a kept game is none, each press of the branch is one", async () => {
    fake.classic = true;
    window.localStorage.setItem("domino-poker-game", "classic");
    await mount();
    expect(shown().dataset.classic).toBe("classic:100");
    expect(shown().dataset.flips).toBe("0");
    await press("switch game");
    expect(shown().dataset.flips).toBe("1");
    await press("switch game");
    expect(shown().dataset.flips).toBe("2");
  });

  it("ignores a kept game it does not know", async () => {
    fake.classic = true;
    window.localStorage.setItem("domino-poker-game", "chess");
    await mount();
    expect(shown().dataset.classic).toBe("poker:100");
  });

  it("opens the setup of a match against bots over the lobby, and starts the match only when it is confirmed, with the points the wheel and the setup share", async () => {
    fake.classic = true;
    await mount(SIGNED_IN);
    await press("switch game");
    await press("pick 150 points");
    const entries = window.history.length;
    await press("classic bots");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("open");
    expect(shown().dataset.classic).toBe("classic:150");
    expect(window.location.hash).toBe("#classic");
    expect(window.history.length).toBe(entries + 1);
    await press("pick 250 points");
    expect(shown().dataset.classic).toBe("classic:250");
    await press("play hard");
    expect(shown().dataset.screen).toBe("classic");
    expect(shown().dataset.target).toBe("250");
    expect(shown().dataset.level).toBe("hard");
    expect(shown().dataset.seed).toBe("null");
    expect(window.location.hash).toBe("#classic");
    expect(window.history.length).toBe(entries + 1);
    await press("leave classic");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("closed");
    expect(shown().dataset.classic).toBe("classic:250");
  });

  it("hands the table the match the server dealt for the account, and sends the records that wait each time the lobby shows", async () => {
    fake.classic = true;
    const dealt = { id: "game-1", seed: "seed-1" };
    fake.askForMatch.mockResolvedValue(dealt);
    await mount(SIGNED_IN);
    expect(fake.sendWaitingRecords).toHaveBeenCalledTimes(1);
    await press("switch game");
    await press("pick 150 points");
    await press("classic bots");
    await press("play hard");
    expect(fake.askForMatch.mock.calls).toEqual([["token-1", { rules: "classic", target: 150, level: "hard" }]]);
    expect(shown().dataset).toMatchObject({ screen: "classic", seed: "null", dealt: JSON.stringify(dealt), token: "token-1" });
    expect(fake.sendWaitingRecords).toHaveBeenCalledTimes(1);
    await press("leave classic");
    expect(shown().dataset.screen).toBe("lobby");
    expect(fake.sendWaitingRecords).toHaveBeenCalledTimes(2);
  });

  it("closes the setup into the lobby as it was: the coin on Classic, the points kept", async () => {
    fake.classic = true;
    await mount();
    await press("switch game");
    await press("pick 150 points");
    await press("classic bots");
    await press("close setup");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("closed");
    expect(shown().dataset.classic).toBe("classic:150");
    expect(shown().dataset.flips).toBe("1");
  });

  it("follows the system's Back: it closes the setup, and from the table it returns to the lobby, where the next match is set up anew", async () => {
    fake.classic = true;
    await mount();
    await press("switch game");
    await press("classic bots");
    await address("");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("closed");
    await press("classic bots");
    await press("play hard");
    expect(shown().dataset.screen).toBe("classic");
    await address("");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("closed");
    expect(shown().dataset.classic).toBe("classic:100");
    await press("classic bots");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("open");
  });

  it("opens the open rooms at their address, and leaving returns to the lobby with the coin on Classic", async () => {
    fake.classic = true;
    await mount();
    await press("switch game");
    await press("classic rooms");
    expect(shown().dataset.screen).toBe("classic-rooms");
    expect(window.location.hash).toBe("#classic-rooms");
    await press("leave rooms");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.classic).toBe("classic:100");
  });

  it("opens the rooms of the game its address names, and leaves the coin on that game", async () => {
    fake.classic = true;
    fake.fives = true;
    window.history.replaceState(null, "", "/#fives-rooms");
    await mount();
    expect(shown().dataset).toMatchObject({ screen: "classic-rooms", game: "fives" });
    await address("#classic-rooms");
    expect(shown().dataset).toMatchObject({ screen: "classic-rooms", game: "classic" });
    await address("#fives-rooms");
    await press("leave rooms");
    expect(shown().dataset).toMatchObject({ screen: "lobby", classic: "fives:150" });
  });

  it("leaves the coin on Classic after a Classic screen opened by its address, too", async () => {
    fake.classic = true;
    window.history.replaceState(null, "", "/#classic-rooms");
    await mount();
    expect(shown().dataset.screen).toBe("classic-rooms");
    await press("leave rooms");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.classic).toBe("classic:100");
    expect(window.location.hash).toBe("");
    expect(window.localStorage.getItem("domino-poker-game")).toBe("classic");
  });
});

describe("a seat at a Classic table", () => {
  const SEAT_KEY = "domino-poker-classic-seat";

  beforeEach(() => {
    fake.classic = true;
    fake.roomsMounts = 0;
    window.history.replaceState(null, "", "/#classic-rooms");
  });

  it("holds the player at their table whatever the address becomes", async () => {
    await mount();
    await press("sit down");
    for (const elsewhere of ["", "#classic", "#classic=seed-1", "#cup"]) {
      await address(elsewhere);
      expect(shown().dataset.screen).toBe("classic-rooms");
    }
    // The same screen all along: the connection it holds was never let go.
    expect(fake.roomsMounts).toBe(1);
    expect(reloadGate.isOpen()).toBe(false);
  });

  it("lets the player go once the server seats them no more: the address is followed again", async () => {
    await mount();
    await press("sit down");
    await press("stand up");
    expect(shown().dataset.screen).toBe("classic-rooms");
    await address("");
    expect(shown().dataset.screen).toBe("lobby");
  });

  it("holds nobody who never sat down: a watcher or a visitor of the rooms leaves by the address", async () => {
    await mount();
    await press("stand up");
    await address("");
    expect(shown().dataset.screen).toBe("lobby");
    await address("#classic");
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.setup).toBe("open");
  });

  it("brings the player back to their table on the next visit to this device, whatever its address", async () => {
    const first = await mount();
    await press("sit down");
    first.unmount();
    for (const visited of ["", "#classic", "#cup"]) {
      window.history.replaceState(null, "", `/${visited}`);
      const view = await mount();
      expect(shown().dataset.screen).toBe("classic-rooms");
      view.unmount();
    }
  });

  it("forgets a seat the server no longer knows, and shows what the address asked for", async () => {
    window.localStorage.setItem(SEAT_KEY, "1");
    window.history.replaceState(null, "", "/");
    const view = await mount();
    expect(shown().dataset.screen).toBe("classic-rooms");
    await press("stand up");
    expect(shown().dataset.screen).toBe("lobby");
    view.unmount();
    await mount();
    expect(shown().dataset.screen).toBe("lobby");
  });

  it("lets a player out of the rooms while the server has not answered, and tries again on the next visit", async () => {
    window.localStorage.setItem(SEAT_KEY, "1");
    window.history.replaceState(null, "", "/");
    const view = await mount();
    await press("leave rooms");
    expect(shown().dataset.screen).toBe("lobby");
    view.unmount();
    await mount();
    expect(shown().dataset.screen).toBe("classic-rooms");
  });

  it("remembers no seat without Classic's switch, and reads none", async () => {
    fake.classic = false;
  fake.fives = false;
    window.localStorage.setItem(SEAT_KEY, "1");
    window.history.replaceState(null, "", "/");
    const read = vi.spyOn(Storage.prototype, "getItem");
    await mount();
    expect(shown().dataset.screen).toBe("lobby");
    expect(read.mock.calls.map(([key]) => key)).not.toContain(SEAT_KEY);
    read.mockRestore();
  });
});

describe("a friend's link to a table", () => {
  const LINK = "/#join=ABCD2345";
  const TABLE = JSON.stringify({ game: "poker", code: "ABCD2345" });
  const TOLD = "another table";

  it("leads a guest to the multiplayer lobby with the table's code, and a reload there does too", async () => {
    window.history.replaceState(null, "", LINK);
    const view = await mount();
    expect(shown().dataset).toMatchObject({ screen: "mp-lobby", invite: TABLE, hasPlayed: "false" });
    expect(window.location.hash).toBe("");
    view.unmount();
    await mount();
    expect(shown().dataset).toMatchObject({ screen: "mp-lobby", invite: TABLE });
  });

  it("waits in the lobby until it is known who the player is, and lives through an update there", async () => {
    window.history.replaceState(null, "", LINK);
    const view = await mount({ ...GUEST, status: "loading" });
    expect(shown().dataset.screen).toBe("lobby");
    expect(reloadGate.isOpen()).toBe(true);
    view.unmount();
    await mount({ ...SIGNED_IN, stats: { wins: 0, losses: 1, gamesPlayed: 1 } });
    expect(shown().dataset).toMatchObject({ screen: "mp-lobby", invite: TABLE, hasPlayed: "true" });
  });

  it("is over once the player leaves for the lobby, or for a game against bots", async () => {
    for (const [name, there] of [["leave multiplayer", "lobby"], ["play bots instead", "game"]] as const) {
      window.history.replaceState(null, "", LINK);
      const view = await mount();
      await press(name);
      expect((await screen.findByTestId("screen")).dataset.screen).toBe(there);
      view.unmount();
      await mount();
      expect(shown().dataset.screen).toBe("lobby");
      cleanup();
    }
  });

  it("leaves a player at their table of the cup, and says so", async () => {
    window.history.replaceState(null, "", LINK);
    fake.table = { kind: "table", shown: "seat", ownMatch: "playing" };
    await mount(SIGNED_IN);
    expect(shown().dataset.screen).toBe("cup-table");
    fireEvent.click(await screen.findByRole("button", { name: TOLD }));
    await waitFor(() => expect(screen.queryByRole("button", { name: TOLD })).toBeNull());
    expect(shown().dataset.screen).toBe("cup-table");
  });

  it("leaves a player who has left their match of the cup to the autopilot in the lobby, and says so", async () => {
    window.history.replaceState(null, "", LINK);
    fake.cup = IN_THE_CUP;
    fake.table.ownMatch = "playing";
    await mount(SIGNED_IN);
    expect(await screen.findByRole("button", { name: TOLD })).toBeTruthy();
    expect(shown().dataset.screen).toBe("lobby");
  });

  it("goes on for a player whose match of the cup is over, while its stage is still played", async () => {
    window.history.replaceState(null, "", LINK);
    fake.cup = IN_THE_CUP;
    fake.table.ownMatch = "unknown";
    const view = await mount(SIGNED_IN);
    expect(shown().dataset.screen).toBe("lobby");
    fake.table.ownMatch = "none";
    await view.become(SIGNED_IN);
    expect(shown().dataset).toMatchObject({ screen: "mp-lobby", invite: TABLE });
    expect(screen.queryByRole("button", { name: TOLD })).toBeNull();
  });

  it("leaves a player at a table of Classic Domino, and goes on when the server knows of no seat there", async () => {
    fake.classic = true;
    for (const [answer, there] of [["sit down", "classic-rooms"], ["stand up", "mp-lobby"]] as const) {
      window.localStorage.setItem("domino-poker-classic-seat", "1");
      window.history.replaceState(null, "", LINK);
      await mount();
      expect(shown().dataset.screen).toBe("classic-rooms");
      expect(screen.queryByRole("button", { name: TOLD })).toBeNull();
      await press(answer);
      expect(shown().dataset.screen).toBe(there);
      expect((await screen.findAllByRole("button", { name: TOLD }).catch(() => [])).length).toBe(there === "classic-rooms" ? 1 : 0);
      cleanup();
      window.sessionStorage.clear();
    }
  });
});

describe("a friend's table, from the lobby", () => {
  const tableIn = (game: string) => JSON.stringify({ game, roomId: "room-1" });

  beforeEach(() => {
    fake.classic = true;
    fake.fives = true;
  });

  it("is come to in its own game", async () => {
    for (const [game, there] of [["poker", { screen: "mp-lobby" }], ["classic", { screen: "classic-rooms", game: "classic" }], ["fives", { screen: "classic-rooms", game: "fives" }]] as const) {
      await mount(SIGNED_IN);
      await press(`join ${game}`);
      expect(shown().dataset).toMatchObject({ ...there, invite: tableIn(game) });
      cleanup();
      window.history.replaceState(null, "", "/");
      window.sessionStorage.clear();
    }
  });

  it("is given up by who leaves the rooms for the lobby, by their own way out or the system's Back", async () => {
    await mount(SIGNED_IN);
    for (const leave of [() => press("leave rooms"), () => address("")]) {
      await press("join classic");
      expect(shown().dataset.screen).toBe("classic-rooms");
      await leave();
      await settle();
      expect(shown().dataset.screen).toBe("lobby");
      expect(window.sessionStorage.getItem("domino-poker-invite")).toBe("");
    }
  });

  it("is not offered to who plays a match of the cup, and is once that match is over", async () => {
    await mount(SIGNED_IN);
    expect(screen.queryByRole("button", { name: "join poker" })).toBeTruthy();
    cleanup();
    fake.cup = IN_THE_CUP;
    fake.table.ownMatch = "playing";
    const view = await mount(SIGNED_IN);
    expect(shown().dataset.screen).toBe("lobby");
    expect(screen.queryByRole("button", { name: "join poker" })).toBeNull();
    fake.table.ownMatch = "none";
    await view.become(SIGNED_IN);
    expect(screen.queryByRole("button", { name: "join poker" })).toBeTruthy();
  });
});

describe("a friend calls the player to their table", () => {
  const TO_TABLE = { screen: "mp-lobby", invite: JSON.stringify({ game: "poker", code: "ABCD2345" }) };
  const notice = () => document.querySelector(".callNotice[data-state='open']");
  const LEAVE = "Leave this game and go to your friend's table?";
  const seats = [{ kind: "human", displayId: "Marta" }];

  async function called(): Promise<void> {
    act(() => {
      StubSocket.last.up().emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: {} });
      StubSocket.last.emit({ type: "SOCIAL_CALL", player: { u: PUBLIC_KEY, name: "Anna", avatar: "avatar-01" }, code: "ABCD2345", over: false });
    });
    await act(async () => void (await import("../lib/friends/texts")));
    await settle();
  }

  it("is a press away from the lobby, from the rooms of the other games and from a pyramid", async () => {
    fake.classic = true;
    fake.pyramidDay.mockResolvedValue({ ok: false, status: 404, error: "not_found" });
    for (const way of [[], ["classic rooms"], ["pyramid", "practice hard"]]) {
      await mount(SIGNED_IN);
      for (const step of way) await press(step);
      await called();
      await press("Accept Anna");
      expect(shown().dataset, way.join()).toMatchObject(TO_TABLE);
      expect(notice()).toBeNull();
      cleanup();
      window.sessionStorage.clear();
      window.history.replaceState(null, "", "/");
    }
  });

  it.each([["Domino Poker", ["play"], "game"], ["Classic Domino", ["classic bots", "play hard"], "classic"]] as const)("over a game of %s against bots the player is asked first, for that game is lost", async (_game, way, there) => {
    fake.classic = true;
    await mount(SIGNED_IN);
    for (const step of way) await press(step);
    await screen.findByTestId("screen");
    await called();
    await press("Accept Anna");
    expect([shown().dataset.screen, notice(), screen.queryByText(LEAVE) === null]).toEqual([there, null, false]);
    await press("Cancel");
    await waitFor(() => expect(screen.queryByText(LEAVE)).toBeNull());
    expect(shown().dataset.screen).toBe(there);
    await called();
    await press("Accept Anna");
    await press("Exit");
    expect(shown().dataset).toMatchObject(TO_TABLE);
    await waitFor(() => expect(screen.queryByText(LEAVE)).toBeNull());
  });

  it("over the league's table nobody is asked: its game waits", async () => {
    window.sessionStorage.setItem("domino-poker-screen", `league-table ${Date.now() + 60_000}`);
    await mount(SIGNED_IN);
    expect((await screen.findByTestId("screen")).dataset.screen).toBe("league-table");
    await called();
    await press("Accept Anna");
    expect(screen.queryByText(LEAVE)).toBeNull();
    expect(shown().dataset).toMatchObject(TO_TABLE);
    expect(fake.sendLeague.mock.calls.at(-1)).toEqual([{ type: "LEAGUE_LEAVE" }]);
  });

  it("a game that has its result is not lost: nobody is asked", async () => {
    await mount(SIGNED_IN);
    await press("play");
    await press("finish first");
    await called();
    await press("Accept Anna");
    expect(shown().dataset).toMatchObject(TO_TABLE);
    // The next game is one to lose again.
    await press("play bots instead");
    await called();
    await press("Accept Anna");
    expect(screen.queryByText(LEAVE)).not.toBeNull();
  });

  it("nor is a match of Classic Domino that has its result, until the next one is dealt", async () => {
    fake.classic = true;
    for (const [steps, isAsked] of [[["classic result"], false], [["classic result", "classic again"], true]] as const) {
      await mount(SIGNED_IN);
      for (const step of ["classic bots", "play hard", ...steps]) await press(step);
      await called();
      await press("Accept Anna");
      expect(screen.queryByText(LEAVE) !== null, steps.join()).toBe(isAsked);
      expect(shown().dataset.screen).toBe(isAsked ? "classic" : TO_TABLE.screen);
      cleanup();
      window.sessionStorage.clear();
      window.history.replaceState(null, "", "/");
    }
  });

  it("does not come over a game with others: a match, a room of Classic Domino, a table of the cup", async () => {
    fake.classic = true;
    for (const [there, begin] of [
      ["mp-lobby", () => ((fake.room = { status: "IN_GAME", seats }), press("multiplayer"))],
      ["classic-rooms", async () => (await press("classic rooms"), press("sit down"))],
      ["cup-table", async () => undefined]
    ] as const) {
      if (there === "cup-table") fake.table = { kind: "table", shown: "seat", ownMatch: "playing" };
      await mount(SIGNED_IN);
      await begin();
      expect(shown().dataset.screen).toBe(there);
      await called();
      expect(notice(), there).toBeNull();
      cleanup();
      fake.room = undefined;
      window.sessionStorage.clear();
      window.localStorage.clear();
      window.history.replaceState(null, "", "/");
    }
  });

  it.each([["waits at another table", { status: "WAITING", seats }], ["looks on at a match of others", { status: "IN_GAME", seats: [{ kind: "human", displayId: "Ben" }] }]])("comes while the player %s", async (_where, room) => {
    fake.room = room;
    await mount(SIGNED_IN);
    await press("multiplayer");
    await called();
    expect(notice()).not.toBeNull();
  });

  it("on a phone comes in the lobby, and not over a table, where there is no room for it", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("portrait"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await mount(SIGNED_IN);
    await called();
    expect(notice()?.getAttribute("data-place")).toBe("lobby");
    await press("play");
    await waitFor(() => expect(notice()).toBeNull());
  });
});

describe("the way from the league's window to its table", () => {
  const atWindow = async () => {
    window.history.replaceState(null, "", "/#league");
    await mount(SIGNED_IN);
    expect(shown().dataset).toMatchObject({ screen: "lobby", league: "open" });
  };

  it("leads back to the window when the table is left", async () => {
    await atWindow();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    onTestFinished(() => back.mockRestore());
    await press("play league");
    expect((await screen.findByTestId("screen")).dataset.screen).toBe("league-table");
    expect(window.history.state).toMatchObject({ leagueGame: true });
    expect(fake.holds).toEqual(["league"]);
    await press("leave league");
    expect(shown().dataset).toMatchObject({ screen: "lobby", league: "open" });
    expect(back, "its entry in the history goes with it").toHaveBeenCalledOnce();
  });

  it("leads back to it by the browser's own Back too: the game waits", async () => {
    await atWindow();
    await press("play league");
    await screen.findByTestId("screen");
    await act(async () => {
      window.history.replaceState(null, "", "/#league");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(shown().dataset).toMatchObject({ screen: "lobby", league: "open" });
    expect(fake.holds).toEqual([]);
  });

  it("is not there for who is called to their table in the cup", async () => {
    fake.cup = IN_THE_CUP;
    fake.table.ownMatch = "playing";
    await atWindow();
    expect(screen.queryByRole("button", { name: "play league" })).toBeNull();
  });
});

describe("the league's table", () => {
  const KEPT = "domino-poker-screen";
  const sent = () => fake.sendLeague.mock.calls.map(([frame]: { type: string }[]) => frame!.type);
  const tell = (frame: object) => act(async () => fake.leagueFrame(frame));
  /** The page is loaded in a tab that was at the table, whose game has some time left. */
  const loadedThere = async (auth: FakeAuth = SIGNED_IN, left = 60_000) => {
    window.sessionStorage.setItem(KEPT, `league-table ${Date.now() + left}`);
    return mount(auth);
  };

  it("is come back to by a page that is loaded again in the middle of a game, as often as it is", async () => {
    await loadedThere();
    expect((await screen.findByTestId("screen")).dataset).toMatchObject({ screen: "league-table", player: "Marta", hasGame: "true" });
    expect(fake.holds).toEqual(["league"]);
    expect(sent()).toEqual(["LEAGUE_OPEN"]);
    expect(reloadGate.isOpen()).toBe(true);

    window.sessionStorage.clear();
    await tell({ ...tableFrame({ currentRound: 3 }), serverNow: 1_000, dayEndsAt: 61_000 });
    expect(shown().dataset.round).toBe("3");
    const kept = window.sessionStorage.getItem(KEPT);
    cleanup();
    expect(fake.holds).toEqual([]);
    window.sessionStorage.setItem(KEPT, String(kept));
    await mount(SIGNED_IN);
    expect(fake.holds).toEqual(["league"]);
  });

  it("is not come back to once the day of its game is over, which would begin another", async () => {
    await loadedThere(SIGNED_IN, -1);
    expect(shown().dataset.screen).toBe("lobby");
    expect(sent()).toEqual([]);
  });

  it("waits until it is known who the player is, and is left when that is nobody", async () => {
    const page = await loadedThere({ ...SIGNED_IN, status: "loading", token: null });
    expect(fake.holds).toEqual([]);
    expect((await screen.findByTestId("screen")).dataset).toMatchObject({ screen: "league-table", hasGame: "false" });
    await page.become(SIGNED_IN);
    expect(fake.holds).toEqual(["league"]);

    await page.become(GUEST);
    expect(shown().dataset.screen).toBe("lobby");
    expect(fake.holds).toEqual([]);
    expect(window.sessionStorage.getItem(KEPT)).toBe("lobby");
  });

  it("is left for the lobby when the player says so, and is not come back to by itself", async () => {
    await loadedThere();
    await screen.findByTestId("screen");
    await tell(tableFrame({ currentRound: 3 }));
    await press("leave league");
    expect(shown().dataset.screen).toBe("lobby");
    expect(sent().at(-1)).toBe("LEAGUE_LEAVE");
    expect(fake.holds).toEqual([]);
    expect(window.sessionStorage.getItem(KEPT)).toBe("lobby");
  });

  it("gives way to another table of the player's: a room of Domino Poker, of Classic Domino, a table of the cup", async () => {
    fake.classic = true;
    fake.fives = true;
    fake.room = { status: "WAITING", seats: [{ kind: "human", displayId: "Marta" }] };
    await loadedThere();
    expect(shown().dataset.screen).toBe("mp-lobby");
    expect(sent().at(-1)).toBe("LEAGUE_LEAVE");
    expect(fake.holds).toEqual([]);
    expect(window.sessionStorage.getItem(KEPT)).toBe("mp-lobby");
    cleanup();

    fake.room = undefined;
    await loadedThere();
    await act(async () => {
      fake.leagueFrame(tableFrame());
      fake.classicFrame(roomFrame({ rules: "fives" }));
    });
    await settle();
    expect(window.sessionStorage.getItem(KEPT)).toBe("lobby");
    expect(shown().dataset).toMatchObject({ screen: "classic-rooms", game: "fives" });
    expect(fake.holds).toEqual([]);
    cleanup();
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();

    await loadedThere();
    fake.table = { kind: "table", shown: "seat", ownMatch: "playing" };
    await act(async () => fake.cupFrame(seatFrame()));
    await settle();
    expect(shown().dataset.screen).toBe("cup-table");
    expect(fake.holds).toEqual([]);
  });
});

describe("the cup's tables", () => {
  it("shows the player's cup table over the lobby, then lands back in the cup's arena", async () => {
    fake.table = { kind: "table", shown: "seat", ownMatch: "playing" };
    const view = await mount(SIGNED_IN);
    expect(shown().dataset.screen).toBe("cup-table");
    // The table's messages know a player by the public key, so the screen is told that one.
    expect(shown().dataset.viewer).toBe(PUBLIC_KEY);
    expect(reloadGate.isOpen()).toBe(false);
    expect(window.location.hash).toBe("");
    fake.table = { kind: "none", shown: null, ownMatch: "none" };
    await view.become(SIGNED_IN);
    expect(shown().dataset.screen).toBe("lobby");
    expect(shown().dataset.arena).toBe("open");
    expect(window.location.hash).toBe("#cup");
    expect(reloadGate.isOpen()).toBe(true);
  });

  it("calls the player from the rooms of any game to their next match", async () => {
    fake.classic = true;
    for (const rooms of ["multiplayer", "classic rooms"]) {
      fake.cup = IN_THE_CUP;
      const view = await mount(SIGNED_IN);
      await press(rooms);
      expect(shown().dataset.screen, rooms).not.toBe("lobby");
      fake.table = { kind: "table", shown: "seat", ownMatch: "playing" };
      await view.become(SIGNED_IN);
      expect(shown().dataset.screen, rooms).toBe("cup-table");
      cleanup();
      fake.table = { kind: "none", shown: null, ownMatch: "none" };
      window.sessionStorage.clear();
      window.history.replaceState(null, "", "/");
    }
  });

  it("lets a player who has left their match to the autopilot be in the multiplayer rooms", async () => {
    fake.cup = IN_THE_CUP;
    fake.table.ownMatch = "playing";
    const view = await mount(SIGNED_IN);
    await press("multiplayer");
    await view.become(SIGNED_IN);
    expect(shown().dataset.screen).toBe("mp-lobby");
  });

  it("has the coins that are paid while the table is shown in the purse, and asks for it when the line was lost meanwhile", async () => {
    fake.table = { kind: "table", shown: "seat", ownMatch: "playing" };
    await mount(SIGNED_IN);
    const line = StubSocket.last.up();
    const opens = () => act(() => line.emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: {} }));
    opens();
    fake.refresh.mockClear();
    act(() => line.emit({ type: "SOCIAL_COINS", balance: 220_000, by: "cup" }));
    expect(shown().dataset.screen).toBe("cup-table");
    expect(fake.applyBalance.mock.calls).toEqual([[220_000]]);
    expect(fake.refresh).not.toHaveBeenCalled();
    opens();
    expect(fake.refresh).toHaveBeenCalledOnce();
  });

  it("leaves an arena already open as it is when the table goes", async () => {
    window.history.replaceState(null, "", "/#cup");
    fake.table = { kind: "table", shown: "watch", ownMatch: "none" };
    const view = await mount(SIGNED_IN);
    const entries = window.history.length;
    fake.table = { kind: "none", shown: null, ownMatch: "none" };
    await view.become(SIGNED_IN);
    expect(shown().dataset.arena).toBe("open");
    expect(window.history.length).toBe(entries);
  });

  it("tells the cup's tables who plays: nobody while the session loads, then the account or the guest", async () => {
    const view = await mount({ ...GUEST, status: "loading" });
    expect(fake.tableIdentity).toBeNull();
    await view.become(SIGNED_IN);
    expect(fake.tableIdentity).toBe("authenticated:u1");
    await view.become(GUEST);
    expect(fake.tableIdentity).toBe("anonymous:");
  });

  it("does not open the arena when no table was shown", async () => {
    await mount(SIGNED_IN);
    expect(shown().dataset.arena).toBe("closed");
  });
});

describe("the language", () => {
  it("starts in English and sets the page's language", async () => {
    await mount();
    expect(shown().dataset.locale).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it("starts in the language kept on this device", async () => {
    window.localStorage.setItem("domino-poker-locale", "lv");
    await mount();
    expect(shown().dataset.locale).toBe("lv");
    expect(shown().dataset.langLabel).toBe("lv");
    expect(document.documentElement.lang).toBe("lv");
  });

  it("starts in the browser's language when none was picked, and keeps no choice for the player", async () => {
    const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE", "en"]);
    onTestFinished(() => languages.mockRestore());
    const view = await mount({ ...GUEST, status: "loading" });
    expect(shown().dataset.locale).toBe("de");
    expect(document.documentElement.lang).toBe("de");
    expect(window.localStorage.getItem("domino-poker-locale")).toBeNull();
    await view.become({ ...SIGNED_IN, language: "es" });
    expect(shown().dataset.locale).toBe("es");
  });

  it("ignores a kept value that is no language", async () => {
    window.localStorage.setItem("domino-poker-locale", "klingon");
    await mount();
    expect(shown().dataset.locale).toBe("en");
  });

  it("keeps a picked language on the device, and on the account only when signed in", async () => {
    await mount();
    await press("pick de");
    expect(shown().dataset.locale).toBe("de");
    expect(document.documentElement.lang).toBe("de");
    expect(window.localStorage.getItem("domino-poker-locale")).toBe("de");
    expect(fake.setLanguage).not.toHaveBeenCalled();
    cleanup();
    await mount(SIGNED_IN);
    await press("pick de");
    expect(fake.setLanguage).toHaveBeenCalledWith("de");
  });

  it("takes the account's language when the session arrives, and keeps it on the device", async () => {
    const view = await mount({ ...GUEST, status: "loading" });
    expect(shown().dataset.locale).toBe("en");
    await view.become({ ...SIGNED_IN, language: "es" });
    expect(shown().dataset.locale).toBe("es");
    expect(window.localStorage.getItem("domino-poker-locale")).toBe("es");
  });

  it("does not take a language from a session that is not signed in, nor one it does not know", async () => {
    const view = await mount({ ...GUEST, language: "es" });
    expect(shown().dataset.locale).toBe("en");
    await view.become({ ...SIGNED_IN, language: "xx" });
    expect(shown().dataset.locale).toBe("en");
  });

  it("gives a new account the language shown when it registers", async () => {
    window.localStorage.setItem("domino-poker-locale", "lv");
    await mount();
    await press("register");
    expect(fake.register).toHaveBeenCalledWith({ username: "new" });
    expect(fake.setLanguage).toHaveBeenCalledWith("lv");
  });

  it("gives a failed registration no language", async () => {
    fake.register.mockResolvedValue({ ok: false, status: 409, error: "taken" });
    await mount();
    await press("register");
    expect(fake.setLanguage).not.toHaveBeenCalled();
  });
});

describe("the bot difficulty", () => {
  it("starts at the kept difficulty and keeps a new pick on the device", async () => {
    window.localStorage.setItem("domino-poker-difficulty", "hard");
    await mount();
    expect(shown().dataset.difficulty).toBe("hard");
    await press("pick epic");
    expect(shown().dataset.difficulty).toBe("epic");
    expect(window.localStorage.getItem("domino-poker-difficulty")).toBe("epic");
  });

  it("ignores a kept value that is no difficulty", async () => {
    window.localStorage.setItem("domino-poker-difficulty", "godlike");
    await mount();
    expect(shown().dataset.difficulty).toBe("medium");
  });
});

describe("the account's theme", () => {
  function keepTheme(id: string): void {
    window.localStorage.setItem("domino-poker-theme", id);
    document.documentElement.dataset.theme = id;
  }

  it("drops a paid theme for a guest", async () => {
    keepTheme("rain");
    await mount(GUEST);
    expect(window.localStorage.getItem("domino-poker-theme")).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("keeps a paid theme the account owns", async () => {
    keepTheme("rain");
    fake.fetchOwned.mockResolvedValue({ ok: true, data: { owned: ["theme.rain"] } });
    await mount(SIGNED_IN);
    expect(fake.fetchOwned).toHaveBeenCalledWith("token-1");
    expect(window.localStorage.getItem("domino-poker-theme")).toBe("rain");
    expect(document.documentElement.dataset.theme).toBe("rain");
  });

  it("drops a paid theme the account does not own", async () => {
    keepTheme("rain");
    await mount(SIGNED_IN);
    expect(window.localStorage.getItem("domino-poker-theme")).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("leaves the theme alone while the session is unknown, or when the owned items cannot be read", async () => {
    keepTheme("rain");
    const view = await mount({ ...GUEST, status: "loading" });
    expect(window.localStorage.getItem("domino-poker-theme")).toBe("rain");
    fake.fetchOwned.mockResolvedValue({ ok: false, status: 500, error: "request_failed" });
    await view.become(SIGNED_IN);
    expect(window.localStorage.getItem("domino-poker-theme")).toBe("rain");
  });

  it("ignores the owned items of an account that is no longer signed in", async () => {
    keepTheme("rain");
    let answerFirst: (value: unknown) => void = () => undefined;
    fake.fetchOwned.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    fake.fetchOwned.mockResolvedValueOnce({ ok: true, data: { owned: ["theme.rain"] } });
    const view = await mount(SIGNED_IN);
    await view.become({ ...SIGNED_IN, user: { id: "u2", username: "Juris", avatar: "avatar-02", avatarVersion: 0 } });
    expect(window.localStorage.getItem("domino-poker-theme")).toBe("rain");
    await act(async () => {
      answerFirst({ ok: true, data: { owned: [] } });
    });
    await settle();
    expect(window.localStorage.getItem("domino-poker-theme")).toBe("rain");
    expect(document.documentElement.dataset.theme).toBe("rain");
  });

  it("checks again when the account changes", async () => {
    const view = await mount(SIGNED_IN);
    expect(fake.fetchOwned).toHaveBeenCalledTimes(1);
    await view.become({ ...SIGNED_IN, user: { id: "u2", username: "Juris", avatar: "avatar-02", avatarVersion: 0 } });
    expect(fake.fetchOwned).toHaveBeenCalledTimes(2);
  });
});

describe("the single-player reward", () => {
  it("asks for a reward token at the start and records a won game, showing the coins and refreshing the tasks", async () => {
    await mount(SIGNED_IN);
    await press("pick epic");
    await press("play");
    expect(fake.spStart).toHaveBeenCalledWith("token-1", "epic", 7);
    await screen.findByTestId("screen");
    expect(shown().dataset.award).toBe("null");
    await press("finish first");
    expect(fake.spComplete).toHaveBeenCalledWith("token-1", {
      gameToken: "game-1",
      placement: 1,
      bidMet: 2,
      bidExceeded: 1,
      bidMissed: 0
    });
    expect(shown().dataset.award).toBe("50");
    await press("back to lobby");
    expect(shown().dataset.tasksSignal).toBe("1");
  });

  it("records a game only once", async () => {
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    await press("finish first");
    expect(fake.spComplete).toHaveBeenCalledTimes(1);
  });

  it("refreshes the tasks without showing coins when the game earned none", async () => {
    fake.spComplete.mockResolvedValue({ ok: true, data: { coinsAwarded: 0 } });
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    expect(shown().dataset.award).toBe("null");
    await press("back to lobby");
    expect(shown().dataset.tasksSignal).toBe("1");
  });

  it("records nothing when the start was refused or the record failed", async () => {
    fake.spStart.mockResolvedValue({ ok: false, status: 500, error: "request_failed" });
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    expect(fake.spComplete).not.toHaveBeenCalled();
    await press("back to lobby");
    fake.spStart.mockResolvedValue({ ok: true, data: { gameToken: "game-2" } });
    fake.spComplete.mockResolvedValue({ ok: false, status: 500, error: "request_failed" });
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    expect(shown().dataset.award).toBe("null");
    await press("back to lobby");
    expect(shown().dataset.tasksSignal).toBe("0");
  });

  it("asks for the weekly boss room's own token", async () => {
    await mount(SIGNED_IN);
    await press("weekly boss");
    expect(fake.spStart).toHaveBeenCalledWith("token-1", "epic", 30, "weekly_bosses");
  });

  it("gives a guest no reward: no token, no record", async () => {
    await mount(GUEST);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    expect(fake.spStart).not.toHaveBeenCalled();
    expect(fake.spComplete).not.toHaveBeenCalled();
  });

  it.each([0, 5])("records no placement %i, outside 1 to 4", async (placement) => {
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press(`finish ${placement}`);
    expect(fake.spComplete).not.toHaveBeenCalled();
  });

  it("records the fourth place", async () => {
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish 4");
    expect(fake.spComplete).toHaveBeenCalledWith("token-1", expect.objectContaining({ placement: 4 }));
  });

  it("shows a single coin", async () => {
    fake.spComplete.mockResolvedValue({ ok: true, data: { coinsAwarded: 1 } });
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    expect(shown().dataset.award).toBe("1");
  });

  it("records nothing, and fails nowhere, for a game started as a guest that ends signed in", async () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", onError);
    const view = await mount(GUEST);
    await press("play");
    await screen.findByTestId("screen");
    await view.become(SIGNED_IN);
    await press("finish first");
    window.removeEventListener("error", onError);
    expect(fake.spComplete).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  });

  it.each([
    ["is still asking", "loading"],
    ["got no answer", "anonymous"]
  ] as const)("counts a game begun while the page %s who the player is once, for the account whose token it had", async (_, status) => {
    const view = await mount({ ...GUEST, status, token: "token-1" });
    await press("play");
    expect((await screen.findByTestId("screen")).dataset.player).toBe("You");
    await view.become(SIGNED_IN);
    expect(shown().dataset).toMatchObject({ screen: "game", player: "Marta" });
    await press("finish first");
    await press("finish first");
    expect(fake.spStart).toHaveBeenCalledTimes(1);
    expect(fake.spComplete.mock.calls).toEqual([["token-1", expect.objectContaining({ gameToken: "game-1" })]]);
  });

  it("records nothing for a player who is signed out in the middle of a game", async () => {
    const view = await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await view.become(GUEST);
    expect(shown().dataset).toMatchObject({ screen: "game", player: "You" });
    await press("finish first");
    expect(fake.spComplete).not.toHaveBeenCalled();
    expect(shown().dataset.award).toBe("null");
  });

  it("clears the last game's coins when a new game starts", async () => {
    await mount(SIGNED_IN);
    await press("play");
    await screen.findByTestId("screen");
    await press("finish first");
    expect(shown().dataset.award).toBe("50");
    await press("back to lobby");
    await press("play");
    await screen.findByTestId("screen");
    expect(shown().dataset.award).toBe("null");
  });
});
