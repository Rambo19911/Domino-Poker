"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { AudioControls } from "./AudioControls";
import { ContactForm } from "./ContactForm";
import { AuthDialog } from "./auth/AuthDialog";
import { LobbyProfile } from "./auth/LobbyProfile";
import { Dialog } from "./Dialog";
import { InstallPrompt } from "./InstallPrompt";
import { LeaderboardDialog, TrophyIcon } from "./LeaderboardDialog";
import { CoinGif } from "./CoinGif";
import { CompactLobbyPanel, LobbyWheel, type LobbyBranch, type WheelDial } from "./LobbyWheel";
import { bossArenaView, type ArenaViewer } from "../lib/boss/bossArena";
import { ARENA_NAME } from "../lib/boss/bossArt";
import type { BossArenaState } from "../lib/boss/useBossArena";
import type { BossTickets } from "../lib/boss/useBossTickets";
import type { CupArenaState } from "../lib/cup/useCupArena";
import type { CupTableApi } from "../lib/cup/table/useCupTable";
import { BossArena } from "./boss/BossArena";
import { BossBranch } from "./boss/BossBranch";
import { PyramidBranch } from "./pyramid/PyramidBranch";
import { PyramidLayer, type PyramidActions } from "./pyramid/PyramidLayer";
import { CupArena, type ArenaOrigin } from "./cup/CupArena";
import { CupBranch } from "./cup/CupBranch";
import { DailyTasksIcon, DailyWindow, type DailyTab } from "./daily/DailyWindow";
import { TasksTab } from "./daily/TasksTab";
import { LiveTreeTab, TreeFoot } from "./daily/TreeTab";
import { WheelFoot, WheelTab } from "./daily/WheelTab";
import { usePuzzlesTab } from "./puzzles/usePuzzlesTab";
import { StoreDialog, StoreIcon } from "./StoreDialog";
import { SlotsDialog, SlotsIcon, useSlotsAvailable } from "./SlotsDialog";
import { PublicPageLinks } from "./PublicPageLinks";
import { HelpIcon, RulesDialog } from "./RulesDialog";
import { WhatsNewDialog, WhatsNewIcon } from "./WhatsNewDialog";
import { useTakenElsewhere } from "../lib/daily/otherTabs";
import { dailyTexts } from "../lib/daily/texts";
import { useDailyRewards } from "../lib/daily/useDailyRewards";
import { useDailyTasks } from "../lib/daily/useDailyTasks";
import { isLate } from "../lib/daily/wheelView";
import { useWeeklyTasks } from "../lib/weekly/useWeeklyTasks";
import { useWaitingRewards } from "../lib/parcels/useWaitingRewards";
import { FriendsWindow } from "./friends/FriendsWindow";
import { LinkWindows, useLinkReason } from "./friends/LinkWindows";
import { LobbyParcels } from "./parcels/LobbyParcels";
import { PlayerWindows } from "./profile/PlayerWindows";
import { Decor } from "./decor/Decor";
import { BackgroundMotion } from "./background/BackgroundMotion";
import { Atmosphere } from "./season/Atmosphere";
import { useLazyLeagueLayer } from "./league/LazyLeagueLayer";
import { LeagueSign, useLeagueSign } from "./league/LeagueSign";
import { useLazyTeamsLayer } from "./teams/LazyTeamsLayer";
import { LobbyCrest } from "./teams/LobbyCrest";
import { Presence } from "./usePresence";
import { CloseIcon } from "./ui/CloseIcon";
import { IconButton } from "./ui/IconButton";
import { ReliefIcon } from "./ui/ReliefIcon";

import { SP_REWARDS, type PublicKey, type social } from "@domino-poker/shared";
import type { BotDifficulty } from "../lib/bot/difficulty";
import { GuestAsksContext, useFirstAsk, type GuestAsks } from "../lib/friends/guestAsks";
import type { FriendTexts } from "../lib/friends/texts";
import { NO_LINK, type FriendLink } from "../lib/friends/useFriendLink";
import { useFriendWords } from "../lib/friends/useFriendWords";
import { useGuestAtLeague } from "../lib/league/useGuestAtLeague";
import { useNewsWords } from "../lib/notices/useNewsWords";
import { useSocial } from "../lib/social/useSocial";
import { useSwitches } from "../lib/switches/useSwitches";
import { useOwnTeam } from "../lib/teams/ownTeam";
import { avatarUrl } from "../lib/auth/avatarUrl";
import { useSignInFirst } from "../lib/auth/afterAuth";
import type { UseAuthUser } from "../lib/auth/useAuthUser";
import { branchView, type BranchView } from "../lib/cup/branchView";
import { cupFormat } from "../lib/cup/format";
import { cupTexts } from "../lib/cup/texts";
import { standingOf } from "../lib/pyramid/dayView";
import type { PyramidToday } from "../lib/pyramid/usePyramidDay";
import type { ShopTabId } from "../lib/store/shopTabs";
import { shopTexts } from "../lib/store/texts";
import { useStoreDot, type UsePlayerStore } from "../lib/store/usePlayerStore";
import type { LobbyClassic } from "../lib/shell/useClassicStack";
import type { Table } from "../lib/shell/useInviteLink";
import { LazyClassicLobbyFace } from "./classic/hub/LazyClassicLobbyFace";
import type { LobbyParts } from "./classic/hub/lobbyParts";
import type { UseCup } from "../lib/cup/useCup";
import { updateTexts } from "../lib/update/texts";
import { WhatsNewOffer } from "../lib/update/UpdateContext";
import { useUnreadNews } from "../lib/update/useUnreadNews";
import {
  getAppStrings,
  isLocale,
  locales,
  type AppStrings,
  type Locale
} from "../lib/i18n";
import { GlassSettingsPanel } from "./GlassSettingsPanel";
import { TableSettingsPanel } from "./TableSettingsPanel";
import type { AudioSettings } from "../lib/useAudioSettings";

const minRoundCount = 1;
const maxRoundCount = 50;
/** The version this page was built as. */
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";

/**
 * Lobby ekrānam vajadzīgā auth daļa. `getToken` ir iekļauts (Leaderboard dialogam
 * vajag bearer "manai vietai"), bet `token` NETIEK padots — tas pieder `AppShell`
 * router/sesijas slānim. `refresh`: only to ask for the coins again after a refused purchase
 * or a claim whose answer was lost, or when another tab was paid.
 */
