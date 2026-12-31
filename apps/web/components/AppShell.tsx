"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { Rules } from "@domino-poker/core/classic";
import type { Level as PyramidLevel } from "@domino-poker/core/pyramid";
import { BOSS_TICKET_ROUNDS, titleForWins } from "@domino-poker/shared";

import { AuthDialog, type AuthDialogProps } from "./auth/AuthDialog";
import { ResetPasswordScreen } from "./auth/ResetPasswordScreen";
import { TicketOutcome } from "./boss/TicketOutcome";
import type { Person } from "./classic/ClassicSeats";
import { CalledToTable } from "./friends/CalledToTable";
import { useLinkReason } from "./friends/LinkWindows";
import { LobbyScreen } from "./LobbyScreen";
import { MultiplayerLobby } from "./MultiplayerLobby";
import { Notices } from "./notices/Notices";
import type { BossMatch } from "../lib/boss/bosses";
import type { StartedTicket } from "../lib/boss/ticketStore";
import { useBossArena, type BossArenaState } from "../lib/boss/useBossArena";
import { useBossTickets, type BossTickets } from "../lib/boss/useBossTickets";
import { avatarUrl } from "../lib/auth/avatarUrl";
import { titleLabel } from "../lib/auth/titleLabel";
import { useAuthUser, type UseAuthUser } from "../lib/auth/useAuthUser";
import { CupTableScreen } from "./cup/table/CupTableScreen";
import { createBrowserConnection } from "../lib/live/browserConnection";
import { LiveConnectionProvider, useLiveConnection } from "../lib/live/LiveConnection";
import { startGlassSettings } from "../lib/glass/settings";
import { startLiquidGlass } from "../lib/glass/liquidGlass";
import { hasEyeNow } from "../lib/sp/eyeOwner";
import type { OtherTable } from "../lib/league/gameState";
import { isTableKept, keptTable } from "../lib/league/keptTable";
import { useLeagueAddress, type LeagueAddress } from "../lib/league/useLeagueAddress";
import { useLeagueAhead } from "../lib/league/useLeagueAhead";
import { useLeagueGame, type LeagueSeat } from "../lib/league/useLeagueGame";
import { apiSpStart } from "../lib/sp/spReward";
import type { LobbyGame } from "../lib/classic/lobbyGame";
import type { AppStrings, Locale } from "../lib/i18n";
import { useAccountTheme } from "../lib/shell/useAccountTheme";
import { useBotDifficulty, type ShellDifficulty } from "../lib/shell/useBotDifficulty";
import { useCupStack, type CupStack } from "../lib/shell/useCupStack";
import { useLayerAddress, type LayerAddress } from "../lib/shell/useLayerAddress";
import { useClassicStack, type ClassicShown, type ClassicStack } from "../lib/shell/useClassicStack";
import { sendWaitingRecords } from "../lib/classic/soloRecord";
import { useFriendLink, type FriendLink } from "../lib/friends/useFriendLink";
import { PYRAMID_HASH, PYRAMID_MARKS } from "../lib/pyramid/brand";
import { dayGame, type PyramidGame } from "../lib/pyramid/useDayGame";
import { usePyramidDay, type PyramidDayState } from "../lib/pyramid/usePyramidDay";
import { tutorialPlayerOf } from "../lib/classic/tutorial/experience";
import { useScreenColours } from "../lib/notices/useScreenColours";
import { useInviteLink, useWayToTable, type InviteLink, type Table } from "../lib/shell/useInviteLink";
import type { WordsOnTheWay } from "../lib/shell/onTheWay";
import { useLocale, type ShellLocale } from "../lib/shell/useLocale";
import { useResetLink } from "../lib/shell/useResetLink";
import { useSpReward, type SpReward } from "../lib/shell/useSpReward";
import { SocialLineProvider } from "../lib/social/SocialLineProvider";
import type { Switches } from "../lib/switches/SwitchBoard";
import { SwitchesProvider } from "../lib/switches/SwitchesProvider";
import { useSwitches } from "../lib/switches/useSwitches";
import { usePurseNews, useTeamAhead } from "../lib/teams/ownTeam";
import { useTeamsAddress, type TeamsAddress } from "../lib/teams/teamLink";
import { EarnedTitleContext, LoadoutContext, NOTHING_WORN } from "../lib/store/LoadoutContext";
import { CoinsContext } from "../lib/store/CoinsContext";
import { OwnedContext } from "../lib/store/OwnedContext";
import { LIGHTNING } from "../lib/slam/strike";
import { shopTexts } from "../lib/store/texts";
import { usePlayerStore, type UsePlayerStore } from "../lib/store/usePlayerStore";
import { useAssetsAhead, type CodeAhead } from "../lib/preload/useAssetsAhead";
import { useOwnCardAhead } from "../lib/profile/useOwnCardAhead";
import { reloadGate, type Place } from "../lib/pwa/reloadGate";
import { readSessionStorage, writeSessionStorage } from "../lib/safeStorage";
import { UpdateContext, WhatsNewContext, type OfferWhatsNew } from "../lib/update/UpdateContext";
import { useProtocolMismatch, useUpdate } from "../lib/update/useUpdate";
import { useAudioSettings, type AudioSettings } from "../lib/useAudioSettings";
import { OtherTableWindow } from "./share/InviteWindows";
import { OnTheWay } from "./share/OnTheWay";
import { UpdateBar } from "./UpdateBar";

