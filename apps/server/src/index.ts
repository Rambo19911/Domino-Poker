import { randomUUID } from "node:crypto";
import { availableParallelism, loadavg } from "node:os";

import { isSeasonOpen, type SessionsEnd } from "@domino-poker/shared";

import { AdminAuditService } from "./admin/AdminAuditService.js";
import { AdminAuthService } from "./admin/AdminAuthService.js";
import { AdminInvitationsService } from "./admin/AdminInvitationsService.js";
import { AdminPlayerService } from "./admin/AdminPlayerService.js";
import { AdminPlayerWriteService } from "./admin/AdminPlayerWriteService.js";
import { AdminAnalyticsService } from "./admin/AdminAnalyticsService.js";
import { UNKNOWN_COUNTRY, type CountryResolver } from "./admin/CountryResolver.js";
import { GeoipCountryResolver } from "./admin/geoipCountryResolver.js";
import { BanService } from "./admin/BanService.js";
import { ChatModerationService } from "./admin/ChatModerationService.js";
import { isAdminStore, type BanRecord } from "./admin/AdminStore.js";
import { createAdminHandler } from "./admin/adminRoutes.js";
import { createAdminLetterHandler } from "./admin/adminLetterRoutes.js";
import { createAdminTeamHandler } from "./admin/adminTeamRoutes.js";
import { AuthService, type BanInfo } from "./auth/AuthService.js";
import { isAuthStore } from "./auth/AuthStore.js";
import { createEmailSender } from "./auth/EmailSender.js";
import { AnalystWeekService } from "./analyst/AnalystWeekService.js";
import { GameJudge } from "./analyst/GameJudge.js";
import { ChatTranslationService } from "./chat/ChatTranslationService.js";
import { GoogleCloudTranslator } from "./chat/GoogleCloudTranslator.js";
import { LobbyChat } from "./chat/LobbyChat.js";
import { PrivateTranslation } from "./chat/privateTranslate.js";
import { SaidTexts } from "./chat/SaidTexts.js";
import { createChatTranslateHandler } from "./chat/chatTranslateRoutes.js";
import { loadServerConfig } from "./config.js";
import { FriendService } from "./friends/FriendService.js";
import { createFriendHandler } from "./friends/friendRoutes.js";
import { InviteBonuses } from "./friends/InviteBonuses.js";
import { mountClassic } from "./classic/mountClassic.js";
import { startComputeProcess } from "./compute/computeProcess.js";
import { ComputeRunner } from "./compute/ComputeRunner.js";
import { mountCup } from "./cup/mountCup.js";
import { createAuthHandler } from "./http/authRoutes.js";
import { createClientErrorHandler, logClientError } from "./http/clientErrorRoutes.js";
import { createVisitHandler } from "./http/visitRoutes.js";
import { createContactHandler } from "./http/contactRoutes.js";
import { createDailyRewardsHandler } from "./http/dailyRewardsRoutes.js";
import { createDailyTaskHandler } from "./http/dailyTaskRoutes.js";
import { createWeeklyTaskHandler } from "./http/weeklyTaskRoutes.js";
import { createBossTicketHandler } from "./http/bossTicketRoutes.js";
import { createSpRewardHandler } from "./http/spRewardRoutes.js";
import { createProfileHandler } from "./http/profileRoutes.js";
import { createPyramidHandler } from "./http/pyramidRoutes.js";
import { createStatsHandler } from "./http/statsRoutes.js";
import { mountReleaseNotes } from "./releaseNotes/mountReleaseNotes.js";
import { createSlotHandler } from "./http/slotRoutes.js";
import { createSoloGameHandler } from "./http/soloGameRoutes.js";
import { createStoreHandler } from "./http/storeRoutes.js";
import { createHealthHttpServer } from "./httpServer.js";
import { DisplayIdRegistry } from "./identity/DisplayIdRegistry.js";
import { LeaderboardService } from "./leaderboard/LeaderboardService.js";
import { createLeagueHandler } from "./league/leagueRoutes.js";
import { mountLeague, serverClock } from "./league/mountLeague.js";
import { DeletionTellsTalks } from "./letters/DeletionTellsTalks.js";
import { createLetterHandler } from "./letters/letterRoutes.js";
import { LetterService } from "./letters/LetterService.js";
import { meetings } from "./letters/meetings.js";
import { talksOf } from "./letters/talksOf.js";
import { CoreMessageRouter } from "./net/messageRouter.js";
import { PostgresEventBus } from "./net/PostgresEventBus.js";
import { WebSocketGateway } from "./net/WebSocketGateway.js";
import { buildOriginAllowList } from "./net/wsOrigin.js";
import { attachSockets, drainWebSockets, gameSockets, MAX_CONNECTIONS_PER_IP } from "./net/wsTransport.js";
import { createParcelHandler } from "./parcels/parcelRoutes.js";
import { ParcelService } from "./parcels/ParcelService.js";
import { ProfileService } from "./profile/ProfileService.js";
import { PuzzleService } from "./puzzles/PuzzleService.js";
import { createPuzzleHandler } from "./puzzles/puzzleRoutes.js";
import { PyramidService } from "./pyramid/PyramidService.js";
import { FindingsService } from "./review/FindingsService.js";
import { createReviewHandler } from "./review/reviewRoutes.js";
import { ReviewService } from "./review/ReviewService.js";
import { withSeatNames } from "./review/seatNames.js";
import { GiftTill } from "./reactions/GiftTill.js";
import { RoomManager } from "./rooms/RoomManager.js";
import { isRoomLeaseStore, LeaseBackedRoomOwnershipGuard } from "./rooms/RoomOwnershipGuard.js";
import { MatchPersistence } from "./storage/MatchPersistence.js";
import { OutcomeRecorder } from "./storage/OutcomeRecorder.js";
import { BossTicketService } from "./sp/BossTicketService.js";
import { SpRewardTokens } from "./sp/SpRewardTokens.js";
import { isBossTicketStore } from "./storage/BossTicketStore.js";
import { isCoinStore } from "./storage/CoinStore.js";
import { SlotService } from "./slots/SlotService.js";
import { isSlotStore } from "./storage/SlotStore.js";
import { Calls } from "./social/Calls.js";
import { LastSeen } from "./social/LastSeen.js";
import { SocialGateway } from "./social/SocialGateway.js";
import { circleOf, SocialHub } from "./social/SocialHub.js";
import { placesOf } from "./social/places.js";
import { SoloGameService } from "./solo/SoloGameService.js";
import { isSoloGameStore } from "./storage/SoloGameStore.js";
import { isSpTokenStore } from "./storage/SpTokenStore.js";
import { isLoadoutStore } from "./storage/LoadoutStore.js";
import { isPatronStore } from "./storage/PatronStore.js";
import { isProfileStore } from "./storage/ProfileStore.js";
import { ReferralStore } from "./storage/ReferralStore.js";
import { isFinishedGamesStore } from "./storage/finishedGames.js";
import { isPyramidStore } from "./storage/PyramidStore.js";
import { isReviewStore } from "./storage/ReviewStore.js";
import { isVisitStore } from "./storage/VisitStore.js";
import { isWheelStore } from "./storage/WheelStore.js";
import { isPlayerStatsStore } from "./storage/PlayerStatsStore.js";
import { MpStatsRecorder } from "./stats/MpStatsRecorder.js";
import { DailyRewardsService } from "./daily/DailyRewardsService.js";
import { DailyTaskService } from "./daily/DailyTaskService.js";
import { TreeService } from "./daily/TreeService.js";
import { WeeklyTaskService } from "./weekly/WeeklyTaskService.js";
import { PlayerStatsService } from "./stats/PlayerStatsService.js";
import { PostgresStorage } from "./storage/PostgresStorage.js";
import { FriendStore, isPostgresDatabaseUrl, LetterStore, openStorage, PuzzleStore, SwitchStore, TeamChatStore, VerdictStore, type StoragePort } from "./storage/index.js";
import type { ScriptRunner } from "./storage/script.js";
import { SystemTurnTimerScheduler } from "./timers/SystemTurnTimerScheduler.js";
import { lightningOwners } from "./store/lightning.js";
import { LoadoutService } from "./store/LoadoutService.js";
import { StoreService } from "./store/StoreService.js";
import { createSwitchesHandler } from "./switches/switchRoutes.js";
import { SwitchService } from "./switches/SwitchService.js";
import type { CrestStore } from "./teams/crestImage.js";
import { createCrestHandler } from "./teams/crestRoutes.js";
import { mountTeams, type TeamsModule } from "./teams/mountTeams.js";
import { PostgresTeamWire } from "./teams/PostgresTeamWire.js";
import { eyeOwners } from "./teams/eyeTeams.js";
import { TeamFacts } from "./teams/TeamFacts.js";
import { createTeamHandler } from "./teams/teamRoutes.js";
import { WornCrests } from "./teams/WornCrests.js";
import { runningVersion } from "./update/runningVersion.js";
import { stopServer } from "./update/shutdown.js";
import { UpdateFiles } from "./update/UpdateFiles.js";
import { createUpdateStatusHandler } from "./update/updateRoutes.js";
import { UpdateService } from "./update/UpdateService.js";
import { MatchPayoutService } from "./wallet/MatchPayoutService.js";
import { WalletService } from "./wallet/WalletService.js";
import { isEntryHoldStore } from "./storage/EntryHoldStore.js";