type LobbyAuth = Pick<
  UseAuthUser,
  | "status"
  | "user"
  | "stats"
  | "rankBadge"
  | "balance"
  | "wholeBalance"
  | "register"
  | "login"
  | "logout"
  | "updateProfile"
  | "uploadAvatar"
  | "getToken"
  | "applyBalance"
  | "refresh"
>;

/** Whether a layer is open, and the two ways to change that. */
interface LayerWays {
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}

/** Teams over the lobby. `invite`: the code of the leader's link the player came by. */
interface LobbyTeams extends LayerWays {
  readonly invite: string | null;
}

const NO_TEAMS: LobbyTeams = { open: false, invite: null, onOpen: () => undefined, onClose: () => undefined };

/** The league's window over the lobby. */
interface LobbyLeague extends Omit<LayerWays, "onOpen">, Partial<Pick<LayerWays, "onOpen">> {
  /** Goes to the day's game; undefined: the player has another table to be at. */
  readonly onPlay: (() => void) | undefined;
}
const NO_LEAGUE: LobbyLeague = { open: false, onClose: () => undefined, onPlay: undefined };

/** The Daily Pyramid in the lobby. Without the two actions its buttons can not be pressed. */
interface LobbyPyramid extends PyramidActions, LayerWays {
  readonly day: PyramidToday;
}

/**
 * The dialogs the lobby opens over itself, one at a time. The layers of the cup, the
 * Boss Arena, the Daily Pyramid and Teams are not among them: they follow the address
 * (`useCupArena`, `useLayerAddress`), and a dialog can lie over them. The league's window
 * is a dialog that follows the address too.
 */
type LobbyDialog = "settings" | "rules" | "leaderboard" | "tasks" | "store" | "slots" | "auth" | "news" | "friends";

/**
 * SP galvenais lobby ekrāns: virsraksts + profila/riteņa saturs + iestatījumu/
 * noteikumu/auth dialogi. Dialogu atvērtības stāvoklis ir lokāls šim ekrānam
 * (`AppShell` paliek tikai router + sesijas persistence). Ekrāna pārslēgšana un
 * raundu skaits plūst no `AppShell` caur callback/props.
 */