// SP spēles UI (DominoPokerGame + tā atkarības) code-split ar next/dynamic, lai tas nav
// sākotnējā lobby bundle — lobby paliek viegls/ātri hidratējams. (Smagais ISMCTS bots pats
// jau dzīvo atsevišķā Web Worker bundle-ā, sk. apps/web/lib/bot/botWorker.ts.)
const loadGame = () => import("./DominoPokerGame").then((module) => module.DominoPokerGame);
const DominoPokerGame = dynamic(loadGame, { ssr: false });
// Classic Domino: its own chunks, loaded only when its screens open (never without its switch).
// The bots' table is asked for when its setup is confirmed, and the lobby stays until it has
// come (`useClassicStack`), so no empty page stands between the two.
const loadClassicScreen = () => import("./classic/ClassicScreen").then((module) => module.ClassicScreen);
type ClassicTable = Awaited<ReturnType<typeof loadClassicScreen>>;
// The Daily Pyramid's table likewise: asked for with the first pyramid.
const loadPyramidScreen = () => import("./pyramid/PyramidScreen").then((module) => module.PyramidScreen);
const ClassicRoomsScreen = dynamic(
  () => import("./classic/rooms/ClassicRoomsScreen").then((module) => module.ClassicRoomsScreen),
  { ssr: false }
);

// The weekly league's table comes when it is gone to: its words, in every language, are its own.
const LeagueTableScreen = dynamic(() => import("./league/LeagueTableScreen").then((module) => module.LeagueTableScreen), { ssr: false });

const CODE_AHEAD: CodeAhead = { game: loadGame, teams: () => Promise.all([import("./teams/TeamsLayer"), import("../lib/teams/newsTexts")]), league: () => import("./league/LeagueLayer") };

/** The screens the player moves between. */
type AppScreen = "lobby" | "game" | "mp-lobby" | "league-table" | Shown<"pyramid">;

const defaultRoundCount = 7;

/** Speciālās SP istabas konfigurācija (spēle pret bosiem). `null` = parasta SP spēle. */
type SpSpecial = {
  readonly rounds: number;
  readonly bossMatch: BossMatch;
  /** Played on this ticket, for points: nothing of the game goes to the rewards, the tasks or the statistics. */
  readonly ticket?: StartedTicket;
};

/** Saglabā, vai lietotājs bija MP lobby/spēlē, lai pēc refresh atgrieztos turp
 *  (tad MP klients pārsavienojas un serveris atjauno istabu/spēli — Fāze 9.2).
 *  Lieto `sessionStorage` (NE local): tas pārdzīvo tās pašas cilnes refresh, bet
 *  jauna sesija/cilne vienmēr sākas ar SP galveno lobby (noklusējums). Citādi MP
 *  lobby kļūtu par pastāvīgo sākuma ekrānu. */
const screenStorageKey = "domino-poker-screen";

/**
 * Aplikācijas čaula: ekrānu maršrutēšana (lobby / SP spēle / MP lobby / paroles
 * atjaunošana) + sesijas persistence (locale `localStorage`, ekrāna `sessionStorage`
 * atjaunošana, `#reset` tokens). Lobby UI dzīvo `LobbyScreen`; šeit paliek tikai
 * čaulas līmeņa state un efekti.
 */
export function AppShell({ onTheWay }: { readonly onTheWay?: WordsOnTheWay }) {
  const auth = useAuthUser();
  // The one connection of the games lives above every screen, so the multiplayer
  // lobby and the Weekly Cup share one socket. The social line beside it is another.
  const [connection] = useState(createBrowserConnection);
  return (
    <LiveConnectionProvider connection={connection} token={auth.token}>
      <SocialLineProvider token={auth.token}>
        <SwitchesProvider>
          <AppScreens auth={auth} onTheWay={onTheWay} />
        </SwitchesProvider>
      </SocialLineProvider>
    </LiveConnectionProvider>
  );
}