const config = loadServerConfig();
const clock = serverClock(config.nodeEnv, process.env.TEST_CLOCK_OFFSET_MS);

// Fāze 10/12.3: persistence aiz StoragePort (SQLite lokāli, PostgreSQL pēc URL).
// Koordinators ir fire-and-forget — DB kļūda nedrīkst aizkavēt vai salauzt spēles plūsmu.
const storage: StoragePort & ScriptRunner & CrestStore = await openStorage(config.databaseUrl, config.pg);
const persistence = new MatchPersistence({ storage, clock });
// Which parts of the game the admin has switched off. Known before anything is served.
const switches = new SwitchService({
  store: new SwitchStore(storage),
  missing: [
    ...(config.translation.enabled ? [] : ["privateTranslate" as const]),
    // The league has its tables in PostgreSQL alone.
    ...(isPostgresDatabaseUrl(config.databaseUrl) ? [] : ["league" as const])
  ],
  clock,
  log: (line) => console.error(line)
});
await switches.start();
// Globālā Leaderboard serviss (kešots rangu momentuzņēmums; lēmums B). Pieejams
// tikai ar auth-spējīgu glabātuvi (abas to ir). Konstruēts PIRMS OutcomeRecorder,
// lai game-over → `notifyStatsChanged` (F4) varētu uz to atsaukties. Kešu atsvaidzina
// TTL (`leaderboardRefreshMs`) + stats izmaiņa (game-over/forfeit/abandon).
const leaderboard = isAuthStore(storage)
  ? new LeaderboardService({
      store: storage,
      clock,
      size: config.leaderboardSize,
      minGames: config.leaderboardMinGames,
      refreshMs: config.leaderboardRefreshMs,
      // The looks are built further down; no list is asked for before the server listens.
      listLooks: async (userIds) => (await loadouts?.listLooks(userIds)) ?? new Map()
    })
  : undefined;
// Fāze 3: kontu MP iznākumu reģistrētājs (atsevišķs no player_stats; server-authoritative).
// Fāze 4: pēc katra jauna iznākuma ieraksta paziņo leaderboard kešam (rangu pārbūve).
const outcomes = new OutcomeRecorder({
  storage,
  clock,
  ...(leaderboard ? { onStatsChanged: () => leaderboard.notifyStatsChanged() } : {}),
  onRatedGame: (game) => leagueModule?.rated(game)
});
// Opcionālā autentifikācija: gan SqliteStorage, gan PostgresStorage implementē
// AuthStore, tāpēc abos režīmos pieejama. Anonīmā spēle to neizmanto.
// Fāze 5: paroles atjaunošanas e-pasta senderis (Resend prod / console dev; prod
// bez RESEND_API_KEY → undefined → reset funkcija atspējota).
const emailSender = createEmailSender({
  resendApiKey: config.email.resendApiKey,
  emailFrom: config.email.from,
  nodeEnv: config.nodeEnv
});
/** `BanRecord` → `AuthService` `BanInfo` (reason/durationLabel/expiresAt) vai `undefined`. */
function toBanInfo(ban: BanRecord | undefined): BanInfo | undefined {
  return ban
    ? { reason: ban.reason, durationLabel: ban.durationLabel, expiresAt: ban.expiresAt }
    : undefined;
}

// Vēlu-saistīts turētājs WS gateway (ban → dzīvo sesiju atvienošanai). `current` piešķirts
// zemāk, pirms apkalpošanas; bana izpilde (runtime) to izsauc, kad gateway jau eksistē.
// `social` is the same for the second line: what ends the sessions of an account ends them on both.
const gatewayHolder: { current?: WebSocketGateway; social?: SocialGateway; hub?: SocialHub | undefined } = {};
const endSessionsHere = (userId: string, why: SessionsEnd): void => {
  gatewayHolder.current?.disconnectUser(userId, why);
  gatewayHolder.social?.disconnectUser(userId);
};
/** Whatever takes all tokens of an account away comes through here: a line that is open is never asked for its token again. The other servers do the same with their lines. */
const endSessions = (userId: string, why: SessionsEnd): void => {
  endSessionsHere(userId, why);
  void eventBus?.publish({ kind: "sessionsEnded", userId, why }).catch((error: unknown) => {
    console.error("[sessions] the other servers could not be told that an account's sessions have ended:", error);
  });
};
// Pēc-pārsaukšanas efekti VIENĀ vietā (kopīgs spēlētāja PATCH /auth/me un admin konta
// rediģēšanas ceļam; izsaukts TIKAI pie faktiskas username maiņas): (1) leaderboard kešs
// citādi rādītu veco vārdu līdz TTL; (2) dzīvās WS sesijas kešo veco vārdu kā displayId/
// profilu kopš HELLO — klusa pārstartēšana (auto-reconnect) atnes svaigu WELCOME.
// Sniedzas tikai pār ŠĪS instances sesijām (pieņemtais viena-instances
// ierobežojums — cita instance atsvaidzinās savā nākamajā HELLO).
const onUsernameChanged = (userId: string): void => {
  leaderboard?.invalidate();
  gatewayHolder.current?.refreshUserSessions(userId);
  gatewayHolder.social?.refreshUserSessions(userId);
};
const puzzles = new PuzzleStore(storage);
// Admin audita serviss (pārcelts augšup — vajadzīgs banService konstruēšanai).
const adminAudit = isAdminStore(storage) ? new AdminAuditService(storage, clock) : undefined;
// Bani (Fāze 3.1, D1). Pieejams admin+auth-spējīgai glabātuvei ar adminAudit. `onUserBanned`
// atvieno dzīvās WS sesijas pēc bana (push, NE poll). E-pasts best-effort.
const banService =
  isAdminStore(storage) && isAuthStore(storage) && adminAudit
    ? new BanService({
        store: storage,
        audit: adminAudit,
        clock,
        emailSender,
        onUserBanned: (userId) => {
          endSessions(userId, "banned");
          teams?.banned(userId);
        }
      })
    : undefined;
// Čata moderācija (Fāze 3.2): bloķēto vārdu filtrs + admin paziņojumi. Pieejama admin-spējīgai
// glabātuvei ar adminAudit. Saraksts hidratēts no DB startā (zemāk, pirms apkalpošanas).
const chatModeration =
  isAdminStore(storage) && adminAudit
    ? new ChatModerationService(storage, adminAudit, clock)
    : undefined;
// Bana pārbaužu adapteri izpildes ceļiem (login user-ban + IP-ban; WS handshake + upgrade).
const banChecker = banService
  ? async (userId: string) => toBanInfo(await banService.isUserBanned(userId))
  : undefined;
const ipBanInfo = banService
  ? async (ip: string) => toBanInfo(await banService.isIpBanned(ip))
  : undefined;
const isUserBannedBool = banService
  ? async (userId: string) => (await banService.isUserBanned(userId)) !== undefined
  : undefined;
const isIpBannedBool = banService
  ? async (ip: string) => (await banService.isIpBanned(ip)) !== undefined
  : undefined;
// When each account was last here.
const lastSeen = isAuthStore(storage) ? new LastSeen({ store: storage, clock, log: (line) => console.error(line) }) : undefined;
const authService = isAuthStore(storage)
  ? new AuthService({
      store: storage,
      clock,
      emailSender,
      appBaseUrl: config.email.appBaseUrl,
      banChecker,
      onSeen: (userId) => lastSeen?.saw(userId),
      onPasswordReset: (userId) => endSessions(userId, "passwordReset")
    })
  : undefined;