export function LobbyScreen({
  audio,
  labels: t,
  locale,
  auth,
  store,
  cup,
  cupArena,
  cupTable,
  bossArena,
  bossTickets,
  pyramid,
  teams = NO_TEAMS,
  league = NO_LEAGUE,
  classic,
  tasksRefreshSignal,
  selectedRoundCount,
  onRoundCountChange,
  difficulty,
  onDifficultyChange,
  onStartSinglePlayer,
  onStartMultiplayer,
  onPlayWeeklyBoss,
  onPlayBossTicket,
  onJoin,
  friendLink = NO_LINK,
  onLocaleChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly auth: LobbyAuth;
  /** What the account has in the store, and wears. */
  readonly store: UsePlayerStore;
  /** The Weekly Cup as the client knows it. Nothing of it is drawn while the server has none. */
  readonly cup: UseCup;
  /** Whether the cup's layer is open, and the two ways to change that. */
  readonly cupArena: CupArenaState;
  readonly cupTable: CupTableApi | null;
  /** Whether the Boss Arena is open, and the two ways to change that. */
  readonly bossArena: BossArenaState;
  readonly bossTickets: BossTickets;
  /** Nothing of the Daily Pyramid is drawn without it. */
  readonly pyramid?: LobbyPyramid;
  readonly teams?: LobbyTeams;
  readonly league?: LobbyLeague;
  /** Classic Domino in the lobby. `null` without its switch: nothing of it is drawn or asked for. */
  readonly classic: LobbyClassic | null;
  /** Palielinās pēc katras SP spēles pabeigšanas → dienas + nedēļas uzdevumu progress atsvaidzinās. */
  readonly tasksRefreshSignal: number;
  readonly selectedRoundCount: number;
  readonly onRoundCountChange: (count: number) => void;
  readonly difficulty: BotDifficulty;
  readonly onDifficultyChange: (difficulty: BotDifficulty) => void;
  readonly onStartSinglePlayer: () => void;
  readonly onStartMultiplayer: () => void;
  /** Palaiž nedēļas boss uzdevuma speciālo istabu ar doto raundu skaitu (30/50). */
  readonly onPlayWeeklyBoss: (rounds: number) => void;
  /** Starts the game of the open boss ticket. */
  readonly onPlayBossTicket: () => void;
  /** Goes to a friend's table; undefined: the player has one of their own to be at. */
  readonly onJoin?: ((table: Table) => void) | undefined;
  /** The friend's link the player came by. */
  readonly friendLink?: FriendLink;
  readonly onLocaleChange: (locale: Locale) => void;
}) {
  const [dialog, setDialog] = useState<LobbyDialog | null>(null);
  const [storeTab, setStoreTab] = useState<ShopTabId>();
  const news = useUnreadNews(auth);
  const storeDot = useStoreDot(store, auth.balance);
  /** `tab`: where in the store to open; without it, at its beginning. */
  const showDialog = (next: LobbyDialog, tab?: ShopTabId): void => {
    if (next === "news") news.open();
    if (next === "store") {
      storeDot.seen();
      setStoreTab(tab);
    }
    // The record of a match against bots may have come after the lobby asked, or the spin was made on another device; so may the puzzles have been answered.
    if (next === "tasks") {
      void rewards.refresh();
      puzzles.refresh();
    }
    setDialog(next);
  };
  const openDialog = (next: LobbyDialog, tab?: ShopTabId): void => {
    audio.play("uiClick");
    showDialog(next, tab);
  };
  // A dialog closes only itself: one still leaving must not close the one that replaced it.
  const closeDialog = (which: LobbyDialog) => (): void => setDialog((shown) => (shown === which ? null : shown));

  const isAuthed = auth.status === "authenticated";
  // Publiskā satura valoda: 21 UI valoda sašaurināta uz divām indeksējamām (sk. 8.3).
  useSlotsGate(dialog === "slots", isAuthed, setDialog);
  // Dienas uzdevumi tikai ielogotiem. Fetch pie mount (lobija atgriešanās pēc SP spēles
  // remontē šo ekrānu → progress atsvaidzinās).
  const daily = useDailyTasks(auth.getToken, isAuthed, tasksRefreshSignal);
  const weekly = useWeeklyTasks(auth.getToken, isAuthed, tasksRefreshSignal);
  const rewards = useDailyRewards(auth.getToken, isAuthed, tasksRefreshSignal);
  const puzzles = usePuzzlesTab(auth, { audio, labels: t, locale });
  // The gift for coming by a link is laid ready with the claim: what waits is asked for after it.
  const waiting = useWaitingRewards(daily, weekly, { isAuthed: isAuthed && !friendLink.isClaiming, balance: auth.balance, applyBalance: auth.applyBalance, refresh: auth.refresh, getToken: auth.getToken, store });
  useTakenElsewhere(() => {
    void daily.refresh();
    void weekly.refresh();
    auth.refresh();
  });
  const anyTaskClaimable = daily.anyClaimable || weekly.anyClaimable;
  const rewardTabs = [
    ...wheelTabsOf(rewards, {
      audio,
      locale,
      look: store.worn?.public,
      onPlay: closeDialog("tasks"),
      onBalanceChange: auth.applyBalance
    }),
    ...treeTabsOf(rewards, auth, audio, locale),
    ...puzzles.tabs
  ];

  const openAuth = () => openDialog("auth");
  const { answer: firstAnswer, send: sendFirstAsk } = useFirstAsk(auth.getToken);
  const showFriends = ({ ask }: { readonly ask?: social.Person | undefined } = {}): void => {
    void sendFirstAsk(ask);
    showDialog("friends");
  };
  const signInFirst = useSignInFirst({ isAuthed, isOpen: dialog === "auth", open: openAuth, ways: { store: () => showDialog("store", storeTab), friends: showFriends, teams: () => teams.onOpen() } });
  const linkReason = useLinkReason(friendLink.guestOf, locale);
  // Who creates the account reads whose friend they are now: there is nowhere to go on to.
  const askGuest = (): void => signInFirst.ask(null, linkReason);
  const openFriends = (reason: string): void => {
    if (linkReason !== undefined) return askGuest();
    if (!isAuthed) return signInFirst.ask({ to: "friends" }, reason);
    audio.play("uiClick");
    showFriends();
  };
  const teamsLayer = useTeamsLayer(teams, audio);
  const ownTeam = useOwnTeam(auth, teamsLayer.isOpen);
  const signInForTeams = (reason: string | null): void => signInFirst.ask({ to: "teams" }, reason);
  const openTeams = (reason: string | null): void => {
    if (isAuthed) return teamsLayer.enter();
    if (linkReason !== undefined) return askGuest();
    signInForTeams(reason);
  };
  const guestAsks: GuestAsks | null = auth.status === "anonymous" ? { ask: (ask, reason) => signInFirst.ask({ to: "friends", ask }, linkReason ?? reason), isCardKept: false } : null;
  const openNews = () => openDialog("news");
  const leagueSign = useLeagueSign(auth, league.open, locale);
  const { leagueWindow, leagueGuest } = useLeagueWindow(league, auth, dialog === null, { audio, labels: t, locale }, (reason) => signInFirst.ask(null, linkReason ?? reason));

  const cupLayer = useCupLayer(cup, cupArena, locale, audio);
  const bosses = useMemo(() => bossArenaView(arenaViewer(auth.status), weekly.state), [auth.status, weekly.state]);
  const bossLayer = useWheelLayer(bossArena.open, bossArena.enter, BOSS_BRANCH, audio);
  const openBossArena = (): void => {
    // A reward may have been claimed in another tab since the lobby asked.
    if (isAuthed) void weekly.refresh();
    bossLayer.enter();
  };
  const pyramidOpen = pyramid?.open ?? false;
  const pyramidLayer = useWheelLayer(pyramidOpen, () => pyramid?.onOpen(), PYRAMID_BRANCH, audio);
  // A layer lies over the lobby: nothing behind it can be reached.
  const layerOpen = cupLayer.open || bossArena.open || pyramidOpen || teamsLayer.isOpen;
  // Domino Poker's parts: the whole lobby without Classic's switch. With it, Classic's side
  // (a chunk of its own) makes the parts of the game the coin shows out of these.
  const poker: LobbyParts = {
    face: {
      dial: roundsDial(t, selectedRoundCount, onRoundCountChange),
      onStartSinglePlayer,
      onStartMultiplayer
    },
    coin: undefined,
    branches: [
      {
        id: "bosses",
        compact: "plate",
        render: (place) => (
          <BossBranch
            place={place}
            spoken={bosses.claimable ? `${ARENA_NAME}: ${t.dailyClaim}` : ARENA_NAME}
            dot={bosses.claimable}
            onOpen={openBossArena}
          />
        )
      }
    ],
    rules: (onClose) => <RulesDialog audio={audio} labels={t} onClose={onClose} />,
    leaderboard: (onClose) => <LeaderboardDialog audio={audio} labels={t} getToken={auth.getToken} onClose={onClose} />,
    setup: undefined,
    moreStatistics: undefined
  };

  const draw = ({ face, coin, branches: gameBranches, rules, leaderboard, setup, moreStatistics }: LobbyParts) => {
    // What grows out of the wheel, drawn alike by the desktop wheel and the compact panel.
    const branches: readonly LobbyBranch[] = [...pyramidBranches(pyramid, pyramidLayer, locale), ...cupBranches(cupLayer, cup.serverNow, locale), ...gameBranches];
    const isCalm = dialog === null && setup === undefined && leagueWindow === null;
    const noDialog = isCalm && friendLink.word === null;
    const friends = { labels: t, locale, isKnown: auth.status !== "loading", onOpen: openFriends };
    const crest = { own: ownTeam, locale, onOpen: openTeams };
    const leagueWay = {
      sign: leagueSign,
      locale,
      onOpen: () => {
        audio.play("uiClick");
        league.onOpen?.();
      }
    };
    const parcels = { rewards: waiting, locale, localeCode: t.localeCode, covered: !noDialog || layerOpen };
    return (
      <main className="lobbyShell" data-cup-open={layerOpen ? "" : undefined}>
        <BackgroundMotion screen="lobby" />
        <Atmosphere place="lobby" />
        <Decor place="lobby" full={false} />
        <LobbyTopBar labels={t} locale={locale} isAuthed={isAuthed} parcels={<LobbyParcels place="row" {...parcels} />} league={<LeagueSign place="bar" {...leagueWay} />} friends={<FriendsButton place="bar" {...friends} />} rewardWaits={rewardTabs.some(({ waits }) => waits)} newsUnread={news.unread} storeDot={storeDot.shown} onOpen={openDialog} />

        <section className="lobbyContent" aria-labelledby="lobby-title" inert={layerOpen}>
          <h1 className="srOnly" id="lobby-title">{t.lobbyTitle}</h1>
          <LobbyProfile
            labels={t}
            status={auth.status}
            user={auth.user}
            {...(auth.stats ? { stats: { wins: auth.stats.wins, losses: auth.stats.losses } } : {})}
            rankBadge={auth.rankBadge}
            balance={waiting.purse}
            onOpen={openAuth}
          />
          <LobbyCrest place="rim" {...crest} />
          <LobbyParcels place="purse" {...parcels} />
          {waiting.purse === null ? null : <LeagueSign place="purse" {...leagueWay} />}
          <LobbyWheel
            disabled={false}
            labels={t}
            dial={face.dial}
            onStartSinglePlayer={face.onStartSinglePlayer}
            onStartMultiplayer={face.onStartMultiplayer}
            branches={branches}
            coin={coin}
          />

          <CompactLobbyPanel
            disabled={false}
            labels={t}
            dial={face.dial}
            onStartSinglePlayer={face.onStartSinglePlayer}
            onStartMultiplayer={face.onStartMultiplayer}
            branches={branches}
            coin={coin}
            firstPlate={<LobbyCrest place="plate" {...crest} />}
            lastPlate={<FriendsButton place="plate" {...friends} />}
          />

        </section>

        <PublicPageLinks locale={locale} hidden />

        <Presence open={dialog === "settings"}>
          <SettingsDialog
            audio={audio}
            labels={t}
            locale={locale}
            difficulty={difficulty}
            onDifficultyChange={onDifficultyChange}
            onClose={closeDialog("settings")}
            onLocaleChange={onLocaleChange}
            onWhatsNew={openNews}
          />
        </Presence>

        <Presence open={dialog === "news"}>
          <WhatsNewDialog audio={audio} labels={t} locale={locale} version={APP_VERSION} onShown={news.shown} onClose={closeDialog("news")} />
        </Presence>
        {/* The update's bar lies over everything: it leads here only where no dialog would be lost. */}
        {noDialog ? <WhatsNewOffer onOpen={openNews} /> : null}

        <Presence open={dialog === "rules"}>
          {rules(closeDialog("rules"))}
        </Presence>

        <Presence open={dialog === "leaderboard"}>
          {leaderboard(closeDialog("leaderboard"))}
        </Presence>

        <Presence open={dialog === "friends" && isAuthed}>
          <FriendsWindow audio={audio} labels={t} locale={locale} token={auth.getToken() ?? null} ownAvatar={cupViewer(auth)?.avatarSrc ?? null} askedBefore={firstAnswer} onJoin={onJoin} onClose={closeDialog("friends")} />
        </Presence>

        <Presence open={leagueWindow !== null}>{leagueWindow}</Presence>

        <Presence open={setup !== undefined}>
          {setup}
        </Presence>

        <LinkWindows link={friendLink} isCalm={isCalm && !layerOpen} labels={t} locale={locale} playClick={() => audio.play("uiClick")} onAskGuest={askGuest} />

        <Presence open={dialog === "tasks"}>
          <DailyWindow
            audio={audio}
            labels={t}
            locale={locale}
            tabs={[
              {
                id: "tasks",
                waits: anyTaskClaimable,
                body: (
                  <TasksTab
                    audio={audio}
                    labels={t}
                    locale={locale}
                    state={daily.state}
                    claim={daily.claim}
                    weeklyState={weekly.state}
                    weeklyClaim={weekly.claim}
                    resetAt={daily.resetAt}
                    weeklyResetAt={weekly.resetAt}
                    bosses={bosses}
                    onOpenArena={() => {
                      closeDialog("tasks")();
                      openBossArena();
                    }}
                    onBalanceChange={auth.applyBalance}
                  />
                )
              },
              ...rewardTabs
            ]}
            onClose={closeDialog("tasks")}
          />
        </Presence>

        <Presence open={dialog === "store"}>
          <StoreDialog
            audio={audio}
            labels={t}
            locale={locale}
            initialTab={storeTab}
            store={store}
            user={auth.user}
            balance={auth.balance}
            isAuthed={isAuthed}
            onClose={closeDialog("store")}
            onRequireLogin={() => signInFirst.ask({ to: "store" }, null)}
            onEarnCoins={() => openDialog("tasks")}
            onOpenArena={() => {
              closeDialog("store")();
              openBossArena();
            }}
          />
        </Presence>

        <Presence open={dialog === "slots"}>
          <SlotsDialog
            audio={audio}
            labels={t}
            getToken={auth.getToken}
            balance={auth.wholeBalance}
            onBalanceChange={auth.applyBalance}
            onClose={closeDialog("slots")}
          />
        </Presence>

        {/* PWA instalēšanas piedāvājums — tikai galvenajā lobby, nekad spēles laikā.
            Paslēpts, kamēr atvērts kāds dialogs (banneris ir virs modālā fona slāņa
            un citādi paliktu klikšķināms ārpus modālā konteksta). */}
        {noDialog && !layerOpen ? (
          <InstallPrompt labels={t} />
        ) : null}

        <Presence open={bossArena.open}>
          <BossArena
            audio={audio}
            labels={t}
            locale={locale}
            view={bosses}
            viewer={arenaViewer(auth.status)}
            balance={auth.balance}
            resetAt={weekly.resetAt}
            tickets={bossTickets}
            origin={bossLayer.origin}
            claim={weekly.claim}
            onPlay={onPlayWeeklyBoss}
            onPlayTicket={onPlayBossTicket}
            onBalanceChange={auth.applyBalance}
            onLogin={openAuth}
            onClose={bossArena.leave}
          />
        </Presence>

        <PlayerWindows labels={t} playClick={() => audio.play("uiClick")}>
          <Presence open={cupLayer.open}>
            <CupArena
              cup={cup}
              locale={locale}
              cancelLabel={t.cancel}
              viewer={cupViewer(auth)}
              origin={cupLayer.origin}
              tab={cupArena.tab}
              onTab={cupArena.setTab}
              table={cupTable}
              onClose={cupLayer.leave}
              onLogin={openAuth}
              onOpenStore={() => openDialog("store")}
            />
          </Presence>
          <Presence open={pyramidOpen}>
            <PyramidOverLobby pyramid={pyramid} locale={locale} viewer={arenaViewer(auth.status)} own={auth.user?.publicKey ?? null} origin={pyramidLayer.origin} />
          </Presence>
          <Presence open={teamsLayer.isOpen}>
            {teamsLayer.Layer && <teamsLayer.Layer auth={auth} audio={audio} store={store} labels={t} locale={locale} origin={teamsLayer.origin} invite={teams.invite} onSignIn={signInForTeams} onClose={teams.onClose} />}
          </Presence>
        </PlayerWindows>

        <Presence open={dialog === "auth"}>
          <AuthDialog
            labels={t}
            locale={locale}
            status={auth.status}
            user={auth.user}
            register={auth.register}
            login={auth.login}
            logout={auth.logout}
            updateProfile={auth.updateProfile}
            uploadAvatar={auth.uploadAvatar}
            getToken={auth.getToken}
            store={store}
            onOpenStore={(tab) => openDialog("store", tab)}
            usernameLocked={frozenName(cup, locale)}
            moreStatistics={moreStatistics}
            playClick={() => audio.play("uiClick")}
            {...signInFirst.forWindow}
            onSignedIn={() => {
              leagueGuest.signedIn();
              signInFirst.forWindow.onSignedIn();
            }}
            reason={signInFirst.forWindow.reason ?? linkReason}
            onClose={() => {
              signInFirst.closed();
              closeDialog("auth")();
              leagueGuest.closed();
            }}
          />
        </Presence>
      </main>
    );
  };

  return (
    <GuestAsksContext.Provider value={guestAsks}>
      {classic === null ? (
        draw(poker)
      ) : (
        <LazyClassicLobbyFace classic={classic} audio={audio} labels={t} locale={locale} user={auth.user} getToken={auth.getToken} poker={poker}>
          {draw}
        </LazyClassicLobbyFace>
      )}
    </GuestAsksContext.Provider>
  );
}