function AppScreens({ auth, onTheWay }: { readonly auth: UseAuthUser; readonly onTheWay: WordsOnTheWay | undefined }) {
  const [screen, setScreen] = useState<AppScreen>("lobby");
  const [selectedRoundCount, setSelectedRoundCount] = useState(defaultRoundCount);
  const bots = useBotDifficulty();
  const reset = useResetLink();
  const invite = useInviteLink();
  // Speciālā SP istaba (nedēļas boss uzdevumi): `null` = parasta spēle. Nosaka botu uzvedības +
  // raundus + epic budžetu, NEpārrakstot lietotāja pastāvīgo grūtību/raundu izvēli.
  const [spSpecial, setSpSpecial] = useState<SpSpecial | null>(null);
  /** The game on the screen has its result: to leave it loses nothing. */
  const [hasGameEnded, setHasGameEnded] = useState(false);
  const sp = useSpReward(auth.getToken);
  const cupStack = useCupStack(auth, screen === "lobby");
  const bossArena = useBossArena();
  const bossTickets = useBossTickets(auth, bossArena.open && screen === "lobby");
  const pyramidLayer = useLayerAddress(PYRAMID_HASH, PYRAMID_MARKS);
  const teamsLayer = useTeamsAddress();
  const shellLocale = useLocale(auth);
  const { register, ...friendLink } = useFriendLink({ auth, register: shellLocale.register, isPersonal: invite.isPersonal, isOnTheWay: invite.table !== null });
  const classic = useClassicStack(loadClassicScreen, auth.getToken);
  const store = usePlayerStore(auth);
  const switches = useSwitches();
  useAccountTheme(auth.status, store);
  const owned = useMemo(() => ({ owned: store.owned, load: store.load }), [store.owned, store.load]);
  const { status: authStatus, balance, refresh } = auth;
  const coins = useMemo(() => ({ signedIn: authStatus === "authenticated", balance, refresh }), [authStatus, balance, refresh]);
  const audio = useAudioSettings(store.worn?.loadout.sound);
  const connection = useLiveConnection();
  const update = useUpdate(connection);
  const mismatch = useProtocolMismatch(connection, update.checkNow);
  const updateView = useMemo(() => ({ ...update, locale: shellLocale.locale }), [update, shellLocale.locale]);
  // The lobby's way to open "What's new", while it can: the update's bar offers it.
  const [openWhatsNew, setOpenWhatsNew] = useState<(() => void) | null>(null);
  const offerWhatsNew = useCallback<OfferWhatsNew>((open) => setOpenWhatsNew(() => open), []);

  // Logu stikls: pielieto spēlētāja iestatījumus (arī no vecajām izvēlēm) un, ja stikls
  // ir ieslēgts, palaiž lēcas runtime, kas lauž fonu zem visiem logiem (sk. `lib/glass/`).
  useEffect(() => {
    startGlassSettings();
    return startLiquidGlass();
  }, []);

  // Pēc refresh atgriežamies MP lobby, ja lietotājs tur bija — tad MultiplayerLobby
  // mountējas, MP klients pārsavienojas, un serveris atjauno istabu/spēli (9.2).
  // To the league's table likewise.
  useEffect(() => {
    const kept = readSessionStorage(screenStorageKey);
    if (kept === "mp-lobby") setScreen("mp-lobby");
    else if (isTableKept(kept, Date.now())) setScreen("league-table");
  }, []);

  // Fāze 3: atgriežoties galvenajā lobby (piem. pēc MP spēles), pārlādē profila
  // statistiku no servera. Anonīmam `refresh` ir no-op.
  const refreshAuth = auth.refresh;
  useEffect(() => {
    if (screen === "lobby") {
      refreshAuth();
    }
  }, [screen, refreshAuth]);
  usePurseNews(auth);

  const shown = shownScreen(reset.token, screen, cupStack.atCupTable, classic.shown);

  useScreenColours();
  useAssetsAhead(store, { team: useTeamAhead(auth), league: useLeagueAhead(auth) }, shown.kind === "lobby", CODE_AHEAD);
  useOwnCardAhead(auth, store.worn?.public, shown.kind === "lobby");

  const atLobby = shown.kind === "lobby";
  const pyramidDay = usePyramidDay(auth, atLobby, pyramidLayer.open);
  // The table's code comes while there is a connection: practice works without one.
  const isTableAhead = atLobby && pyramidLayer.open && pyramidDay.data.status === "ready";
  useEffect(() => {
    if (isTableAhead) void loadPyramidScreen().catch(() => undefined);
  }, [isTableAhead]);
  useEffect(() => {
    if (atLobby) sendWaitingRecords();
  }, [atLobby]);

  // A new version loads the page again only where nothing of the player's is lost
  // (`reloadGate`); a dialog over the lobby holds it by itself (`Dialog`).
  const place = reloadPlace(shown, mismatch);
  useEffect(() => {
    reloadGate.setPlace(place);
    return () => reloadGate.setPlace("unknown");
  }, [place]);

  const startGame = (special: SpSpecial | null, ask: Parameters<SpReward["begin"]>[0]) => {
    audio.play("uiClick");
    // Fāze 2: ielogotam pieprasām vienreizēju balvas tokenu (grūtība momentuzņemta
    // serverī). Anonīmam izlaižam — spēlē, bet nesaņem neko.
    sp.begin(ask);
    openGame(special);
  };
  const openGame = (special: SpSpecial | null): void => {
    setSpSpecial(special);
    setHasGameEnded(false);
    setScreen("game");
  };
  const exitGame = (): void => {
    bossArena.leaveGame();
    setScreen("lobby");
  };

  // A ticket's game begins when the server has answered: only if the player is still where they asked for it.
  const isAtLobby = useRef(true);
  isAtLobby.current = shown.kind === "lobby";
  const beginTicketGame = (ticket: StartedTicket): boolean => {
    if (!isAtLobby.current) return false;
    bossArena.enterGame();
    openGame({ rounds: BOSS_TICKET_ROUNDS, bossMatch: { kind: ticket.tier }, ticket });
    return true;
  };

  // A pyramid's table takes the place of its own layer only: not of what the player went to meanwhile.
  const isAtPyramidLayer = useRef(false);
  isAtPyramidLayer.current = atLobby && pyramidLayer.open;
  /** The last press counts, until the day is asked for: its clock runs then, and its table has to come up. */
  const pyramidPress = useRef({ nth: 0, isOpening: false });
  const beginPyramid = async (ask: () => Promise<PyramidGame | null>): Promise<void> => {
    const press = pyramidPress.current;
    if (press.isOpening) return;
    audio.play("uiClick");
    const nth = ++press.nth;
    const isWanted = () => isAtPyramidLayer.current && nth === press.nth;
    const table = await pyramidDay.bring(loadPyramidScreen, isWanted);
    if (table === null || !isWanted()) return;
    press.isOpening = true;
    try {
      const game = await ask();
      if (game === null || !isWanted()) return;
      pyramidLayer.enterGame();
      setScreen({ kind: "pyramid", table, game });
    } finally {
      press.isOpening = false;
    }
  };

  const exitPyramid = (): void => {
    pyramidLayer.leaveGame();
    setScreen("lobby");
  };

  const enterMultiplayer = useCallback((): void => {
    writeSessionStorage(screenStorageKey, "mp-lobby");
    setScreen("mp-lobby");
  }, []);
  const leaveMultiplayer = (): void => {
    invite.end();
    writeSessionStorage(screenStorageKey, "lobby");
    setScreen("lobby");
  };

  // The match of the cup is shown over the lobby and the other games' rooms by itself; the multiplayer rooms are left for it.
  const { state: cupTables, ownMatch } = cupStack.cupTable;
  const isCalledToCup = screen === "mp-lobby" && cupTables.shown === "seat" && ownMatch === "playing";
  const answerCup = useRef(leaveMultiplayer);
  answerCup.current = leaveMultiplayer;
  useEffect(() => {
    if (isCalledToCup) answerCup.current();
  }, [isCalledToCup]);

  /** To the screen where the tables of a game are. */
  const openRooms = (game: LobbyGame): void => (game === "poker" ? enterMultiplayer() : classic.lobby?.onOpenRooms(game));

  const leagueWindow = useLeagueAddress(() => leaveLeague(null));
  const enterLeague = (): void => {
    leagueWindow.enterGame();
    setScreen("league-table");
  };
  /** The league's game waits, so its table is left for any other. */
  const leaveLeague = (to: OtherTable | null): void => {
    leagueWindow.leaveGame();
    writeSessionStorage(screenStorageKey, "lobby");
    setScreen("lobby");
    // The cup shows the table of its player over the lobby by itself.
    if (to !== null && to !== "cup") openRooms(to);
  };
  const exitLeague = (): void => leaveLeague(null);
  const league = useLeagueGame(screen === "league-table", auth, leaveLeague);
  const leagueKept = keptTable(league.state);
  useEffect(() => {
    if (leagueKept !== null) writeSessionStorage(screenStorageKey, leagueKept);
  }, [leagueKept]);

  // Who comes to a friend's table goes on to the screen of its game by themselves, unless they play somewhere already.
  const { isAtOther, canAsk, onRoomsSeat } = useWayToTable(invite, { screen: shown.kind, account: auth.status, cup: cupStack.cup.data, ownMatch }, openRooms);
  const { onSeated: tellSeat } = classic;
  const onClassicSeat = useCallback<typeof tellSeat>(
    (seated, rules) => {
      onRoomsSeat(seated);
      tellSeat(seated, rules);
    },
    [onRoomsSeat, tellSeat]
  );

  const goToFriend = (table: Table): void => {
    const exits: Partial<Record<ScreenKind, () => void>> = { game: exitGame, classic: classic.exit, pyramid: exitPyramid, "classic-rooms": classic.exit, "league-table": exitLeague };
    exits[shown.kind]?.();
    invite.ask(table);
  };

  const startPlain = (): void => startGame(null, (token) => apiSpStart(token, bots.difficulty, selectedRoundCount));
  const drawn = renderScreen(shown, {
    audio,
    auth,
    store,
    switches,
    shellLocale,
    bots,
    rounds: selectedRoundCount,
    spSpecial,
    sp,
    cupStack,
    bossArena,
    bossTickets,
    pyramidLayer,
    pyramidDay,
    teamsLayer,
    classic,
    onClassicSeat,
    invite,
    canAsk,
    register,
    friendLink,
    onResetDone: reset.done,
    onRoundCountChange: setSelectedRoundCount,
    // Parasta spēle → notīra jebkuru iepriekšēju boss konfigurāciju.
    onStartSinglePlayer: startPlain,
    /**
     * Palaiž nedēļas uzdevumu speciālo "weekly bosses" istabu (uzd. 3/4 `[Play]`): epic budžets,
     * `weekly_bosses` variants (→ servera skaits) + jauktie boti. Cilvēkam vienmēr epic; NEpārraksta
     * pastāvīgo grūtības/raundu izvēli (glabā `spSpecial`). Anonīmam — spēlē, bet bez balvas tokena.
     */
    onPlayWeeklyBoss: (rounds) => {
      bossArena.enterGame();
      startGame({ rounds, bossMatch: { kind: "weekly" } }, (token) => apiSpStart(token, "epic", rounds, "weekly_bosses"));
    },
    onPlayBossTicket: () => void bossTickets.start(loadGame, beginTicketGame),
    onPlayPyramid: () =>
      beginPyramid(async () => {
        const day = await pyramidDay.open();
        return day && dayGame(day, auth.user?.publicKey ?? null);
      }),
    onPracticePyramid: (level) => void beginPyramid(async () => ({ kind: "practice", level })),
    onPracticeNext: () => setScreen((now) => (typeof now === "string" ? now : { ...now, game: { kind: "practice", level: "normal" } })),
    onExitPyramid: exitPyramid,
    league,
    leagueWindow,
    onEnterLeague: enterLeague,
    onExitLeague: exitLeague,
    onStartMultiplayer: () => {
      audio.play("uiClick");
      enterMultiplayer();
    },
    onExitMultiplayer: leaveMultiplayer,
    onPlayBots: () => {
      leaveMultiplayer();
      startPlain();
    },
    onResult: setHasGameEnded,
    onExitGame: exitGame
  });
  const stayAtOther = (): void => {
    audio.play("uiClick");
    invite.end();
  };
  return (
    <UpdateContext.Provider value={updateView}>
      <UpdateBar stage={update.stage} locale={shellLocale.locale} onWhatsNew={openWhatsNew} />
      <Notices auth={auth} locale={shellLocale.locale} isAtTeams={atLobby && teamsLayer.open} />
      {onTheWay === undefined ? null : <OnTheWay words={onTheWay} locale={shellLocale.locale} place={atLobby ? "lobby" : "rooms"} />}
      <WhatsNewContext.Provider value={offerWhatsNew}>
        <LoadoutContext.Provider value={store.worn?.public ?? NOTHING_WORN}>
          <OwnedContext.Provider value={owned}>
            <CoinsContext.Provider value={coins}>
              <EarnedTitleContext.Provider value={humanProfileOf(auth, shellLocale.labels).title}>
                <CalledToTable
                  audio={audio}
                  labels={shellLocale.labels}
                  locale={shellLocale.locale}
                  screen={shown.kind}
                  canAsk={canAsk}
                  isGameLost={isLostByLeaving(shown.kind, hasGameEnded)}
                  warning={ticketWarning(spSpecial?.ticket, shellLocale.locale)}
                  onGo={goToFriend}
                >
                  {drawn}
                </CalledToTable>
                <OtherTableWindow isOpen={isAtOther} labels={shellLocale.labels} onClose={stayAtOther} />
              </EarnedTitleContext.Provider>
            </CoinsContext.Provider>
          </OwnedContext.Provider>
        </LoadoutContext.Provider>
      </WhatsNewContext.Provider>
    </UpdateContext.Provider>
  );
}