// Fāze 0: zelta monētu maks (virtuālā valūta). Gan SqliteStorage, gan PostgresStorage
// implementē CoinStore. Anonīmā spēle to neizmanto. Starta bonuss + bilance.
const wallet = isCoinStore(storage) && isBossTicketStore(storage)
  ? new WalletService({
      coins: storage,
      // Slotu spēja ir atsevišķa saskarne, ko implementē tā pati klase; ja tās nav,
      // `settleSlotSpin` atgriež `unsupported` un slotu maršruts netiek reģistrēts.
      ...(isSlotStore(storage) ? { slots: storage } : {}),
      // Turētās MP iemaksas: restarts/krahs maksas istabas laikā tās vairs nesadedzina.
      ...(isEntryHoldStore(storage) ? { entryHolds: storage } : {}),
      clock
    })
  : undefined;
// Where gifts are paid for. One for the whole server: an account gives once in ten seconds, whatever it plays.
const gifts = wallet ? new GiftTill(wallet) : undefined;
// Who gave to a cup that was played, and how many friends came by a player's link and play: the store and the looks ask
// for what that earns, the card for its trophies. And what the crystal of the team they are in opens for them, how high they have been in the league,
// and how many puzzles they have got right.
const deeds = {
  patrons: isPatronStore(storage) ? storage : undefined,
  referrals: new ReferralStore(storage),
  teams: new TeamFacts({ db: storage, clock }),
  league: { bestLevelOf: async (userId: string): Promise<number> => (await leagueModule?.bestLevelOf(userId)) ?? 0 },
  puzzles
};
// Every change of a look shows at the tables where the player sits, without a new connection.
const showLook = async (userId: string): Promise<void> => gatewayHolder.current?.refreshLoadout(userId);
// The crest of the team each player is in. Teams starts it, and tells it of every change; without Teams nobody has one.
const wornCrests: WornCrests = new WornCrests({
  db: storage,
  isOn: () => switches.isOn("teams"),
  onChange: (userId) => loadouts?.forget(userId),
  onOpened: (userId) => hub?.toUser(userId, { type: "SOCIAL_PARCEL" }),
  clock
});
// What players wear. One for the whole server: whoever shows a player asks this one, and a purchase clears what it remembers.
const loadouts =
  wallet && isLoadoutStore(storage)
    ? new LoadoutService({
        store: storage,
        wallet,
        ...deeds,
        crestOf: (userId) => wornCrests.of(userId),
        clock,
        onChange: showLook
      })
    : undefined;
// The card each player shows to others.
const profiles = wallet && loadouts && isProfileStore(storage) ? new ProfileService({ store: storage, wallet, loadouts, ...deeds, areTeamsOn: () => switches.isOn("teams") }) : undefined;
// A player's own finished multiplayer games, to look back at.
const reviews = isReviewStore(storage) ? new ReviewService({ store: storage }) : undefined;
// Fāze 4: veikals (tēmu pirkšana par monētām) virs maka. Īpašumtiesības atvasinātas no ledger.
const store = wallet
  ? new StoreService(wallet, {
      ...deeds,
      isSeasonOpen,
      onPurchase: (userId) => {
        loadouts?.forget(userId);
        void parcels?.look(userId);
      }
    })
  : undefined;
// Who plays with Lightning: every kind of table asks this as its game starts. It is bought, so nobody is asked what the players have done.
const whoOwnsLightning = wallet ? lightningOwners((userId) => wallet.listOwnedItems(userId)) : undefined;
// Who plays with Crystal Eye: asked in the same way, of the teams.
const whoHasTheEye = eyeOwners({ facts: deeds.teams, isOn: () => switches.isOn("crystalEye") });
// Domino Slots: servera puses RNG + norēķins vienā transakcijā (sk. domino-slots-integration-plan.md).
const slots = wallet && isSlotStore(storage) ? new SlotService({ wallet }) : undefined;
// Admin panelis (sk. docs/TODO/admin-panel-plan.md, Fāze 0). Iespējots TIKAI ja ir admin
// parole (config.admin.enabled), e-pasta senderis (2FA OTP) UN admin-spējīga glabātuve
// (abas to ir). Citādi `/admin/*` maršruti netiek mounted (404). Pilnīgi atsevišķa no
// spēlētāju auth: cita parole, citas tabulas, obligāts 2FA.
const adminAuth =
  config.admin.passwordHash !== undefined &&
  config.admin.email !== undefined &&
  emailSender &&
  isAdminStore(storage)
    ? new AdminAuthService({
        store: storage,
        passwordHash: config.admin.passwordHash,
        email: config.admin.email,
        emailSender,
        clock
      })
    : undefined;
// Admin spēlētāju lasīšanas serviss (Fāze 1): komponē meklēšanu/profilu/login-vēsturi no
// AuthStore + AdminStore; bilance caur WalletService (repair-on-read, NE tiešs CoinStore).
const adminPlayers =
  isAdminStore(storage) && isAuthStore(storage) && wallet
    ? new AdminPlayerService(storage, wallet)
    : undefined;
// Admin spēlētāju RAKSTĪŠANAS serviss (Fāze 2): konts/statistika/valūta/parole. Vajag arī
// authService (paroles reset plūsma) + adminAudit (katra mutācija → audit servisa iekšienē).
const adminPlayerWrites =
  isAdminStore(storage) && isAuthStore(storage) && wallet && authService && adminAudit
    ? new AdminPlayerWriteService(storage, wallet, authService, adminAudit, clock, onUsernameChanged)
    : undefined;
// Admin analītika (Fāze 4A, read-only agregāti). `GeoipCountryResolver` (D4) konstruēts TIKAI ja
// admin REĀLI iespējots (`adminAuth` truthy = parole + e-pasts + admin-store), NE tikai ja glabātuve
// to atbalsta — citādi geoip-lite DB ielādētos boot-laikā arī ar atspējotu admin (Codex).
const countries: CountryResolver = adminAuth ? new GeoipCountryResolver() : { resolve: () => UNKNOWN_COUNTRY };
const adminAnalytics =
  adminAuth && isAdminStore(storage) && isVisitStore(storage)
    ? new AdminAnalyticsService(storage, clock, countries)
    : undefined;
const adminGovernance =
  isAdminStore(storage) && isAuthStore(storage) && isPlayerStatsStore(storage) && wallet && adminAudit
    ? new DeletionTellsTalks(() => (switches.isOn("letters") ? letters : undefined), storage, wallet, adminAudit, clock, (userId) => {
        endSessions(userId, "deleted");
        gatewayHolder.hub?.circleChanged(userId);
      }, () => gatewayHolder.hub, () => teams)
    : undefined;
// Fāze: padziļinātā spēlētāja statistika. Abas glabātuves implementē PlayerStatsStore.
const playerStats = isPlayerStatsStore(storage)
  ? new PlayerStatsService({ store: storage })
  : undefined;
const letterStore = new LetterStore(storage);
// Who sat at a table with whom: whoever did may write to the other for a while. Every game with others at the table tells it.
const satTogether = meetings({ store: letterStore, isOn: () => switches.isOn("letters"), clock, log: (line) => console.error(line) });
// MP servera-autoritatīvais bid-accuracy reģistrētājs (brālis OutcomeRecorder; istabas
// īpašnieka dzīves cikla āķos). Uzkrāj no ROUND_RESULT.playerResults, persistē pie GAME_OVER.
const mpStats = isPlayerStatsStore(storage)
  ? new MpStatsRecorder({ store: storage, clock, onRecorded: (userId) => inviteBonuses?.look(userId), satTogether })
  : undefined;
// Dienas uzdevumi (atvasināts progress no player_game_results + ledger savākšana). Tikai
// ar maku + stats-store (abi vajadzīgi); reģistrētiem lietotājiem, anonīmiem 401.
const dailyTasks =
  wallet && isPlayerStatsStore(storage)
    ? new DailyTaskService({ stats: storage, wallet, clock })
    : undefined;
// Nedēļas uzdevumi (atvasināts progress no player_game_results + ledger savākšana). Tāpat kā
// dienas — tikai ar maku + stats-store; reģistrētiem lietotājiem, anonīmiem 401.
const weeklyTasks =
  wallet && isPlayerStatsStore(storage)
    ? new WeeklyTaskService({ stats: storage, wallet, clock, onClaimed: (userId) => void parcels?.look(userId) })
    : undefined;