/** The dial of a Domino Poker game: its rounds. */
function roundsDial(t: AppStrings, value: number, onChange: (count: number) => void): WheelDial {
  return {
    label: t.roundCount,
    decreaseLabel: t.decreaseRounds,
    increaseLabel: t.increaseRounds,
    min: minRoundCount,
    max: maxRoundCount,
    step: 1,
    value,
    onChange
  };
}

/** The lobby's top bar: a button for each dialog the player may open now. */
function LobbyTopBar({
  labels: t,
  locale,
  isAuthed,
  parcels,
  league,
  friends,
  rewardWaits,
  newsUnread,
  storeDot,
  onOpen
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly isAuthed: boolean;
  /** The rewards that wait, at the row's beginning: they take the room the others leave. */
  readonly parcels: ReactNode;
  /** The first two of the buttons: the row is laid out from its other end, so they move none of the others. */
  readonly league: ReactNode;
  readonly friends: ReactNode;
  /** A spin, fruit or a puzzle waits: the button of the daily rewards pulses. */
  readonly rewardWaits: boolean;
  /** Some version brought something the player has not read of: the button has a dot. */
  readonly newsUnread: boolean;
  /** The account can buy its first item: the store's button has a dot. */
  readonly storeDot: boolean;
  readonly onOpen: (dialog: LobbyDialog) => void;
}) {
  const updates = updateTexts(locale);
  return (
    <header className="lobbyTopBar">
      {parcels}
      {league}
      {friends}
      {!isAuthed ? (
        <IconButton
          className="lobbyLoginButton"
          label={t.logIn}
          title={t.logIn}
          onClick={() => onOpen("auth")}
        >
          <LoginIcon />
        </IconButton>
      ) : null}
      <IconButton
        className="lobbyHelpButton"
        label={t.rules}
        title={t.rules}
        onClick={() => onOpen("rules")}
      >
        <HelpIcon />
      </IconButton>
      <IconButton
        className="lobbyLeaderboardButton"
        label={t.leaderboard}
        title={t.leaderboard}
        onClick={() => onOpen("leaderboard")}
      >
        <TrophyIcon />
      </IconButton>
      {isAuthed ? (
        <IconButton
          className={
            rewardWaits ? "lobbyDailyButton dailyPulse" : "lobbyDailyButton"
          }
          label={dailyTexts(locale)("dailyTitle")}
          title={dailyTexts(locale)("dailyTitle")}
          data-claimable={rewardWaits || undefined}
          onClick={() => onOpen("tasks")}
        >
          <DailyTasksIcon />
        </IconButton>
      ) : null}
      <IconButton
        className="lobbyStoreButton"
        label={t.store}
        title={t.store}
        data-dot={storeDot || undefined}
        onClick={() => onOpen("store")}
      >
        <StoreIcon />
      </IconButton>
      {isAuthed ? (
        <IconButton
          className="lobbySlotsButton"
          label={t.slots}
          title={t.slots}
          onClick={() => onOpen("slots")}
        >
          <SlotsIcon />
        </IconButton>
      ) : null}
      <IconButton
        className="lobbyNewsButton"
        label={updates(newsUnread ? "whatsNewUnread" : "whatsNew")}
        title={updates("whatsNew")}
        data-unread={newsUnread || undefined}
        onClick={() => onOpen("news")}
      >
        <WhatsNewIcon />
      </IconButton>
      <IconButton
        className="lobbySettingsButton"
        label={t.settings}
        onClick={() => onOpen("settings")}
      >
        <SettingsIcon />
      </IconButton>
    </header>
  );
}