/** The screens that live on the socket: a server with another protocol leaves nothing of them to lose. */
const ON_THE_SOCKET: ReadonlySet<ScreenKind> = new Set(["mp-lobby", "classic-rooms", "cup-table"]);

/** Whether the page may be loaded again at this screen (see `reloadGate`). The league's server keeps every move, and the page comes back to its table. */
function reloadPlace(shown: Shown, mismatch: boolean): Place {
  return shown.kind === "lobby" || shown.kind === "league-table" || isDayGame(shown) || (mismatch && ON_THE_SOCKET.has(shown.kind)) ? "free" : "busy";
}

/** The day's pyramid, whose every move is saved. Practice, and the day's once more after its result, are kept nowhere. */
const isDayGame = (shown: Shown): boolean => shown.kind === "pyramid" && shown.game.kind === "day";

/** What the screens are drawn from: the shell's state, and its ways to change it. */
interface ScreenProps {
  readonly audio: AudioSettings;
  readonly auth: UseAuthUser;
  /** What the account has in the store, and wears. */
  readonly store: UsePlayerStore;
  readonly switches: Switches;
  readonly shellLocale: ShellLocale;
  readonly bots: ShellDifficulty;
  readonly rounds: number;
  readonly spSpecial: SpSpecial | null;
  readonly sp: SpReward;
  readonly cupStack: CupStack;
  /** Whether the Boss Arena is open over the lobby: kept above it, so a game started there comes back to it. */
  readonly bossArena: BossArenaState;
  readonly bossTickets: BossTickets;
  /** Whether the Daily Pyramid's layer is open over the lobby. */
  readonly pyramidLayer: LayerAddress;
  readonly pyramidDay: PyramidDayState;
  /** Whether Teams is open over the lobby, and by whose link. */
  readonly teamsLayer: TeamsAddress;
  readonly classic: ClassicStack<ClassicTable>;
  readonly onClassicSeat: ClassicStack<ClassicTable>["onSeated"];
  /** The table the player is on the way to. */
  readonly invite: InviteLink;
  /** They sit at none, as far as the lobby knows. */
  readonly canAsk: boolean;
  /** The new account keeps the language, and is a friend of whoever's link brought it. */
  readonly register: UseAuthUser["register"];
  readonly friendLink: FriendLink;
  readonly onResetDone: () => void;
  readonly onRoundCountChange: (count: number) => void;
  readonly onStartSinglePlayer: () => void;
  readonly onPlayWeeklyBoss: (rounds: number) => void;
  readonly onPlayBossTicket: () => void;
  readonly onPlayPyramid: () => Promise<void>;
  readonly onPracticePyramid: (level: PyramidLevel) => void;
  /** Practice in place of the day's pyramid, at the table. */
  readonly onPracticeNext: () => void;
  readonly onExitPyramid: () => void;
  /** The player at the league's table. */
  readonly league: LeagueSeat;
  /** Whether the league's window is open over the lobby. */
  readonly leagueWindow: LeagueAddress;
  readonly onEnterLeague: () => void;
  readonly onExitLeague: () => void;
  readonly onStartMultiplayer: () => void;
  readonly onExitMultiplayer: () => void;
  /** From the multiplayer lobby to a game against bots. */
  readonly onPlayBots: () => void;
  /** The game on the screen has its result, or a new one has begun there. */
  readonly onResult: (hasResult: boolean) => void;
  readonly onExitGame: () => void;
}