// One for all its callers: an account's requests wait for each other in it.
const dominoTree = wallet && isFinishedGamesStore(storage) ? new TreeService({ games: storage, wallet, clock }) : undefined;
// Fāze 3: MP poda izmaksas dzinējs (atsevišķs no OutcomeRecorder; tikai ar maku).
const payouts = wallet ? new MatchPayoutService({ wallet }) : undefined;
// Fāze 2: SP balvas vienreizējie spēles tokeni (glabāti DB, lai pārdzīvo restartu).
const spRewardTokens =
  authService && wallet && isSpTokenStore(storage)
    ? new SpRewardTokens({
        store: storage,
        clock,
        // 2h: lēna/AFK/50-raundu (SP_MAX_ROUNDS) spēle var pārsniegt 30 min — tad tokens
        // izbeigtos pirms /sp/complete un zustu gan statistika, gan balva. 50 raundi reāli
        // neaizņem 2h, tāpēc statisks 2h ir droša augšējā robeža (NE dinamisks per-spēle).
        ttlMs: 2 * 60 * 60 * 1000,
        maxPerUser: 3,
        createId: () => randomUUID()
      })
    : undefined;
// Games against the bosses for points, paid for in coins.
const bossTickets = wallet && isBossTicketStore(storage) ? new BossTicketService({ store: storage, wallet, clock }) : undefined;
const instanceId = randomUUID();
const roomOwnership = isRoomLeaseStore(storage)
  ? new LeaseBackedRoomOwnershipGuard({
      store: storage,
      ownerInstanceId: instanceId,
      ttlMs: config.roomLeaseTtlMs,
      clock
    })
  : undefined;
roomOwnership?.startRenewing();
const eventBus =
  storage instanceof PostgresStorage
    ? await PostgresEventBus.open({
        connectionString: config.databaseUrl,
        instanceId,
        poolOptions: config.pg
      })
    : undefined;

// Kopīgs DisplayIdRegistry: gateway (WELCOME) un RoomManager (sēdvietas) rāda
// vienu un to pašu publisko `displayId`.
const displayIds = new DisplayIdRegistry();
// Fāze 3: bilances push sinks (WALLET_UPDATED) — piesaista gateway, kas top vēlāk.
// Maksas spēles poda izmaksa (game-over) sūta to uzvarētājiem; noklusējumā no-op.
let emitWalletUpdated: (clientId: string, balance: number, coinsWon?: number) => void = () => {};
// Fāze 7: katrai istabai īsts setTimeout-bāzēts turn timeris.
const rooms = new RoomManager({
  clock,
  displayIds,
  createTurnScheduler: () => new SystemTurnTimerScheduler({ clock }),
  // Fāze 12.1: konfigurējams turna ilgums (countdown) no TURN_DURATION_MS.
  turnDurationMs: config.turnDurationMs,
  // Fāze 10.3: partijas sākums + visi room eventi → persistence (blakusefekts).
  // Fāze 3: partijas sākums + fināls → arī kontu iznākumu reģistrētājs.
  onMatchStarted: (record) => {
    persistence.matchStarted(withSeatNames(record, (clientId) => gatewayHolder.current?.getSeatProfile(clientId)?.username));
    outcomes.matchStarted(record);
    // Fāze 3: maksas spēlēm kešo podu + sastāvu poda izmaksai pie GAME_OVER.
    payouts?.matchStarted(record);
    // Statistika: kešo reģistrēto cilvēku sastāvu MP bid-accuracy uzkrāšanai.
    mpStats?.matchStarted(record);
    updates.nudge();
  },
  onMatchEvents: (events) => {
    persistence.events(events);
    // Statistika: uzkrāj MP bid-accuracy no ROUND_RESULT (PIRMS GAME_OVER tajā pašā batch).
    mpStats?.recordEvents(events);
  },
  onEyeOpened: (matchId, opening) => persistence.eyeOpened(matchId, opening),
  onMatchFinished: (matchId, standings, away) => {
    outcomes.gameOver(matchId, standings);
    // Statistika: persistē MP per-cilvēka rindu (vieta no standings + uzkrātie skaitītāji).
    mpStats?.gameOver(matchId, standings, away);
    // Fāze 3: sadala podu top-2 reģistrētajiem cilvēkiem un push WALLET_UPDATED.
    // Fire-and-forget (idempotents pēc matchId; kešs neatkarīgs no istabas dzīves cikla).
    if (payouts) {
      void payouts
        .gameOver(matchId, standings)
        .then((results) => {
          // coinsWon = šīs izmaksas summa → spēles beigu summary "+N" (Fāze 6).
          for (const result of results) emitWalletUpdated(result.clientId, result.balance, result.amount);
        })
        .catch((error: unknown) => console.error("[payout] settlement failed:", error));
    }
    updates.nudge();
  },
  onPlayerForfeited: (matchId, corePlayerId) => {
    outcomes.playerForfeited(matchId, corePlayerId);
    // Fāze 3: forfeitētājs izslēgts no poda izmaksas (pat ja bot-spēle finišē augstu).
    payouts?.playerForfeited(matchId, corePlayerId);
  },
  onRoomAbandoned: (matchId) => {
    outcomes.matchAbandoned(matchId);
    payouts?.matchAbandoned(matchId);
    // Statistika: bez GAME_OVER nav autoritatīvas vietas → aizmirst (nepersistē).
    mpStats?.forget(matchId);
    updates.nudge();
  },
  // The server stops: no loss is recorded, no pot is paid, and the fees stay held for `stopServer` to return.
  onRoomCancelled: (matchId) => {
    outcomes.forget(matchId);
    mpStats?.forget(matchId);
    payouts?.matchCancelled(matchId);
  },
  // Pirms-spēles atskaite uz galda, lai lēnāki klienti paspēj ielādēt galdu
  // pirms sākas solījumi (sk. RoomManager.startGame / GAME_STARTING).
  preGameDelayMs: config.preGameDelayMs,
  // Botu gājienus izspēlē PA VIENAM ar aizturi (secīga plūsma + cilvēka turn
  // deadline sākas tikai tad, kad boti nospēlējuši). trickPauseMs ≥ klienta
  // aizture (config validē apakšējo robežu).
  botPaceMs: config.botPaceMs,
  trickPauseMs: config.trickPauseMs,
  // Grace (Fāze 3 5.6): (a) per-sēdvietas auto-forfeit, ja spēlētājs paliek
  // offline, kamēr citi turpina; (b) pilnas istabas iznīcināšana, ja VISI cilvēki
  // atvienojušies. Dod laiku refresh/reconnect atgriezties pirms forfeit/iznīcināšanas.
  abandonGraceMs: config.abandonGraceMs
});
// Fāze 3.2: bloķēto vārdu filtrs (admin-rediģējams saraksts) → `****`. One function for the
// lobby's chat and for the chats of the cup's tables: one list of words serves both.
const filterChatText = chatModeration ? (text: string) => chatModeration.filter(text) : undefined;
// The lines of all of them, as they were shown: the translation route translates nothing else.
const said = new SaidTexts();
const chat = new LobbyChat({
  clock,
  said,
  // Cik čata ziņas paturēt atmiņā / ielādēt no DB startā (čats pārdzīvo restartu).
  historyLimit: config.chatHistoryLimit,
  // Fāze 10.3: pieņemtā ziņa → DB (fire-and-forget).
  onMessage: (message) => persistence.chatMessage(message),
  ...(filterChatText ? { filterText: filterChatText } : {})
});
const translator =
  config.translation.enabled && config.translation.projectId !== undefined
    ? new GoogleCloudTranslator({
        projectId: config.translation.projectId,
        location: config.translation.location,
        credentialsFile: config.translation.credentialsFile
      })
    : undefined;
const chatTranslation = translator
  ? new ChatTranslationService({
      translator,
      clock,
      dailyCharLimit: config.translation.dailyCharLimit,
      monthlyCharLimit: config.translation.monthlyCharLimit,
      cacheMaxEntries: config.translation.cacheMaxEntries
    })
  : undefined;