/** What the server tells of friends while the player looks. Until it has spoken nobody asks, calls or has written, and nobody is online. */
function useFriendNews(locale: Locale) {
  const somebodyAsks = useSocial((now) => now !== null && now.unread.friends > 0);
  const caller = useSocial((now) => now?.calls.at(-1)?.player.name);
  const { isSettled, isOn } = useSwitches();
  const waiting = useSocial((now) => (now === null ? 0 : now.unread.letters + now.unread.requests));
  const letters = isSettled && isOn("letters") ? waiting : 0;
  const newLetters = useNewsWords(locale, letters > 0)?.("newLetters", { count: letters });
  // The line tells of team mates too.
  const online = useSocial((now) => [...(now?.online.values() ?? [])].filter(({ friend }) => friend).length);
  return { somebodyAsks, caller, letters, newLetters, online };
}

/** What stands on the way to one's friends: `title` on a computer, `short` under a phone's plate. `name` is read aloud, and has the number and the dot in it. */
function friendsSaid(words: FriendTexts, labels: AppStrings, { somebodyAsks, caller, letters, newLetters, online }: ReturnType<typeof useFriendNews>) {
  const title = words("title");
  const said = [
    somebodyAsks ? words("somebodyAsks") : title,
    letters > 0 && newLetters,
    caller !== undefined && words("callsYou", { name: caller }),
    online > 0 && `${online} ${labels.mpOnlineCount}`
  ];
  return { title, short: words("tabFriends"), name: said.filter(Boolean).join(", "), reason: words("reasonFriends") };
}
const NOTHING_SAID = { title: undefined, short: undefined, name: "", reason: "" };