/** Each screen the shell shows, and what it carries beyond the shell's state. */
interface ScreenParams {
  /** A password-reset link: the form wins over every other screen. */
  readonly reset: { readonly token: string };
  readonly "mp-lobby": object;
  readonly game: object;
  /** The day's game of the weekly league. */
  readonly "league-table": object;
  /** A cup table, shown in place of the lobby. */
  readonly "cup-table": object;
  /** A confirmed match of Classic Domino or All Fives against bots at its table, in place of the lobby (see `useClassicStack`). */
  readonly classic: Omit<Extract<ClassicShown<ClassicTable>, { readonly kind: "bots" }>, "kind">;
  /** The Daily Pyramid's table, in place of the lobby. */
  readonly pyramid: { readonly table: Awaited<ReturnType<typeof loadPyramidScreen>>; readonly game: PyramidGame };
  /** The open rooms of Classic Domino or All Fives, in place of the lobby. */
  readonly "classic-rooms": { readonly game: Rules };
  readonly lobby: object;
}
type ScreenKind = keyof ScreenParams;
type Shown<K extends ScreenKind = ScreenKind> = { readonly [P in K]: { readonly kind: P } & ScreenParams[P] }[K];

/** Which screen the shell's state shows. */
function shownScreen(resetToken: string | null, screen: AppScreen, atCupTable: boolean, classic: ClassicShown<ClassicTable>): Shown {
  if (resetToken !== null) return { kind: "reset", token: resetToken };
  if (screen === "lobby" && atCupTable) return { kind: "cup-table" };
  if (screen === "lobby" && classic.kind === "rooms") return { kind: "classic-rooms", game: classic.rules };
  if (screen === "lobby" && classic.kind === "bots") return { ...classic, kind: "classic" };
  return typeof screen === "string" ? { kind: screen } : screen;
}