// For the chats only a few can read: the same service, and nothing of it where the public ones could find it.
const privateTranslation = new PrivateTranslation({
  service: chatTranslation,
  isOn: () => switches.isOn("privateTranslate"),
  maxKept: config.translation.cacheMaxEntries,
  log: (line) => console.error(line)
});
// Hidratācija startā: ielādējam pēdējās ziņas no DB, lai CHAT_HISTORY jaunam
// dalībniekam iekļautu pirms-restarta ziņas. Top-level await (ESM modulis).
try {
  chat.hydrate(await storage.loadRecentChatMessages(config.chatHistoryLimit));
} catch (error) {
  console.error("[persistence] chat hydrate failed:", error);
}
// Fāze 3.2: ielādējam bloķēto vārdu sarakstu atmiņā (filtrs nedrīkst prasīt DB katrai ziņai).
if (chatModeration) {
  try {
    await chatModeration.hydrate();
  } catch (error) {
    console.error("[chat-moderation] blocked words hydrate failed:", error);
  }
}
// Produkcijā koalescējam LOBBY_STATE broadcastus, lai pie liela klientu
// skaita (1000+) istabu izmaiņu plūsma neveidotu fanout pārslodzi.
const router = new CoreMessageRouter({
  rooms,
  chat,
  lobbyStateDebounceMs: config.lobbyStateDebounceMs,
  mayStartGame: () => updates.mayStartGame(),
  ...(whoOwnsLightning ? { lightningOwners: whoOwnsLightning } : {}),
  eyeOwners: whoHasTheEye,
  ...(roomOwnership ? { roomOwnership } : {}),
  // Fāze 3: maksas istabu dalības maksas debets/refunds (entry/join/leave/delete/TTL).
  ...(wallet ? { wallet } : {}),
  ...(gifts ? { gifts } : {})
});
const gateway = new WebSocketGateway({
  clock,
  displayIds,
  router,
  newGuestsPerHour: config.newGuestsPerHour,
  ...(storage instanceof PostgresStorage ? { durableSessionStore: storage } : {}),
  ...(eventBus ? { eventBus } : {}),
  // Opcionālā autentifikācija: HELLO authToken → lietotājs (username pārraksta displayId).
  ...(authService
    ? {
        // Fāze 0: WELCOME nes goldBalance ielogotam — atrisinām bilanci kopā ar auth
        // (gateway WELCOME sūtīšana paliek sinhrona). `getBalance` = repair-on-read.
        resolveAuth: async (token: string) => {
          const resolved = await authService.resolvePublic(token);
          if (!resolved || !wallet) {
            return resolved;
          }
          return { ...resolved, goldBalance: await wallet.getBalance(resolved.userId) };
        }
      }
    : {}),
  // Fāze 3.1, D1(c): banots autentificēts handshake → HARD reject (viena DB pārbaude uz handshake).
  ...(isUserBannedBool ? { isUserBanned: isUserBannedBool } : {}),
  ...(loadouts ? { resolveLoadout: (userId: string) => loadouts.resolvePublicLoadout(userId) } : {})
});
// Vēlu-saistīts: bana izpilde (disconnectUser) tagad var atrast dzīvās sesijas.
gatewayHolder.current = gateway;
// Who is online and at which table, and who hears of it: friends, and those in the same team.
const friends = new FriendStore(storage);
const hub: SocialHub | undefined = lastSeen
  ? new SocialHub({
      // Asked only while somebody is online: the teams further down are there by then.
      circleOf: async (userId) => circleOf(...(await Promise.all([friends.friendsOf(userId), teams?.service.matesOf(userId) ?? []]))),
      asksFor: async (userId) => (await friends.list(userId)).asking.length,
      teamWaits: async (userId) => teams?.waits(userId),
      lettersWait: async (userId) => letters?.waits(userId),
      onVisit: (userId) => {
        inviteBonuses?.look(userId);
        teams?.visited(userId);
      },
      // Asked only while somebody is online: by then every game below is there.
      placesOf: () =>
        placesOf({ poker: rooms, sessions: gateway, classic: classicModule?.rooms, cup: cupModule?.tables, league: leagueModule, mayStartGame: () => updates.mayStartGame() }),
      lastSeen,
      clock,
      createScheduler: () => new SystemTurnTimerScheduler({ clock }),
      log: (line) => console.error(line)
    })
  : undefined;
gatewayHolder.hub = hub;
// Friends called to a table: only while their pages can hear it.
const calls = hub ? new Calls({ poker: rooms, sessions: gateway, hub, mayStartGame: () => updates.mayStartGame(), clock }) : undefined;
// The social line: a second, small connection of everybody signed in, for news. It never touches a game.
const social = new SocialGateway({
  clock,
  hub,
  ...(authService ? { resolveAuth: (token: string) => authService.resolvePublic(token) } : {}),
  ...(isUserBannedBool ? { isUserBanned: isUserBannedBool } : {}),
  isSwitchedOn: () => switches.isOn("social")
});
gatewayHolder.social = social;
// What a player has earned and not opened yet.
const parcels = profiles
  ? new ParcelService({
      db: storage,
      profiles,
      teams: deeds.teams,
      onOpened: (userId, { balance }) => {
        hub?.toUser(userId, { type: "SOCIAL_PARCEL" });
        gateway.sendToAccount(userId, { type: "WALLET_UPDATED", balance });
      },
      onLaid: (userId) => hub?.toUser(userId, { type: "SOCIAL_PARCEL" }),
      clock,
      log: (line) => console.error(line)
    })
  : undefined;
// The coins for invited friends: laid ready in the background, once a friend has played enough.
const inviteBonuses =
  hub && wallet && isFinishedGamesStore(storage)
    ? new InviteBonuses({
        db: storage,
        games: storage,
        online: () => hub.online(),
        isOn: () => switches.isOn("inviteBonus"),
        tell: (userId) => hub.toUser(userId, { type: "SOCIAL_PARCEL" }),
        friendPlays: (inviterId) => void parcels?.look(inviterId),
        clock,
        log: (line) => console.error(line)
      })
    : undefined;
inviteBonuses?.start();
// Teams: the books of their days, who leads, and what players do. Made before anybody can come: after that it can not be told any more how long nobody was here.
const teams: TeamsModule | undefined =
  hub && chatModeration && isAuthStore(storage) && isFinishedGamesStore(storage)
    ? await mountTeams({
        db: storage,
        pictures: storage,
        accounts: storage,
        words: chatModeration,
        onBalance: (userId, balance) => gateway.sendToAccount(userId, { type: "WALLET_UPDATED", balance }),
        onFounded: (userId) => void parcels?.look(userId),
        arePayoutsOn: () => switches.isOn("teamPayouts"),
        isCrystalOn: () => switches.isOn("crystal"),
        worn: wornCrests,
        leaderMail: emailSender && { sender: emailSender, isOn: () => switches.isOn("teams"), gameUrl: config.email.appBaseUrl },
        hub,
        wire: storage instanceof PostgresStorage ? new PostgresTeamWire({ connectionString: config.databaseUrl, db: storage, log: (line) => console.error(line) }) : undefined,
        clock,
        log: (line) => console.error(line)
      })
    : undefined;
// Letters between two players.
const letters: LetterService | undefined =
  hub && chatModeration && isProfileStore(storage)
    ? new LetterService({ store: letterStore, talksOf: talksOf(storage), accounts: storage, words: chatModeration, hub, clock, log: (line) => console.error(line) })
    : undefined;
switches.onChange((off) => {
  // What was owed while the bonus was off is laid ready now; still off, it does nothing.
  inviteBonuses?.roundNow();
  void wornCrests.switched();
  // Before the line itself is closed, or its pages would never hear why.
  hub?.switched(off);
  if (off.includes("social")) social.switchOff();
});
await eventBus?.start((message) => {
  if (message.kind === "broadcast") {
    gateway.deliverRemoteBroadcast(message.event);
    return;
  }
  if (message.kind === "supersede") {
    gateway.closeRemoteSupersededPlayer(message.playerId);
    return;
  }
  if (message.kind === "sessionsEnded") {
    endSessionsHere(message.userId, message.why);
    return;
  }
  gateway.deliverRemoteToPlayer(message.playerId, message.event);
});