/**
 * The way to one's friends: a button of the top bar, and on a phone, whose bar is full, a small plate. Both are on the
 * page, and the style sheet shows one. It is an empty place until its words have come and it is known who looks, for a
 * guest is asked to register. After that only the number and the dot change, and they move nothing.
 */
function FriendsButton({ place, labels, locale, isKnown, onOpen }: {
  readonly place: "bar" | "plate";
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Whether the player is a guest or an account is known. */
  readonly isKnown: boolean;
  /** `reason`: why a guest needs an account for it. */
  readonly onOpen: (reason: string) => void;
}) {
  const words = useFriendWords(true, locale);
  const news = useFriendNews(locale);
  const { title, short, name, reason } = words !== null && isKnown ? friendsSaid(words, labels, news) : NOTHING_SAID;
  const button = { disabled: name === "", "data-dot": news.somebodyAsks || news.letters > 0 || news.caller !== undefined || undefined, onClick: () => onOpen(reason) };
  const sign = (
    <>
      <ReliefIcon name="friends" />
      {news.online > 0 ? <b className="friendsOnline">{news.online}</b> : null}
    </>
  );
  if (place === "bar") return <IconButton {...button} className="lobbyFriendsButton" label={name} title={title}>{sign}</IconButton>;
  return (
    <button {...button} className="lobbyPlate lobbyFriendsPlate" type="button" aria-label={name}>
      <span>{sign}</span>
      <span>{short}</span>
    </button>
  );
}

/** The Daily Wheel's part of the window of daily rewards; none until the server has said what waits. */
function wheelTabsOf(
  { rewards, endsAt, spin }: ReturnType<typeof useDailyRewards>,
  shown: Omit<ComponentProps<typeof WheelTab>, "wheel" | "spin">
): readonly DailyTab[] {
  if (rewards === null || endsAt === null) return [];
  const { wheel } = rewards;
  return [
    {
      id: "wheel",
      waits: wheel.next !== null,
      body: <WheelTab {...shown} wheel={wheel} spin={spin} />,
      foot: <WheelFoot locale={shown.locale} late={isLate(rewards)} endsAt={endsAt} />
    }
  ];
}

/** The Domino Tree's part of the window; none until the server has told of a tree, and of the coins it is paid with. */
function treeTabsOf(
  { rewards, resetAt, refresh, collectFruit, growTree }: ReturnType<typeof useDailyRewards>,
  { balance, applyBalance, refresh: refreshAccount }: LobbyAuth,
  audio: AudioSettings,
  locale: Locale
): readonly DailyTab[] {
  const tree = rewards?.tree;
  if (tree === undefined || resetAt === null || balance === null) return [];
  const grow: typeof growTree = async (step) => {
    const reply = await growTree(step);
    // Refused: the page did not know what the server knows, such as coins spent on another device.
    if (!reply.ok && reply.status === 409) {
      void refresh();
      refreshAccount();
    }
    return reply;
  };
  return [
    {
      id: "tree",
      waits: tree.waiting.length > 0,
      body: <LiveTreeTab audio={audio} locale={locale} tree={tree} balance={balance} collectFruit={collectFruit} growTree={grow} onBalanceChange={applyBalance} />,
      foot: <TreeFoot locale={locale} resetAt={resetAt} />
    }
  ];
}

/** A layer that grows out of a branch of the wheel and covers the lobby. */
interface WheelLayer {
  /** Where the layer grows from: the branch and the wheel it was opened from. */
  readonly origin: ArenaOrigin;
  readonly enter: () => void;
}

/** `branch`: the selector of the branch the layer grows from, and gives the focus back to. */
function useWheelLayer(open: boolean, onEnter: () => void, branch: string, audio: AudioSettings): WheelLayer {
  const [origin, setOrigin] = useState<ArenaOrigin>({ branch: null, wheel: null });
  const enter = (): void => {
    audio.play("uiClick");
    setOrigin({ branch: rectOf(branch), wheel: rectOf(".modeWheel, .compactLobbyLogo") });
    onEnter();
  };
  useFocusBranchOnClose(open, branch);
  return { origin, enter };
}

const CUP_BRANCH = "[data-cup-branch]";
const BOSS_BRANCH = "[data-boss-branch]";
const PYRAMID_BRANCH = "[data-pyramid-branch]";
const TEAM_CREST = ".lobbyCrest";

/** The layer of Teams, which grows from the team's crest. It is open as soon as its code has come: so long the lobby is there and can be used. */
function useTeamsLayer({ open, onOpen, onClose }: LayerWays, audio: AudioSettings) {
  const Layer = useLazyTeamsLayer(open, onClose);
  const isOpen = Layer !== null;
  return { ...useWheelLayer(isOpen, onOpen, TEAM_CREST, audio), Layer, isOpen };
}

/** The Weekly Cup in the lobby: its branch on the wheel while there is a cup, and its layer over the lobby. */
interface CupLayer extends WheelLayer {
  readonly branch: BranchView | null;
  /** The layer is shown. It is for a cup: a server without one has nothing to show in it. */
  readonly open: boolean;
  readonly leave: () => void;
}

function useCupLayer(cup: UseCup, cupArena: CupArenaState, locale: Locale, audio: AudioSettings): CupLayer {
  const cupNow = cup.data.status === "ready" ? cup.data.cup : null;
  const branch = useMemo(() => (cupNow === null ? null : branchView(cupNow, cupTexts(locale), cupFormat(locale))), [cupNow, locale]);
  const absent = cup.data.status === "absent";
  const open = cupArena.open && !absent;
  const leave = cupArena.leave;
  useEffect(() => {
    if (cupArena.open && absent) leave();
  }, [cupArena.open, absent, leave]);
  return { ...useWheelLayer(open, cupArena.enter, CUP_BRANCH, audio), branch, open, leave };
}