/** The screens: one entry each. */
const SCREENS: { readonly [K in ScreenKind]: (screen: Shown<K>, app: ScreenProps) => ReactNode } = {
  reset: (screen, app) => (
    <ResetPasswordScreen
      labels={app.shellLocale.labels}
      token={screen.token}
      playClick={() => app.audio.play("uiClick")}
      onDone={app.onResetDone}
    />
  ),
  "mp-lobby": (_screen, app) => (
    <MultiplayerLobby
      audio={app.audio}
      labels={app.shellLocale.labels}
      authToken={app.auth.token}
      getAuthToken={app.auth.getToken}
      invite={app.invite}
      hasPlayed={(app.auth.stats?.gamesPlayed ?? 0) > 0}
      friendLink={app.friendLink}
      signIn={(onClose, initialTab, more) => <SignInWindow app={app} initialTab={initialTab} onClose={onClose} {...more} />}
      onPlayBots={app.onPlayBots}
      onExit={app.onExitMultiplayer}
    />
  ),
  game: (_screen, app) => singlePlayerGame(app),
  "league-table": (_screen, app) => (
    <LeagueTableScreen seat={app.league} auth={app.auth} audio={app.audio} labels={app.shellLocale.labels} locale={app.shellLocale.locale} onLeave={app.onExitLeague} />
  ),
  "cup-table": (_screen, app) => (
    <CupTableScreen
      api={app.cupStack.cupTable}
      cup={app.cupStack.cup}
      locale={app.shellLocale.locale}
      audio={app.audio}
      labels={app.shellLocale.labels}
      viewerId={app.auth.status === "authenticated" ? (app.auth.user?.publicKey ?? null) : null}
    />
  ),
  classic: (screen, app) => {
    const Table = screen.table;
    return (
      <Table
        me={seatedAs(app)}
        player={tutorialPlayerOf(app.auth)}
        labels={app.shellLocale.labels}
        locale={app.shellLocale.locale}
        audio={app.audio}
        rules={screen.rules}
        level={screen.level}
        target={app.classic.targets[screen.rules]}
        seed={screen.seed}
        dealt={screen.dealt}
        getToken={app.auth.getToken}
        ownsLightning={app.store.owned?.includes(LIGHTNING) ?? false}
        onResult={app.onResult}
        onExit={app.classic.exit}
      />
    );
  },
  pyramid: ({ table: Table, game }, app) => (
    <Table
      game={game}
      serverNow={app.pyramidDay.serverNow}
      results={app.pyramidDay.results}
      onPractice={app.onPracticeNext}
      me={app.auth.status === "authenticated" ? seatedAs(app) : null}
      audio={app.audio}
      labels={app.shellLocale.labels}
      locale={app.shellLocale.locale}
      onLeave={app.onExitPyramid}
    />
  ),
  "classic-rooms": ({ game }, app) => (
    <ClassicRoomsScreen
      game={game}
      account={{
        identity: app.auth.token ?? "guest",
        guest: app.auth.status !== "authenticated",
        player: tutorialPlayerOf(app.auth),
        balance: app.auth.balance,
        refresh: app.auth.refresh
      }}
      labels={app.shellLocale.labels}
      locale={app.shellLocale.locale}
      audio={app.audio}
      coming={{ invite: app.invite, onPlayBots: (rules) => app.classic.lobby?.onStartBots(rules) }}
      onExit={app.classic.exit}
      onSeated={app.onClassicSeat}
    />
  ),
  lobby: (_screen, app) => (
    <LobbyScreen
      audio={app.audio}
      labels={app.shellLocale.labels}
      locale={app.shellLocale.locale}
      auth={{ ...app.auth, register: app.register }}
      store={app.store}
      cup={app.cupStack.cup}
      cupArena={app.cupStack.cupArena}
      cupTable={app.cupStack.cupTable}
      bossArena={app.bossArena}
      bossTickets={app.bossTickets}
      pyramid={{ open: app.pyramidLayer.open, onOpen: app.pyramidLayer.enter, onClose: app.pyramidLayer.leave, day: app.pyramidDay, onPlay: app.onPlayPyramid, onPractice: app.onPracticePyramid }}
      teams={{ open: app.teamsLayer.open, invite: app.teamsLayer.invite, onOpen: app.teamsLayer.enter, onClose: app.teamsLayer.leave }}
      league={{ open: app.leagueWindow.open, onOpen: app.leagueWindow.enter, onClose: app.leagueWindow.leave, onPlay: app.canAsk ? app.onEnterLeague : undefined }}
      classic={app.classic.lobby}
      tasksRefreshSignal={app.sp.tasksRefreshSignal}
      selectedRoundCount={app.rounds}
      onRoundCountChange={app.onRoundCountChange}
      difficulty={app.bots.difficulty}
      onDifficultyChange={app.bots.changeDifficulty}
      onStartSinglePlayer={app.onStartSinglePlayer}
      onStartMultiplayer={app.onStartMultiplayer}
      onPlayWeeklyBoss={app.onPlayWeeklyBoss}
      onPlayBossTicket={app.onPlayBossTicket}
      onJoin={app.canAsk ? app.invite.ask : undefined}
      friendLink={app.friendLink}
      onLocaleChange={app.shellLocale.changeLocale}
    />
  )
};