// Servera-iniciēti (pacētā izspēle / turn timeout) atjauninājumi → piegāde
// sēdošajiem cilvēkiem; GAME_OVER pie šī ceļa iznīcina pabeigto istabu (router).
rooms.setGameUpdateSink((roomId, events) =>
  router.deliverServerGameUpdate(gateway, roomId, events, clock())
);
// Fāze 3: tagad, kad gateway pastāv, piesaista bilances push (poda izmaksai pie game-over).
if (payouts) {
  emitWalletUpdated = (clientId, balance, coinsWon) =>
    gateway.sendToPlayer(clientId, {
      type: "WALLET_UPDATED",
      balance,
      ...(coinsWon !== undefined ? { coinsWon } : {})
    });
}
// Fāze 3: partijas sākumā attiecinām katru cilvēka sēdvietu uz autentificēto userId
// (ja ielogojies) statistikas vajadzībām. Anonīmam → undefined (nesaskaitās).
rooms.setUserIdResolver((clientId) => gateway.getUserId(clientId));
// Fāze 4: seat avatars/tituls/username citiem spēlētājiem (waiting room + galds).
rooms.setSeatProfileResolver((clientId) => gateway.getSeatProfile(clientId));
// Leaderboard fāze: seat globālā ranga badge (svaigi no keša katrā getRoomView).
// Tikai reģistrētiem (clientId → userId); anonīmiem/botiem → undefined (nav badge).
if (leaderboard) {
  rooms.setRankBadgeResolver((clientId) => {
    const userId = gateway.getUserId(clientId);
    return userId ? (leaderboard.getRankBadge(userId) ?? undefined) : undefined;
  });
}
// M3: kad spēlētājs zaudē istabas dalību (pamet / forfeit / istabu iznīcina) un
// nav tiešsaistē, atbrīvojam viņa durable sesiju (token + displayId), lai
// `tokens`/displayId neaugtu neierobežoti.
rooms.setMemberDepartedHandler((clientId) => {
  const released = gateway.releaseSession(clientId);
  if (released !== undefined && typeof released.then === "function") {
    void released.catch((error: unknown) => {
      console.error(`[sessions] failed to release session for ${clientId}:`, error);
    });
  }
});

// `/metrics` ziņo aktīvo savienojumu skaitu (slodzes testam + VPS uzraudzībai);
// PG režīmā pievieno DB veselību (SELECT 1 latency + pool piesātinājums).
// Weekly Cup. With CUP_MODE=off (the default) this is `undefined`: no route, no
// wake loop, no connection, no row.
const cupModule = mountCup({
  mode: config.cupMode,
  databaseUrl: config.databaseUrl,
  auth: authService,
  wallet,
  gifts,
  clock,
  webOrigins: config.webOrigins,
  dev: config.nodeEnv !== "production",
  trustProxy: config.trustProxy,
  createScheduler: () => new SystemTurnTimerScheduler({ clock }),
  pace: { botPaceMs: config.botPaceMs, trickPauseMs: config.trickPauseMs },
  ...(filterChatText ? { chatFilter: filterChatText } : {}),
  said,
  loadoutOf: (link) => gateway.getSeatProfile(link.clientId)?.loadout,
  listLooks: loadouts?.listLooks,
  lightningOwners: whoOwnsLightning,
  satTogether,
  eyeOwners: whoHasTheEye,
  // On both lines, as the coins of a team (`mountTeams`).
  onBalance: (userId, balance) => {
    gateway.sendToAccount(userId, { type: "WALLET_UPDATED", balance });
    hub?.toUser(userId, { type: "SOCIAL_COINS", balance, by: "cup" });
  },
  roundKept: () => compute.nudge()
});
// The cup's tables and live topics reach their players through the gateway, which knows them only as an extension.
if (cupModule) {
  gateway.attach(cupModule.extension);
}

// Classic Domino. With CLASSIC_MODE=off (the default) this is `undefined`: no
// extension, no reconcile loop, no connection, no row, no CLASSIC_ frame.
const classicModule = mountClassic({
  mode: config.classicMode,
  fives: config.classicFives,
  databaseUrl: config.databaseUrl,
  auth: authService,
  wallet,
  gifts,
  clock,
  createScheduler: () => new SystemTurnTimerScheduler({ clock }),
  botPaceMs: config.botPaceMs,
  chatFilter: filterChatText,
  said,
  // J19 (07, "Vienlaicīgums"): Classic only asks; MP and the cup are not changed.
  busyElsewhere: (person) => rooms.roomOf(person.clientId) !== undefined || (person.userId !== undefined && cupModule?.tables.isPlaying(person.userId) === true),
  mayStartGame: () => updates.mayStartGame(),
  matchChanged: () => updates.nudge(),
  profileOf: (link) => {
    const profile = link.userId === undefined ? undefined : gateway.getSeatProfile(link.clientId);
    return { avatar: profile?.avatar ?? null, loadout: profile?.loadout };
  },
  listLooks: loadouts?.listLooks,
  lightningOwners: whoOwnsLightning,
  satTogether,
  webOrigins: config.webOrigins,
  dev: config.nodeEnv !== "production",
  trustProxy: config.trustProxy
});
if (classicModule) {
  gateway.attach(classicModule.extension);
}

// The weekly league. Without PostgreSQL this is `undefined`. Its games are not counted for an update: they are saved, and go on after it.
const leagueModule = mountLeague({
  databaseUrl: config.databaseUrl,
  clock,
  createScheduler: () => new SystemTurnTimerScheduler({ clock }),
  pace: { botPaceMs: config.botPaceMs, trickPauseMs: config.trickPauseMs },
  botsWait: () => compute.nudge(),
  lightningOwners: whoOwnsLightning,
  eyeOwners: whoHasTheEye,
  listOwnedItems: wallet ? (userId) => wallet.listOwnedItems(userId) : undefined,
  listLooks: loadouts?.listLooks,
  isOn: () => switches.isOn("league"),
  gameEnded: (userId) => inviteBonuses?.look(userId),
  prizeCame: (userId) => hub?.toUser(userId, { type: "SOCIAL_PARCEL" })
});
if (leagueModule) {
  gateway.attach(leagueModule.extension);
  switches.onChange(() => leagueModule.switched());
}

// What's new: the notes of this release, and which releases players have had.
const releaseNotes = mountReleaseNotes({
  storage,
  auth: authService,
  translator,
  webOrigins: config.webOrigins,
  clock,
  dev: config.nodeEnv !== "production",
  trustProxy: config.trustProxy
});

// The server's part of an update. Without UPDATE_DIR it sleeps: it knows the version and allows every game.
const logUpdate = (line: string): void => console.error(line);
const updateMailTo = config.admin.email ?? config.email.contactTo;
const updates = new UpdateService({
  files: config.update.dir === undefined ? undefined : new UpdateFiles(config.update.dir, logUpdate),
  version: runningVersion(logUpdate),
  times: config.update,
  clock,
  activeHumans: () => rooms.playingHumans() + (classicModule?.rooms.playingHumans() ?? 0) + (cupModule?.tables.playingHumans() ?? 0),
  blackout: async () => (await cupModule?.inPlay()) ?? false,
  mailAdmin:
    emailSender !== undefined && updateMailTo !== undefined
      ? (subject, text) => emailSender.sendAdminNotice(updateMailTo, subject, text)
      : undefined,
  log: logUpdate
});
await updates.start();

// The Match Analyst's verdict on each finished game of the rooms and the league.
const judge = reviews ? new GameJudge({ store: new VerdictStore(storage), reviews, league: leagueModule?.reviews, isOn: () => switches.isOn("analyst"), clock, log: (line) => console.error(line) }) : undefined;
// What takes seconds to work out: the strong bots of the league, who plays best in the cup, and last the verdicts, for which nobody waits. Its process is there only while a job waits.
const compute = new ComputeRunner({ queues: [...(leagueModule ? [leagueModule.bots] : []), ...(cupModule ? [cupModule.bestPlay] : []), ...(judge ? [judge] : [])], start: startComputeProcess, log: (line) => console.error(line) });
compute.start();