/** Focus goes back to the branch the layer grew from; where that is not drawn (the cup's, once it is gone), to the tasks. */
function useFocusBranchOnClose(open: boolean, branch: string): void {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) (visibleElement(branch) ?? visibleElement(".lobbyDailyButton"))?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open, branch]);
}

/** The cup's entry in the wheel's branches: one while there is a cup, none without. */
function cupBranches(layer: CupLayer, now: () => number, locale: Locale): readonly LobbyBranch[] {
  const branch = layer.branch;
  if (branch === null) return [];
  return [
    {
      id: "cup",
      compact: "beside",
      render: (place) => <CupBranch place={place} view={branch} locale={locale} now={now} onOpen={layer.enter} />
    }
  ];
}

/** The Daily Pyramid's layer, where the shell offers it. */
function PyramidOverLobby({ pyramid, ...rest }: { readonly pyramid: LobbyPyramid | undefined } & Pick<ComponentProps<typeof PyramidLayer>, "locale" | "viewer" | "own" | "origin">) {
  return pyramid === undefined ? null : <PyramidLayer {...pyramid} {...rest} />;
}

/** The Daily Pyramid's entry in the wheel's branches, whichever game the coin shows. */
function pyramidBranches(pyramid: LobbyPyramid | undefined, layer: WheelLayer, locale: Locale): readonly LobbyBranch[] {
  if (pyramid === undefined) return [];
  const standing = standingOf(pyramid.day.data);
  return [
    {
      id: "pyramid",
      compact: "plate",
      render: (place) => <PyramidBranch place={place} standing={standing} locale={locale} onOpen={layer.enter} />
    }
  ];
}

/**
 * The league's window follows the address, under any other dialog. Only an account has one: a guest there is asked to
 * register first, by `ask` with the reason, and then it is there by itself.
 */
function useLeagueWindow({ open, onPlay, onClose }: LobbyLeague, { status, getToken }: Pick<UseAuthUser, "status" | "getToken">, isFree: boolean, own: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly locale: Locale }, ask: (reason: string) => void) {
  const reason = useFriendWords(open, own.locale)?.("reasonLeague");
  const leagueGuest = useGuestAtLeague({ isThere: open && status === "anonymous", reason, ask, onLeave: onClose });
  const Layer = useLazyLeagueLayer(open && status === "authenticated" && isFree, onClose);
  return { leagueGuest, leagueWindow: Layer === null ? null : <Layer {...own} token={getToken() ?? null} onPlay={onPlay} onClose={onClose} /> };
}

/**
 * Slots ir darbvirsmas-tikai un tikai reģistrētiem. Ikonu jau paslēpj CSS/`isAuthed`,
 * bet JAU ATVĒRTS dialogs jāaizver arī tad, ja logs sarūk vai sesija beidzas — spēle
 * liek īstas monētas, tāpēc to nedrīkst atstāt lietojamu ārpus saviem vārtiem.
 */
function useSlotsGate(open: boolean, isAuthed: boolean, setDialog: (dialog: null) => void): void {
  const available = useSlotsAvailable();
  useEffect(() => {
    if (open && (!available || !isAuthed)) setDialog(null);
  }, [open, available, isAuthed, setDialog]);
}

/** Who looks at the cup's layer, or at their friends: the signed-in account by its public key, as the cup's lists have it, or nobody. */
function cupViewer(auth: LobbyAuth): { readonly id: PublicKey; readonly name: string; readonly avatarSrc: string } | null {
  return auth.status === "authenticated" && auth.user !== null
    ? { id: auth.user.publicKey, name: auth.user.username, avatarSrc: avatarUrl(auth.user.avatar, auth.user.publicKey, auth.user.avatarVersion) }
    : null;
}

/** Who looks at the Boss Arena and at the Daily Pyramid. */
function arenaViewer(status: LobbyAuth["status"]): ArenaViewer {
  if (status === "authenticated") return "account";
  return status === "anonymous" ? "guest" : "loading";
}

/** Why the account's name cannot change now: the cup froze it. */
function frozenName(cup: UseCup, locale: Locale): string | null {
  return cup.data.status === "ready" && cup.data.cup.nameFrozen ? cupTexts(locale)("ttNameFrozen") : null;
}

/** The first element matching the selector that is drawn: the lobby has a desktop and a compact layout in the page at once. */
function visibleElement(selector: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.getClientRects().length > 0) return element;
  }
  return null;
}

function rectOf(selector: string): DOMRect | null {
  return visibleElement(selector)?.getBoundingClientRect() ?? null;
}

function SettingsDialog({
  audio,
  labels,
  locale,
  difficulty,
  onDifficultyChange,
  onClose,
  onLocaleChange,
  onWhatsNew
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly difficulty: BotDifficulty;
  readonly onDifficultyChange: (difficulty: BotDifficulty) => void;
  readonly onClose: () => void;
  readonly onLocaleChange: (locale: Locale) => void;
  readonly onWhatsNew: () => void;
}) {
  const t = getAppStrings(locale);
  const [tab, setTab] = useState<"settings" | "about">("settings");
  const handleClose = useCallback(() => {
    audio.play("uiClick");
    onClose();
  }, [audio, onClose]);

  const selectTab = (next: "settings" | "about") => {
    if (next === tab) return;
    audio.play("uiClick");
    setTab(next);
  };

  return (
    <Dialog
      ariaLabelledBy="settings-title"
      className="alertDialog settingsDialog"
      onEscape={handleClose}
      resetScrollOnMount
    >
        <h2 id="settings-title" className="srOnly">{t.settings}</h2>
        <div className="settingsHeader">
          {/* Vienkāršs 2-skatu pārslēdzējs (Settings/About), NE pilns ARIA tabs widget:
              role="group" + aria-pressed pogas → tastatūras uzvedība (Tab + Enter/Space)
              atbilst semantikai bez roving tabindex / bultiņu navigācijas. */}
          <div className="settingsTabs" role="group" aria-label={t.settings}>
            <button
              className="settingsTab"
              type="button"
              aria-pressed={tab === "settings"}
              onClick={() => selectTab("settings")}
            >
              <SettingsIcon /> {t.settings}
            </button>
            <button
              className="settingsTab"
              type="button"
              aria-pressed={tab === "about"}
              onClick={() => selectTab("about")}
            >
              {t.about}
            </button>
          </div>
          <IconButton
            className="settingsCloseButton"
            label={t.close}
            onClick={handleClose}
          >
            <CloseIcon />
          </IconButton>
        </div>

        <div className="settingsBody">
        {tab === "settings" ? (
          <>
            <div className="settingsSectionTitle">{t.difficultySection}</div>
            <p className="settingsSectionNote">
              {t.difficultyScopeNote}{" "}
              <a
                href="https://github.com/Rambo19911/Domino_Poker_MAX_BOT"
                target="_blank"
                rel="noopener noreferrer"
                className="botRepoLink"
                aria-label={t.botRepoLinkText}
              >
                {t.botRepoLinkText} <BotIcon />
              </a>
            </p>
            <DifficultySelector
              audio={audio}
              labels={t}
              difficulty={difficulty}
              onDifficultyChange={onDifficultyChange}
            />

            <div className="settingsSectionTitle">{t.audioSection}</div>
            <AudioControls audio={audio} labels={labels} />

            <div className="settingsSectionTitle">{shopTexts(locale)("tabTable")}</div>
            <TableSettingsPanel locale={locale} onClick={() => audio.play("uiClick")} />

            <div className="settingsSectionTitle">{t.glassSectionTitle}</div>
            <GlassSettingsPanel labels={t} onClick={() => audio.play("uiClick")} />

            <div className="settingsSectionTitle">{t.languageSection}</div>
            <LanguageSelector
              audio={audio}
              labels={t}
              locale={locale}
              onLocaleChange={onLocaleChange}
            />
          </>
        ) : (
          <AboutPanel labels={t} locale={locale} onWhatsNew={onWhatsNew} />
        )}
        </div>
    </Dialog>
  );
}