function renderScreen<K extends ScreenKind>(screen: Shown<K>, app: ScreenProps): ReactNode {
  const render: (screen: Shown<K>, app: ScreenProps) => ReactNode = SCREENS[screen.kind];
  return render(screen, app);
}

/** The window to sign in over a screen that is not the lobby. There is no store behind it: a guest has none to open. */
function SignInWindow({ app: { audio, auth, register, friendLink, store, shellLocale }, initialTab = "login", reason, ...ends }: { readonly app: ScreenProps; readonly initialTab?: "login" | "register" | undefined } & Pick<AuthDialogProps, "reason" | "onSignedIn" | "onClose">) {
  const { labels, locale } = shellLocale;
  const linkReason = useLinkReason(friendLink.guestOf, locale);
  return (
    <AuthDialog
      {...auth}
      initialTab={initialTab}
      reason={linkReason ?? reason}
      register={register}
      labels={labels}
      locale={locale}
      store={store}
      onOpenStore={() => undefined}
      playClick={() => audio.play("uiClick")}
      {...ends}
    />
  );
}

function singlePlayerGame(app: ScreenProps): ReactNode {
  const t = app.shellLocale.labels;
  const special = app.spSpecial;
  const { onGameEnd, ...played } = playedFor(app, special?.ticket);
  // Speciālā istaba: epic budžets + jauktie boti + fiksēti raundi (NEpārraksta lietotāja izvēli).
  return (
    <DominoPokerGame
      audio={app.audio}
      difficulty={special ? "epic" : app.bots.difficulty}
      {...(special ? { bossMatch: special.bossMatch } : {})}
      humanProfile={humanProfileOf(app.auth, t)}
      labels={t}
      numberOfRounds={special ? special.rounds : app.rounds}
      isAuthed={app.auth.status === "authenticated"}
      getToken={app.auth.getToken}
      ownsLightning={app.store.owned?.includes(LIGHTNING) ?? false}
      hasEye={hasEyeNow(app.store.owned, app.switches)}
      {...played}
      onGameEnd={(result) => {
        app.onResult(true);
        onGameEnd(result);
      }}
      onExitToLobby={app.onExitGame}
    />
  );
}