const server = createHealthHttpServer({
  connectionCount: () => gateway.onlineCount(),
  // The API modules in precedence order: the first that claims a request answers it. Most own
  // their paths alone, but Classic claims everything under /classic/, so matches against bots,
  // /classic/solo/, stand before it, and the daily tasks claim everything under /daily/, so the
  // pyramid, /daily/pyramid, the puzzles, /daily/puzzles, and the wheel, /daily/rewards and
  // /daily/wheel/spin, stand before them. So do the crests, /teams/crest/, before the teams. A new
  // module adds one entry here.
  apiHandlers: [
    ...(chatTranslation
      ? [
          createChatTranslateHandler({
            translation: chatTranslation,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy,
            rateLimitPerMinute: config.translation.rateLimitPerMinute,
            isChatText: (text) => said.has(text)
          })
        ]
      : []),
    // Teams and reported letters in the admin's panel: before the rest of it, which claims everything under /admin/.
    ...(adminAuth && teams ? [createAdminTeamHandler({ adminAuth, house: teams.house, webOrigins: config.admin.webOrigins, dev: config.nodeEnv !== "production" })] : []),
    ...(adminAuth && adminAudit ? [createAdminLetterHandler({ adminAuth, letters: letterStore, audit: adminAudit, clock, webOrigins: config.admin.webOrigins, dev: config.nodeEnv !== "production" })] : []),
    // Admin panelis (`/admin/*`) — tikai ja admin iespējots (parole + e-pasts + admin-store).
    ...(adminAuth &&
    adminAudit &&
    adminPlayers &&
    adminPlayerWrites &&
    banService &&
    chatModeration &&
    adminAnalytics &&
    adminGovernance
      ? [
          createAdminHandler({
            adminAuth,
            audit: adminAudit,
            players: adminPlayers,
            playerWrites: adminPlayerWrites,
            bans: banService,
            chatModeration,
            // Fāze 3.2: admin paziņojums → LobbyChat.announce (vēsturē) + broadcast visiem.
            onAnnounce: (text: string) => {
              const message = chat.announce(text);
              if (!message) {
                return false;
              }
              gatewayHolder.current?.broadcast({ type: "CHAT_MESSAGE", ...message });
              return true;
            },
            analytics: adminAnalytics,
            governance: adminGovernance,
            ...(isFinishedGamesStore(storage) ? { invitations: new AdminInvitationsService({ db: storage, games: storage, clock }) } : {}),
            ...(leaderboard ? { leaderboard } : {}),
            leaderboardConfig: { minGames: config.leaderboardMinGames, size: config.leaderboardSize },
            ...(cupModule ? { cup: cupModule.admin } : {}),
            updates: { service: updates, history: async () => releaseNotes?.history() ?? [] },
            switches: {
              service: switches,
              busy: () => ({ connections: social.connections(), queue: judge?.waiting() ?? 0, load: loadavg()[0]! / availableParallelism() }),
              puzzles
            },
            webOrigins: config.admin.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    // Kontaktforma (`POST /contact`) — pieejama tikai, ja ir e-pasta senderis (tāpat
    // kā paroles atjaunošana); anonīmiem atļauta, ar IP rate-limit anti-spam.
    ...(emailSender && config.email.contactTo !== undefined
      ? [
          createContactHandler({
            email: emailSender,
            to: config.email.contactTo,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService && wallet && spRewardTokens && playerStats
      ? [
          createSpRewardHandler({
            auth: authService,
            wallet,
            tokens: spRewardTokens,
            stats: playerStats,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && wallet && bossTickets
      ? [
          createBossTicketHandler({
            auth: authService,
            tickets: bossTickets,
            wallet,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    // Klienta kļūdu ziņojumi (`POST /stats/client-error`) → viena JSON rinda žurnālā.
    createClientErrorHandler({
      report: logClientError,
      webOrigins: config.webOrigins,
      clock,
      dev: config.nodeEnv !== "production",
      trustProxy: config.trustProxy
    }),
    // How far each visit came (`POST /stats/visit`): numbers for the admin's analytics, guests included.
    ...(isVisitStore(storage)
      ? [
          createVisitHandler({
            store: storage,
            countries,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService && playerStats && store
      ? [
          createStatsHandler({
            auth: authService,
            stats: playerStats,
            store,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && isPyramidStore(storage) && isAuthStore(storage)
      ? [
          createPyramidHandler({
            auth: authService,
            pyramid: new PyramidService({ store: storage, clock, listLooks: loadouts?.listLooks }),
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService
      ? [
          createPuzzleHandler({
            auth: authService,
            service: new PuzzleService({ store: puzzles, clock, onTitle: (userId) => void parcels?.look(userId) }),
            isOn: () => switches.isOn("puzzles"),
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && dominoTree && isWheelStore(storage) && isFinishedGamesStore(storage) && isCoinStore(storage)
      ? [
          createDailyRewardsHandler({
            auth: authService,
            rewards: new DailyRewardsService({ store: storage, tree: dominoTree, clock }),
            tree: dominoTree,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && dailyTasks
      ? [
          createDailyTaskHandler({
            auth: authService,
            daily: dailyTasks,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && weeklyTasks
      ? [
          createWeeklyTaskHandler({
            auth: authService,
            weekly: weeklyTasks,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && store && loadouts
      ? [
          createStoreHandler({
            auth: authService,
            store,
            loadouts,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && profiles
      ? [
          createProfileHandler({
            auth: authService,
            profiles,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService && hub && calls && isAuthStore(storage) && isProfileStore(storage) && isFinishedGamesStore(storage)
      ? [
          createFriendHandler({
            auth: authService,
            service: new FriendService({
              db: storage,
              accounts: storage,
              games: storage,
              hub,
              calls,
              isBonusOn: () => switches.isOn("inviteBonus"),
              onLaid: (bonuses) => inviteBonuses?.laid(bonuses),
              onBlock: (blocker, other) => {
                if (switches.isOn("letters")) letters?.blockChanged(blocker, other);
              },
              clock,
              log: (line) => console.error(line)
            }),
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService && parcels
      ? [
          createParcelHandler({
            auth: authService,
            service: parcels,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(teams
      ? [
          createCrestHandler({
            crests: teams.crests,
            isOn: () => switches.isOn("teams"),
            webOrigins: config.webOrigins,
            clock,
            trustProxy: config.trustProxy,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && teams && isProfileStore(storage)
      ? [
          createTeamHandler({
            auth: authService,
            service: teams.service,
            chat: teams.chat,
            lines: new TeamChatStore(storage),
            translation: privateTranslation,
            accounts: storage,
            isOn: () => switches.isOn("teams"),
            webOrigins: config.webOrigins,
            clock,
            trustProxy: config.trustProxy,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && letters
      ? [
          createLetterHandler({
            auth: authService,
            service: letters,
            translation: privateTranslation,
            isOn: () => switches.isOn("letters"),
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    ...(authService && leagueModule
      ? [
          createLeagueHandler({
            auth: authService,
            pages: leagueModule.pages,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService && reviews
      ? [
          createReviewHandler({
            auth: authService,
            reviews,
            ranking: new AnalystWeekService({ store: new VerdictStore(storage), db: storage, listLooks: loadouts?.listLooks, size: config.leaderboardSize, isOn: () => switches.isOn("analyst"), clock }),
            findings: store && new FindingsService({ verdicts: new VerdictStore(storage), reviews, listOwned: (userId) => store.listOwned(userId) }),
            league: leagueModule?.reviews,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy
          })
        ]
      : []),
    ...(authService && slots
      ? [
          createSlotHandler({
            auth: authService,
            slots,
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production"
          })
        ]
      : []),
    createUpdateStatusHandler({
      status: () => updates.status(),
      webOrigins: config.webOrigins,
      clock,
      dev: config.nodeEnv !== "production",
      trustProxy: config.trustProxy
    }),
    createSwitchesHandler({
      off: () => switches.off(),
      webOrigins: config.webOrigins,
      clock,
      dev: config.nodeEnv !== "production",
      trustProxy: config.trustProxy
    }),
    ...(cupModule ? [cupModule.handler] : []),
    // Not a part of Classic's module: that one is there only with PostgreSQL and CLASSIC_MODE.
    ...(authService && isSoloGameStore(storage)
      ? [
          createSoloGameHandler({
            auth: authService,
            games: new SoloGameService({ store: storage, clock }),
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            fives: config.classicMode === "on" && config.classicFives === "on"
          })
        ]
      : []),
    ...(classicModule ? [classicModule.handler] : []),
    ...(releaseNotes ? [releaseNotes.handler] : []),
    ...(authService
      ? [
          createAuthHandler({
            auth: authService,
            leaderboard,
            ...(wallet ? { wallet } : {}),
            webOrigins: config.webOrigins,
            clock,
            dev: config.nodeEnv !== "production",
            trustProxy: config.trustProxy,
            // Fāze 3.1, D1: IP-bans → login 403 (konta banu pārbauda AuthService pirms token).
            ...(ipBanInfo ? { isIpBanned: ipBanInfo } : {}),
            // Username maiņa → leaderboard invalidācija + dzīvo WS sesiju klusa pārstartēšana.
            onUsernameChanged,
            // Weekly Cup: the name frozen at the draw stays the account's while it plays on (decision 29).
            ...(cupModule ? { nameFrozen: (userId: string) => cupModule.nameFrozen(userId) } : {}),
            // Fāze 0.4: login mēģinājumu audits (admin panelis). Fire-and-forget; DB kļūda
            // nedrīkst lauzt login. Tikai ja glabātuve atbalsta admin (login_attempts tabula).
            ...(isAdminStore(storage)
              ? {
                  onLoginAttempt: (attempt) => {
                    const adminStore = storage;
                    void adminStore
                      .appendLoginAttempt({
                        id: randomUUID(),
                        userId: attempt.userId,
                        usernameTried: attempt.usernameTried,
                        ip: attempt.ip,
                        userAgent: attempt.userAgent,
                        source: attempt.source,
                        success: attempt.success,
                        createdAt: clock()
                      })
                      .catch((error: unknown) => {
                        console.error("[admin] login attempt record failed:", error);
                      });
                  }
                }
              : {})
          })
        ]
      : [])
  ],
  ...(storage instanceof PostgresStorage
    ? {
        dbHealth: async () => {
          const report = await storage.healthCheck();
          // Pievieno event-bus pool atsevišķi (tas dzīvo PostgresEventBus, ne storage).
          return eventBus ? { ...report, eventBusPool: eventBus.poolStats() } : report;
        }
      }
    : {})
});
// Decision B: WebSocket uz tā paša HTTP servera/porta caur `upgrade`. Any path that is not named here is cut.
const paths = new Map([
  ["/ws", gameSockets(gateway)],
  ["/ws/social", { endpoint: social, maxConnectionsPerIp: MAX_CONNECTIONS_PER_IP.social, sweeps: [{ everyMs: 15_000, run: () => social.sweep() }] }]
]);
const sockets = attachSockets(server, paths, {
  // Fāze 3.1, D1(c/d): banots IP → noraidīts pie WS upgrade pirms socket pieņemšanas.
  ...(isIpBannedBool ? { isIpBanned: isIpBannedBool } : {}),
  trustProxy: config.trustProxy,
  // Cross-site WebSocket hijacking: public game origins + WEB_ORIGIN (+ loopback in dev).
  allowedOrigins: buildOriginAllowList(config.webOrigins, config.nodeEnv !== "production")
});

// Klausīšanās kļūda (piem. aizņemts ports) IR fatāla: bez šī tā nonāktu zemāk esošajā
// `uncaughtException` tīklā un process paliktu dzīvs, neko neapkalpojot.
server.once("error", (error) => {
  console.error("[fatal] HTTP server failed to listen:", error);
  process.exit(1);
});
server.listen(config.httpPort, config.serverHost, () => {
  console.log(
    `Domino Poker multiplayer server listening on ${config.serverHost}:${config.httpPort} ` +
      `(HTTP /health + /metrics, WS /ws) [${config.nodeEnv}]`
  );
});

// Fāze 5: periodiska beigušos auth tokenu tīrīšana. Token validācija jau noraida
// beigušos (`expires_at <= now`), bet rindas paliek DB — bez tīrīšanas `auth_tokens`
// aug neierobežoti. Tikai ja storage atbalsta auth. Best-effort: DB kļūda nedrīkst
// lauzt serveri. Sweep uzreiz pie starta (notīra uzkrājumus pēc dīkstāves/restartiem)
// un tad atkārtoti ik AUTH_TOKEN_CLEANUP_INTERVAL_MS, kamēr serveris darbojas.
const AUTH_TOKEN_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6h
let authTokenCleanupTimer: ReturnType<typeof setInterval> | undefined;
if (isAuthStore(storage)) {
  const authTokenStore = storage;
  const sweepExpiredAuthTokens = (): void => {
    const now = clock();
    void authTokenStore.deleteExpiredAuthTokens(now).catch((error: unknown) => {
      console.error("[auth] expired token cleanup failed:", error);
    });
    // Fāze 5: arī beigušies paroles atjaunošanas tokeni (tā pati politika).
    void authTokenStore.deleteExpiredPasswordResetTokens(now).catch((error: unknown) => {
      console.error("[auth] expired password-reset token cleanup failed:", error);
    });
    // Admin panelis (Fāze 0): beigušās admin sesijas + OTP kodi (tā pati politika).
    if (adminAuth) {
      void adminAuth.cleanup().catch((error: unknown) => {
        console.error("[admin] expired session/code cleanup failed:", error);
      });
    }
    void gateway.endUnusedSessions().catch((error: unknown) => {
      console.error("[sessions] ending the unused sessions failed:", error);
    });
  };
  sweepExpiredAuthTokens();
  authTokenCleanupTimer = setInterval(sweepExpiredAuthTokens, AUTH_TOKEN_CLEANUP_INTERVAL_MS);
  // unref: tīrīšanas taimeris netur procesu mākslīgi dzīvu, ja viss pārējais beidzies.
  authTokenCleanupTimer.unref();
}

// Turēto MP iemaksu saskaņošana: atmaksā katru iemaksu, kuras istaba vairs nav dzīva.
// Pēc restarta/kraha tās ir VISAS iepriekšējā procesa maksas istabas un mači (stāvoklis
// bija tikai atmiņā). Istaba ir dzīva, ja tā eksistē šajā procesā, tās banka vēl gaida
// norēķinu, vai citai instancei uz to ir nebeigusies noma (PG daudz-instanču režīms;
// pēc restarta vecā procesa nomas beidzas ROOM_LEASE_TTL_MS laikā, tāpēc atkārtojam).
const ENTRY_HOLD_RECONCILE_INTERVAL_MS = 60 * 1000;
const leaseStore = isRoomLeaseStore(storage) ? storage : undefined;
const isRoomLive = async (roomId: string): Promise<boolean> => {
  if (rooms.hasRoom(roomId) || payouts?.isPending(roomId)) return true;
  const lease = await leaseStore?.getRoomLease(roomId);
  return lease !== undefined && lease.expiresAt > clock();
};
let reconcilingEntryHolds = false;
const reconcileEntryHolds = async (): Promise<void> => {
  if (!wallet || reconcilingEntryHolds) return;
  reconcilingEntryHolds = true;
  try {
    const refunded = await wallet.refundOrphanedEntries(isRoomLive);
    if (refunded.length > 0) {
      console.log(`[wallet] refunded ${refunded.length} orphaned paid entr${refunded.length === 1 ? "y" : "ies"}.`);
    }
  } catch (error) {
    console.error("[wallet] entry hold reconciliation failed:", error);
  } finally {
    reconcilingEntryHolds = false;
  }
};
void reconcileEntryHolds();
const entryHoldReconcileTimer = setInterval(() => void reconcileEntryHolds(), ENTRY_HOLD_RECONCILE_INTERVAL_MS);
entryHoldReconcileTimer.unref();

// Viena neķerta kļūda (piem. kādas istabas taimerī) nedrīkst nogāzt procesu: visas
// istabas un mači dzīvo tikai atmiņā, tāpēc krahs nogalina VISU spēlētāju partijas.
// Reģistrējam skaļi un turpinām; kļūda paliek žurnālā labošanai.
process.on("uncaughtException", (error) => {
  console.error("[fatal-avoided] uncaught exception:", error);
});
process.on("unhandledRejection", (reason) => {
  console.error("[fatal-avoided] unhandled rejection:", reason);
});

// Graceful shutdown: every game ends with its fees returned, players are told, and the database closes last.
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);
  const httpClosed = new Promise<void>((resolve) => server.close(() => resolve()));
  await stopServer({
    stopTaking: () => {
      clearInterval(authTokenCleanupTimer);
      clearInterval(entryHoldReconcileTimer);
      roomOwnership?.stopRenewing();
    },
    compute,
    updates,
    rooms,
    settled: () => Promise.all([router.settled(), payouts?.settled(), persistence.settled()]),
    wallet,
    releaseLease: roomOwnership ? (roomId) => roomOwnership.release(roomId) : undefined,
    tell: (clientId, event) => gateway.sendToPlayer(clientId, event),
    classic: classicModule,
    cup: cupModule,
    teams,
    league: leagueModule,
    // The payment under way is made and told while the sockets are still open.
    social: { stop: async () => void (await Promise.all([hub?.stop(), calls?.stop(), inviteBonuses?.stop()])) },
    closeSockets: (limitMs) => {
      gateway.closeAll();
      social.closeAll();
      return drainWebSockets(sockets, limitMs);
    },
    closeHttp: () => httpClosed,
    closeStores: async () => {
      await eventBus?.close().catch((error: unknown) => console.error("[fanout] close failed:", error));
      await switches.stop();
      await storage.close();
    },
    log: (line) => console.log(line)
  });
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