function AboutPanel({
  labels: t,
  locale,
  onWhatsNew
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onWhatsNew: () => void;
}) {
  return (
    <div className="aboutPanel">
      <p className="settingsTabDescription">{t.aboutDescription}</p>
      <PublicPageLinks locale={locale} />

      <dl className="aboutMeta">
        <div className="aboutMetaRow">
          <dt>{t.versionLabel}</dt>
          <dd>
            <button className="aboutVersion" type="button" onClick={onWhatsNew}>
              {APP_VERSION} <span>{updateTexts(locale)("whatsNew")}</span>
            </button>
          </dd>
        </div>
        <div className="aboutMetaRow">
          <dt>{t.authorLabel}</dt>
          <dd>Rihards Laškovs</dd>
        </div>
        <div className="aboutMetaRow">
          <dt>{t.licenseLabel}</dt>
          <dd>Apache License 2.0</dd>
        </div>
        <div className="aboutMetaRow aboutMetaRowSupport">
          <dt>Liberapay/Github</dt>
          <dd className="aboutMetaSupportActions">
            <a
              href="https://liberapay.com/Rihards/donate"
              target="_blank"
              rel="noopener noreferrer"
              className="liberapayDonateLink"
            >
              <img alt="Donate using Liberapay" src="https://liberapay.com/assets/widgets/donate.svg" />
            </a>
            <a
              href="https://github.com/Rambo19911/Domino-Poker"
              target="_blank"
              rel="noopener noreferrer"
              className="githubRepoLink"
              aria-label="GitHub Repository"
            >
              <img
                className="githubIconStatic"
                alt="GitHub"
                src="/assets/icons/square-github.svg"
              />
              <img
                className="githubIconAnimated"
                alt="GitHub"
                src="/assets/icons/square-github_brands_beat.svg"
              />
            </a>
          </dd>
        </div>
      </dl>

      <ContactForm labels={t} locale={locale} />
    </div>
  );
}

function LanguageSelector({
  audio,
  labels,
  locale,
  onLocaleChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onLocaleChange: (locale: Locale) => void;
}) {
  return (
    <div className="languageSelector">
      <select
        aria-label={labels.language}
        value={locale}
        onChange={(event) => {
          const nextLocale = event.currentTarget.value;
          if (!isLocale(nextLocale) || nextLocale === locale) return;
          audio.play("uiClick");
          onLocaleChange(nextLocale);
        }}
      >
        {locales.map((option) => (
          <option key={option.code} value={option.code}>
            {labels[option.labelKey]}
          </option>
        ))}
      </select>
    </div>
  );
}

const DIFFICULTY_ORDER: readonly BotDifficulty[] = ["medium", "hard", "epic"];

const DIFFICULTY_META: Record<
  BotDifficulty,
  { readonly labelKey: keyof AppStrings; readonly commentKey: keyof AppStrings }
> = {
  medium: { labelKey: "difficultyMedium", commentKey: "difficultyMediumComment" },
  hard: { labelKey: "difficultyHard", commentKey: "difficultyHardComment" },
  epic: { labelKey: "difficultyEpic", commentKey: "difficultyEpicComment" }
};

function DifficultySelector({
  audio,
  labels: t,
  difficulty,
  onDifficultyChange
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly difficulty: BotDifficulty;
  readonly onDifficultyChange: (difficulty: BotDifficulty) => void;
}) {
  const select = (next: BotDifficulty) => {
    if (next === difficulty) return;
    audio.play("uiClick");
    onDifficultyChange(next);
  };

  return (
    <div className="difficultySelector">
      <div className="difficultyOptions" role="group" aria-label={t.difficultySection}>
        {DIFFICULTY_ORDER.map((level) => (
          <button
            key={level}
            className="difficultyOption"
            type="button"
            aria-pressed={difficulty === level}
            onClick={() => select(level)}
          >
            <span className="difficultyOptionLabel">{t[DIFFICULTY_META[level].labelKey]}</span>
            <span
              className="difficultyReward"
              aria-label={`${t.coinsEarned}: +${SP_REWARDS[level]}`}
            >
              <CoinGif className="difficultyRewardIcon" />+{SP_REWARDS[level]}
            </span>
          </button>
        ))}
      </div>
      <p className="difficultyComment">{t[DIFFICULTY_META[difficulty].commentKey]}</p>
    </div>
  );
}

function SettingsIcon() {
  return <ReliefIcon name="settings" />;
}

function LoginIcon() {
  return <ReliefIcon name="login" />;
}

function BotIcon() {
  return (
    <svg
      className="botRepoIcon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2" />
      <path d="M20 14h2" />
      <path d="M15 13v2" />
      <path d="M9 13v2" />
    </svg>
  );
}