/** Who hears how the game ended, and what its result shows: coins, or a ticket's points. */
function playedFor({ sp, bossTickets, shellLocale: { labels, locale } }: ScreenProps, ticket: StartedTicket | undefined): Pick<ComponentProps<typeof DominoPokerGame>, "spAward" | "outcome" | "exitWarning"> & { readonly onGameEnd: SpReward["finish"] } {
  if (ticket === undefined) return { spAward: sp.award, onGameEnd: sp.finish };
  return {
    outcome: <TicketOutcome result={bossTickets.result} labels={labels} locale={locale} />,
    exitWarning: ticketWarning(ticket, locale),
    onGameEnd: ({ placement }) => {
      if (placement === 1 || placement === 2 || placement === 3 || placement === 4) bossTickets.finish(ticket, placement);
    }
  };
}

/** The pyramid keeps its game, and one with a result is played. */
const isLostByLeaving = (screen: ScreenKind, hasEnded: boolean): boolean => !hasEnded && (screen === "game" || screen === "classic");

/** What is lost beside the game by who leaves it, if it is played on a ticket. */
const ticketWarning = (ticket: StartedTicket | undefined, locale: Locale): string | undefined => ticket && shopTexts(locale)(ticket.lastStart ? "ticketLeaveLast" : "ticketLeaveFirst");

/** The player's seat at Classic Domino's table against bots, and at the pyramid's. */
function seatedAs({ auth, shellLocale, store }: ScreenProps): Person {
  const { displayName, avatarUrl, title } = humanProfileOf(auth, shellLocale.labels);
  return { name: displayName, avatarUrl, title, loadout: store.worn?.public };
}

/**
 * Ielogotam SP cilvēkam sēdvietā rāda viņa avataru + lietotājvārdu + titulu
 * (atvasinātu no uzvaru skaita). Anonīmam — noklusējums (bez avatara, "Tu").
 */
function humanProfileOf(auth: UseAuthUser, t: AppStrings) {
  return auth.status === "authenticated" && auth.user
    ? {
        avatarUrl: avatarUrl(auth.user.avatar, auth.user.publicKey, auth.user.avatarVersion),
        displayName: auth.user.username,
        title: titleLabel(t, titleForWins(auth.stats?.wins ?? 0))
      }
    : { avatarUrl: null, displayName: t.you, title: null };
}
