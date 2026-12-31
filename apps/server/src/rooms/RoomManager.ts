import { getStandings } from "@domino-poker/core";
import type {
  MultiplayerCommand,
  MultiplayerPlayerState,
  PlayerSnapshot
} from "@domino-poker/core/multiplayer";
import { botLoadout, type KeptOpening, type RankBadgeId, type SeatGift } from "@domino-poker/shared";
import type { SeatProfile } from "../sessions/SessionManager.js";

import { DisplayIdRegistry } from "../identity/DisplayIdRegistry.js";
import { lightningSeats, lightningSeed, NO_OWNERS } from "../store/lightning.js";
import { eyeSeed, eyeTeams, NO_TEAMS } from "../teams/eyeTeams.js";
import type { MatchSeatRecord, MatchStartedRecord } from "../storage/StoragePort.js";
import {
  noopTurnTimerScheduler,
  type Clock,
  type TurnTimerScheduler
} from "../timers/TurnTimerScheduler.js";
import {
  LobbyManager,
  type Room,
  type RoomSummary,
  type RoomView,
  type RoomVisibility,
  type Seat,
  type SeatEntry
} from "./LobbyManager.js";
import { GameDirector, seatActed, type StepResult } from "./GameDirector.js";
import { LobbyError, roomGone } from "./lobbyErrors.js";
import { nextStepDelay, pacingDelayAfter } from "./pacing.js";
import { seatKeptUntil, type Presence } from "./seatKeptUntil.js";
import {
  RoomEngine,
  type HintOutcome,
  type RoomDispatchResult,
  type SequencedRoomEvent,
  type SnapshotRecovery
} from "./RoomEngine.js";

/** Sēdošs cilvēks: viņa savienojuma `clientId` + core spēlētāja id. */
export interface SeatedHuman {
  readonly clientId: string;
  readonly corePlayerId: string;
}

/**
 * Atmaksājama maksas sēdvietas ieņemšana (Fāze 3): pietiekami, lai orķestrācijas
 * slānis veiktu atomisku, idempotentu refundu un atjauninātu klienta bilanci.
 * Atgriež `RoomManager` pirms-spēles atbrīvošanas ceļi (leave / host-delete / TTL).
 */
export interface SeatRefund {
  /** Savienojuma `clientId` (WALLET_UPDATED push mērķis). */
  readonly clientId: string;
  /** Lietotājs, kas samaksāja (kredīta saņēmējs). */
  readonly payerUserId: string;
  /** Vienreizēja ieņemšanas atslēga (ledger idempotence). */
  readonly entryId: string;
  /** Atmaksājamā summa (= istabas dalības maksa). */
  readonly fee: number;
}

/** A room as the stopping server ended it. */
export interface CancelledRoom {
  readonly roomId: string;
  /** Whoever sat in it, to be told. */
  readonly clientIds: readonly string[];
  /** The fees of its seats. A fee whose player left the match before is held as well, but has no seat here. */
  readonly refunds: readonly SeatRefund[];
}

/** Core spēlētāja id sēdeklim: indekss 0..3 → "1".."4" (sakrīt ar createNewGame). */
export function corePlayerIdForSeat(seatIndex: number): string {
  return String(seatIndex + 1);
}

export interface RoomManagerOptions {
  readonly clock: Clock;
  readonly displayIds?: DisplayIdRegistry;
  readonly ttlMs?: number;
  readonly createRoomId?: () => string;
  readonly createRoomCode?: () => string;
  /** Katrai istabai izveido savu turn timeri (noklusējums: no-op). */
  readonly createTurnScheduler?: () => TurnTimerScheduler;
  /** Spēles sēkla katrai partijai (noklusējums: crypto.randomUUID). */
  readonly createSeed?: () => string;
  /**
   * Pirms-spēles atskaite (ms) starp `START_GAME` un pirmo solījumu turnu, lai
   * lēnāki klienti paspēj ielādēt galdu. Noklusējums 0 = sākt uzreiz (testi).
   * Produkcijā (`index.ts`) iestata 10000.
   */
  readonly preGameDelayMs?: number;
  /**
   * Servera-pacētas izspēles aiztures (ms). `botPaceMs > 0` ieslēdz botu gājienu
   * izspēli PA VIENAM (cilvēka 10s deadline sākas tikai tad, kad boti nospēlējuši).
   * Noklusējums 0 = sinhroni (testi). Produkcijā ~800. `trickPauseMs` — pauze pēc
   * pabeigta trika (≥ klienta triku-aizturei). Abiem vajag injicētu turn-scheduler.
   */
  readonly botPaceMs?: number;
  readonly trickPauseMs?: number;
  /**
   * Grace periods (ms), pēc kura IN_GAME istaba tiek iznīcināta, ja VISI cilvēki
   * ir atvienojušies un neviens neatgriežas (9.3-b). Grace ļauj refresh atgriezties
   * pirms iznīcināšanas. Noklusējums 0 = atspējots (testi); produkcijā ~30000.
   */
  readonly abandonGraceMs?: number;
  /**
   * Turna ilgums (ms), ko padod `CREATE_GAME` (Fāze 12.1, no `TURN_DURATION_MS`).
   * Ja izlaists, core lieto savu noklusējumu (10000). Neietekmē maisīšanu/izdali.
   */
  readonly turnDurationMs?: number;
  /**
   * Persistences novērotāji (Fāze 10.3, blakusefekti). `onMatchStarted` — partija
   * sākta (metadata + seed). `onMatchEvents` — jauni room eventi (no dzinēja
   * vienīgā numerācijas punkta; tver VISUS ceļus). Abi ir fire-and-forget augstāk;
   * RoomManager paliek DB-agnostisks (saņem tikai serializējamus DTO/eventus).
   */
  readonly onMatchStarted?: (record: MatchStartedRecord) => void;
  readonly onMatchEvents?: (events: readonly SequencedRoomEvent[]) => void;
  /** A tile was opened with Crystal Eye: a secret of that team, to be kept for the review and told to nobody while the match is on. */
  readonly onEyeOpened?: (matchId: string, opening: KeptOpening) => void;
  /**
   * Partija pabeigta ar GAME_OVER (Fāze 3). `standings` ir core spēlētāju id rangā
   * (1. vieta → pēdējā), aprēķināts no dzinēja gala stāvokļa. Lieto kontu MP
   * iznākuma reģistrēšanai (`OutcomeRecorder.gameOver`). Fire-and-forget.
   * `away`: core player ids of the seats the game played at the end instead of their
   * person, who had left or was idle. A bot that sat there from the start is not in it.
   */
  readonly onMatchFinished?: (matchId: string, standings: readonly string[], away: readonly string[]) => void;
  /**
   * Spēlētājs forfeitēja (apzināts exit vai auto-forfeit pēc grace) — `lose` šim
   * core spēlētājam (Fāze 3, 5.5/5.6). Fire-and-forget.
   */
  readonly onPlayerForfeited?: (matchId: string, corePlayerId: string) => void;
  /**
   * Istaba pamesta/iznīcināta MID-GAME bez GAME_OVER — `lose` visiem vēl
   * nereģistrētajiem + recorder stāvokļa tīrīšana (Fāze 3, 5.6). Fire-and-forget.
   */
  readonly onRoomAbandoned?: (matchId: string) => void;
  /** The server stops and the room ended without a result: nothing is to be recorded and its fees go back. */
  readonly onRoomCancelled?: (matchId: string) => void;
}

/**
 * Maršrutē komandas uz pareizo `RoomEngine` un uztur dalības (clientId → istaba),
 * savienojot `LobbyManager` (istabu metadati/sēdvietas) ar per-istabas spēles
 * dzinēju (5.3). Katra istaba ir izolēta: viena istaba nevar mainīt citas state.
 *
 * `clientId` ir savienojuma identitāte (viena istaba vienlaikus); Fāzē 5 tas
 * vienlaikus kalpo kā sēdekļa `playerId`. `clientId`→core spēlētāja kartēšana
 * notiek pēc sēdekļa indeksa (`corePlayerIdForSeat`).
 */
export class RoomManager {
  private readonly lobby: LobbyManager;
  private readonly engines = new Map<string, RoomEngine>();
  private readonly directors = new Map<string, GameDirector>();
  private readonly clientRoom = new Map<string, string>();
  /** Piegādā servera-iniciētus (turn timeout) atjauninājumus; pieslēdz net slānis. */
  private gameUpdateSink: ((roomId: string, events: readonly SequencedRoomEvent[]) => void) | undefined;
  /**
   * Paziņo, kad `clientId` zaudē istabas dalību (pamet / forfeit / istabu iznīcina).
   * Net slānis to izmanto, lai atbrīvotu offline spēlētāja durable sesiju (M3).
   */
  private memberDepartedHandler: ((clientId: string) => void) | undefined;
  /**
   * Atrisina `clientId` → autentificētā `userId` (vai `undefined`, ja anonīms).
   * Pieslēdz net slānis no sesijām. Lieto partijas sākumā statistikas attiecināšanai.
   */
  private resolveUserId: ((clientId: string) => string | undefined) | undefined;
  /** Atrisina `clientId` → publiskais profils (username/avatar/tituls) seat skatam (Fāze 4). */
  private resolveSeatProfile: ((clientId: string) => SeatProfile | undefined) | undefined;
  /**
   * Atrisina `clientId` → globālā ranga badge (Leaderboard fāze). ATSEVIŠĶS no
   * profila: rangs ir GLOBĀLS un mainīgs (citu spēles to maina), tāpēc to aprēķina
   * SVAIGI katrā `getRoomView` (nevis kešo HELLO brīdī kā stabilo username/avatar/tituls).
   */
  private resolveRankBadge: ((clientId: string) => RankBadgeId | undefined) | undefined;
  /** The gifts each seat was given in the round being played: kept beside the game, which knows nothing of them. */
  private resolveSeatGift: ((roomId: string, seat: number) => SeatGift | undefined) | undefined;
  private readonly clock: Clock;
  private readonly createTurnScheduler: () => TurnTimerScheduler;
  private readonly createSeed: () => string;
  private readonly preGameDelayMs: number;
  private readonly botPaceMs: number;
  private readonly trickPauseMs: number;
  private readonly abandonGraceMs: number;
  private readonly turnDurationMs: number | undefined;
  private readonly onMatchStarted: ((record: MatchStartedRecord) => void) | undefined;
  private readonly onMatchEvents:
    | ((events: readonly SequencedRoomEvent[]) => void)
    | undefined;
  private readonly onEyeOpened: ((matchId: string, opening: KeptOpening) => void) | undefined;
  private readonly onMatchFinished:
    | ((matchId: string, standings: readonly string[], away: readonly string[]) => void)
    | undefined;
  private readonly onPlayerForfeited:
    | ((matchId: string, corePlayerId: string) => void)
    | undefined;
  private readonly onRoomAbandoned: ((matchId: string) => void) | undefined;
  private readonly onRoomCancelled: ((matchId: string) => void) | undefined;
  /** The server stops: nobody comes into a room any more. */
  private closed = false;
  /** Per-istabas vienreizējais pirms-spēles timeris (atver pirmo turnu pēc grace). */
  private readonly preGameTimers = new Map<string, TurnTimerScheduler>();
  /** Per-istabas pacēšanas timeris (izspēlē botus pa vienam ar aizturi). */
  private readonly pacingTimers = new Map<string, TurnTimerScheduler>();
  /** Per-istabas pamešanas grace timeris (visi cilvēki atvienojušies → iznīcina). */
  private readonly abandonTimers = new Map<string, TurnTimerScheduler>();
  /**
   * Per-sēdvietas atvienojuma grace timeri (roomId → clientId → timeris). Ja
   * spēlētājs paliek offline līdz `seatKeptUntil`, viņa sēdvietu auto-forfeitē (5.6), or frees it while the
   * room waits. Atceļ pie reconnect. Atsevišķi no `abandonTimers` (kas apstrādā PILNAS istabas pamešanu).
   */
  private readonly seatForfeitTimers = new Map<string, Map<string, TurnTimerScheduler>>();
  /** Of each person with a seat, as last looked (`limitSeatsOfTheGone`). */
  private readonly presence = new Map<string, Presence>();

  constructor(options: RoomManagerOptions) {
    this.clock = options.clock;
    this.createTurnScheduler = options.createTurnScheduler ?? (() => noopTurnTimerScheduler);
    this.createSeed = options.createSeed ?? defaultSeed;
    this.preGameDelayMs = Math.max(0, options.preGameDelayMs ?? 0);
    this.botPaceMs = Math.max(0, options.botPaceMs ?? 0);
    this.trickPauseMs = Math.max(0, options.trickPauseMs ?? 0);
    this.abandonGraceMs = Math.max(0, options.abandonGraceMs ?? 0);
    this.turnDurationMs = options.turnDurationMs;
    this.onMatchStarted = options.onMatchStarted;
    this.onMatchEvents = options.onMatchEvents;
    this.onEyeOpened = options.onEyeOpened;
    this.onMatchFinished = options.onMatchFinished;
    this.onPlayerForfeited = options.onPlayerForfeited;
    this.onRoomAbandoned = options.onRoomAbandoned;
    this.onRoomCancelled = options.onRoomCancelled;
    this.lobby = new LobbyManager({
      clock: options.clock,
      accountName: (clientId) => this.resolveSeatProfile?.(clientId)?.username,
      ...(options.displayIds ? { displayIds: options.displayIds } : {}),
      ...(options.ttlMs !== undefined ? { ttlMs: options.ttlMs } : {}),
      ...(options.createRoomId ? { createRoomId: options.createRoomId } : {}),
      ...(options.createRoomCode ? { createRoomCode: options.createRoomCode } : {})
    });
  }

  /** Izveido istabu; izveidotājs kļūst par host. Klients drīkst būt tikai 1 istabā. */
  createRoom(
    clientId: string,
    options: {
      /** From `newRoomId`, when it had to be known before the room is there. */
      readonly id?: string;
      readonly visibility?: RoomVisibility;
      readonly numberOfRounds?: number;
      /** Fāze 3: maksas istaba — hosts jau atomiski debitēts ar šo `hostEntry`. */
      readonly entryFee?: number;
      readonly hostEntry?: SeatEntry;
    } = {}
  ): Room {
    this.assertOpen();
    this.assertNotInRoom(clientId);
    const room = this.lobby.createRoom({
      ...(options.id !== undefined ? { id: options.id } : {}),
      hostPlayerId: clientId,
      ...(options.visibility ? { visibility: options.visibility } : {}),
      ...(options.numberOfRounds !== undefined ? { numberOfRounds: options.numberOfRounds } : {}),
      ...(options.entryFee !== undefined ? { entryFee: options.entryFee } : {}),
      ...(options.hostEntry !== undefined ? { hostEntry: options.hostEntry } : {})
    });
    this.clientRoom.set(clientId, room.id);
    return room;
  }

  /** An id for a room that is still to be made. */
  newRoomId(): string {
    return this.lobby.newRoomId();
  }

  /** Atver istabas skatu bez sēdvietas ieņemšanas. */
  viewRoom(target: { readonly roomId: string } | { readonly code: string }): Room {
    return "code" in target ? this.findByCode(target.code) : this.openRoomById(target.roomId);
  }

  /**
   * Pievienojas istabai pēc id (tikai publiska) vai pēc koda (publiska/privāta).
   * Without a `seatIndex` the lobby finds the seat.
   * Maksas istabā (`room.entryFee > 0`) padod `entry` (orķestrācijas slānis to
   * ģenerē un atomiski debitē PIRMS šī izsaukuma — debet-tad-commit-seat). Ja
   * `assignSeat` met (piem. ROOM_FULL race uz pēdējo sēdvietu), orķestrācija refundē.
   */
  joinRoom(
    clientId: string,
    target: ({ readonly roomId: string } | { readonly code: string }) & { readonly seatIndex?: number | undefined },
    entry?: SeatEntry
  ): Room {
    this.assertOpen();
    this.assertNotInRoom(clientId);

    const room = "code" in target ? this.findByCode(target.code) : this.openRoomById(target.roomId);
    const updated = this.lobby.assignSeat(room.id, clientId, target.seatIndex, entry);
    this.clientRoom.set(clientId, room.id);
    return updated;
  }

  /**
   * Vai dotais reģistrētais lietotājs jau ieņem maksas sēdvietu šajā istabā (Fāze 3).
   * Novērš vienu `userId` vairākās maksas sēdvietās (vairākas sesijas), kas konfliktētu
   * ar `mp_payout/ref=matchId` (viena izmaksa uz lietotāju uz spēli). Orķestrācija to
   * pārbauda pirms maksas pievienošanās.
   */
  isUserSeated(roomId: string, userId: string): boolean {
    return this.lobby
      .getRoom(roomId)
      .seats.some((seat) => seat.entry?.payerUserId === userId);
  }

  /**
   * Maksas sēdvietas refunda info dotajam klientam, ja viņš ieņem apmaksātu sēdvietu
   * (Fāze 3); citādi `undefined`. Lasa BEZ mutācijas — orķestrācijas slānis to nolasa
   * PIRMS `leaveRoom`, lai pēc atbrīvošanas varētu idempotenti refundēt + atjaunot bilanci.
   */
  peekSeatRefund(clientId: string): SeatRefund | undefined {
    const roomId = this.clientRoom.get(clientId);
    if (roomId === undefined) return undefined;
    const room = this.lobby.getRoom(roomId);
    const seat = room.seats.find((candidate) => candidate.playerId === clientId);
    return seat ? seatRefundOf(seat, room.entryFee) : undefined;
  }

  /** Pamet istabu (WAITING). Notīra dalību; ja istaba kļuva DESTROYED, noņem dzinēju. */
  leaveRoom(clientId: string): Room {
    const roomId = this.requireRoomOf(clientId);
    const room = this.lobby.leaveRoom(roomId, clientId);
    this.departMember(clientId);
    if (room.status === "DESTROYED") {
      this.disposeRoom(roomId);
    }
    return room;
  }

  /**
   * Host apzināti dzēš savu istabu, kamēr tā vēl GAIDA (WAITING). Atšķirībā no
   * `leaveRoom` (kas migrē host citam cilvēkam un istabu patur), šī iznīcina VISU
   * istabu un atbrīvo visus pievienotos cilvēkus atpakaļ lobby. Tikai host; tikai
   * WAITING fāzē (IN_GAME izmanto `forfeitInGame`). Apzināti NEIZSAUC
   * `onRoomAbandoned` — partija nav sākta, tāpēc nav reģistrējamu `lose` (mid-game
   * pamešanas ceļš paliek `destroyRoom`/`forfeitInGame`). Atgriež iznīcināto
   * `roomId` un atbrīvoto cilvēku `clientId` (net slānis tiem sūta `ROOM_LEFT`, lai
   * klienti atgriežas lobby — `LOBBY_STATE` vien `view.room` nenotīra).
   */
  deleteWaitingRoomByHost(hostClientId: string): {
    readonly roomId: string;
    readonly departedClientIds: readonly string[];
    /** Fāze 3: maksas sēdvietu refundi visiem apmaksātajiem (orķestrācija tos izmaksā). */
    readonly refunds: readonly SeatRefund[];
  } {
    const roomId = this.requireRoomOf(hostClientId);
    const room = this.lobby.getRoom(roomId);
    if (room.hostPlayerId !== hostClientId) {
      throw new LobbyError("NOT_HOST", `Player ${hostClientId} is not the host of room ${roomId}.`);
    }
    if (room.status !== "WAITING") {
      throw new LobbyError("GAME_ALREADY_STARTED", `Room ${roomId} is not in WAITING.`);
    }
    const departedClientIds = room.seats
      .filter((seat): seat is typeof seat & { playerId: string } =>
        seat.kind === "human" && seat.playerId !== undefined
      )
      .map((seat) => seat.playerId);
    // Refundus savāc PIRMS iznīcināšanas (visiem apmaksātajiem, ieskaitot hostu).
    const refunds = collectSeatRefunds(room);
    for (const clientId of departedClientIds) {
      this.departMember(clientId);
    }
    this.lobby.destroyRoom(roomId);
    this.disposeRoom(roomId);
    return { roomId, departedClientIds, refunds };
  }

  /**
   * Spēlētājs apzināti pamet spēli (IN_GAME) caur "Exit". Viņa core sēdvieta kļūst
   * par botu (`PLAYER_FORFEIT` → auto-spēlē uzreiz), lobby sēdvieta arī (vai istabu
   * iznīcina, ja nepaliek cilvēku), un dalība tiek notīrīta — spēlētājs vairs
   * nevar atgriezties. Atgriež atjaunoto istabu, forfeit eventus un `destroyed`.
   */
  forfeitInGame(clientId: string): {
    readonly room: Room;
    readonly events: readonly SequencedRoomEvent[];
    readonly destroyed: boolean;
  } {
    const roomId = this.requireRoomOf(clientId);
    const room = this.lobby.getRoom(roomId);
    if (room.status !== "IN_GAME") {
      throw new LobbyError("FORBIDDEN", `forfeitInGame is only valid while the room is IN_GAME.`);
    }
    const seat = room.seats.find((candidate) => candidate.playerId === clientId);
    if (!seat) {
      throw new LobbyError("PLAYER_NOT_IN_ROOM", `Player ${clientId} has no seat in room ${roomId}.`);
    }

    // 1. Core: sēdvietas statuss → bot (auto-spēlē). PIRMS lobby/destroy izmaiņas.
    let events: readonly SequencedRoomEvent[] = [];
    const engine = this.engines.get(roomId);
    if (engine) {
      const result = engine.dispatch({
        type: "PLAYER_FORFEIT",
        gameId: roomId,
        requestId: `forfeit:${clientId}`,
        playerId: corePlayerIdForSeat(seat.index)
      });
      if (result.accepted) {
        events = result.events;
      }
    }

    // Fāze 3: forfeitētājs (šī sēdvieta) saņem `lose` (5.5/5.6).
    this.onPlayerForfeited?.(roomId, corePlayerIdForSeat(seat.index));

    // 2. Lobby: sēdvieta → bots, vai iznīcina, ja nepaliek cilvēku.
    const updated = this.lobby.forfeitSeat(roomId, clientId);
    // 3. Notīra dalību (spēlētājs vairs nav istabā → nevar atgriezties).
    this.departMember(clientId);
    // 4. Ja iznīcināta MID-GAME (bez GAME_OVER) → reģistrē atlikušos + tīra recorder; noņem dzinēju.
    const destroyed = updated.status === "DESTROYED";
    if (destroyed) {
      this.onRoomAbandoned?.(roomId);
      this.disposeRoom(roomId);
    }
    return { room: updated, events, destroyed };
  }

  /**
   * Periodiska istabu TTL izslaukšana (pieslēgta net slānī ar `setInterval`):
   * iznīcina istabas, kurām beidzies laiks (WAITING/STARTING/FINISHED; IN_GAME
   * paliek līdz partijas beigām), atbrīvo to dzinējus/timerus un notīra sēdošo
   * cilvēku dalību (citādi host paliktu "iesprūdis" jau iznīcinātā istabā). Atgriež
   * iznīcināto istabu id (≥1 → net slānis pārraida jauno LOBBY_STATE) and who sat in them
   * (net slānis tiem sūta `ROOM_LEFT`, as in `deleteWaitingRoomByHost`).
   */
  destroyExpiredRooms(now: number): {
    readonly roomIds: readonly string[];
    readonly departed: readonly { readonly clientId: string; readonly roomId: string }[];
    /** Fāze 3: maksas sēdvietu refundi no iznīcinātajām (WAITING/STARTING) istabām. */
    readonly refunds: readonly SeatRefund[];
  } {
    const destroyed = this.lobby.destroyExpired(now);
    if (destroyed.length === 0) return { roomIds: destroyed, departed: [], refunds: [] };
    // Refundus savāc PIRMS dzinēju/dalību tīrīšanas (iznīcinātās istabas vēl lasāmas).
    const refunds = destroyed.flatMap((roomId) => collectSeatRefunds(this.lobby.getRoom(roomId)));
    const destroyedSet = new Set(destroyed);
    const departed = [...this.clientRoom].flatMap(([clientId, roomId]) => (destroyedSet.has(roomId) ? [{ clientId, roomId }] : []));
    for (const { clientId } of departed) this.departMember(clientId);
    for (const roomId of destroyed) this.disposeRoom(roomId);
    return { roomIds: destroyed, departed, refunds };
  }

  /** Noņem istabas dzinēju, direktoru un visus timerus (pēc iznīcināšanas). */
  private disposeRoom(roomId: string): void {
    this.engines.get(roomId)?.dispose(); // atceļ gaidošo turn-timeout timeri
    this.engines.delete(roomId);
    this.directors.delete(roomId);
    this.preGameTimers.get(roomId)?.cancel();
    this.preGameTimers.delete(roomId);
    this.clearPacing(roomId);
    this.cancelAbandonGrace(roomId);
    this.cancelAllDisconnectForfeits(roomId);
  }

  /**
   * Ieplāno IN_GAME istabas iznīcināšanu pēc grace perioda (9.3-b), kad VISI
   * cilvēki ir atvienojušies. `run` izsauc pēc grace (maršrutētājs tad pārbauda,
   * vai neviens nav atgriezies, un iznīcina). No-op, ja grace atspējots (0) vai
   * jau ieplānots šai istabai.
   */
  scheduleAbandonGrace(roomId: string, run: () => void): void {
    if (this.abandonGraceMs <= 0) return;
    if (this.abandonTimers.has(roomId)) return; // jau gaida
    const timer = this.createTurnScheduler();
    this.abandonTimers.set(roomId, timer);
    timer.schedule(this.clock() + this.abandonGraceMs, () => {
      this.abandonTimers.delete(roomId);
      run();
    });
  }

  /** Atceļ pamešanas grace (piem. cilvēks atgriezās). */
  cancelAbandonGrace(roomId: string): void {
    this.abandonTimers.get(roomId)?.cancel();
    this.abandonTimers.delete(roomId);
  }

  /**
   * Somebody sat down, went, came back or left, or the match began: looks who is here now (`isOnline`), and asks anew
   * until when the seat of everybody who is not is kept; then `giveUp` (net slāņa puses) izpilda re-pārbaudes +
   * forfeit vai pamešanu + piegādi. A seat whose time ran out while nobody was here to play on is asked about at once
   * as somebody is back. Grace ≤ 0 → atspējots (testi).
   */
  limitSeatsOfTheGone(roomId: string, isOnline: (clientId: string) => boolean, giveUp: (clientId: string, now: number) => void): void {
    if (this.abandonGraceMs <= 0) return;
    const room = this.lobby.getRoom(roomId);
    const people = this.getSeatedHumans(roomId).map(({ clientId }) => {
      const before = this.presence.get(clientId);
      const isHere = isOnline(clientId);
      const now = before?.isHere === isHere ? before : { isHere, since: this.clock() };
      this.presence.set(clientId, now);
      return { clientId, now };
    });
    for (const { clientId, now } of people) {
      if (now.isHere) {
        this.cancelDisconnectForfeit(roomId, clientId);
      } else {
        const until = seatKeptUntil(room, now.since, people.map((one) => one.now), this.abandonGraceMs);
        this.scheduleDisconnectForfeit(roomId, clientId, until, giveUp);
      }
    }
  }

  private scheduleDisconnectForfeit(roomId: string, clientId: string, at: number, giveUp: (clientId: string, now: number) => void): void {
    const perRoom = this.seatForfeitTimers.get(roomId) ?? new Map<string, TurnTimerScheduler>();
    perRoom.get(clientId)?.cancel();
    const timer = this.createTurnScheduler();
    perRoom.set(clientId, timer);
    this.seatForfeitTimers.set(roomId, perRoom);
    timer.schedule(at, () => {
      perRoom.delete(clientId);
      giveUp(clientId, this.clock());
    });
  }

  /** Atceļ atvienojuma auto-forfeit timeri (piem. spēlētājs atgriezās). */
  private cancelDisconnectForfeit(roomId: string, clientId: string): void {
    const perRoom = this.seatForfeitTimers.get(roomId);
    perRoom?.get(clientId)?.cancel();
    perRoom?.delete(clientId);
  }

  /** Atceļ VISUS šīs istabas atvienojuma auto-forfeit timerus (pie istabas iznīcināšanas). */
  private cancelAllDisconnectForfeits(roomId: string): void {
    const perRoom = this.seatForfeitTimers.get(roomId);
    if (!perRoom) return;
    for (const timer of perRoom.values()) timer.cancel();
    this.seatForfeitTimers.delete(roomId);
  }

  /** Iznīcina istabu (lobby + dzinējs + timeri + dalība). Lieto pamestai istabai. */
  destroyRoom(roomId: string): void {
    // Fāze 3 (5.6): pamesta MID-GAME istaba → `lose` visiem vēl nereģistrētajiem
    // reģistrētajiem spēlētājiem PIRMS iznīcināšanas (no-op, ja nav skaitāmas partijas).
    this.onRoomAbandoned?.(roomId);
    for (const human of this.lobby.getRoom(roomId).seats) {
      if (human.playerId) this.departMember(human.playerId);
    }
    this.lobby.destroyRoom(roomId);
    this.disposeRoom(roomId);
  }

  /**
   * The server stops (J22 for multiplayer): every room, waiting or playing, ends now
   * with its timers, so nothing more happens in any of them, and none can be created
   * or joined after it. Unlike `destroyRoom` nobody loses: no result is recorded, and
   * the fees stay held for the caller to return.
   */
  cancelAllRooms(): readonly CancelledRoom[] {
    this.closed = true;
    // A room without a member is destroyed as its last one leaves, so these are all there are.
    return [...new Set(this.clientRoom.values())].map((roomId) => this.cancelRoom(roomId));
  }

  private cancelRoom(roomId: string): CancelledRoom {
    this.disposeRoom(roomId);
    const refunds = collectSeatRefunds(this.lobby.getRoom(roomId));
    const clientIds = this.getSeatedHumans(roomId).map((human) => human.clientId);
    for (const clientId of clientIds) {
      this.departMember(clientId);
    }
    this.lobby.destroyRoom(roomId);
    this.onRoomCancelled?.(roomId);
    return { roomId, clientIds, refunds };
  }

  /** People at matches that are on, disconnected ones included. A match without people does not count. */
  playingHumans(): number {
    return [...this.engines.keys()].reduce((sum, roomId) => sum + this.getSeatedHumans(roomId).length, 0);
  }

  /** Whether the room is one people can still be in; `false` once it is over, or if this process never had it. */
  isOpen(roomId: string): boolean {
    return this.lobby.hasRoom(roomId) && this.lobby.getRoom(roomId).status !== "DESTROYED";
  }

  /** Vai istaba eksistē šajā procesā (jebkurā fāzē). */
  hasRoom(roomId: string): boolean {
    return this.lobby.hasRoom(roomId);
  }

  findRoom(roomId: string): Room {
    return this.lobby.getRoom(roomId);
  }

  /**
   * What the lobby lists. A public room that waits is not in it while nobody with a seat there `isHere`: a stranger
   * would sit down at a table without people. Its link and its code lead to it all the same.
   */
  listRooms(isHere: (clientId: string) => boolean = () => true): readonly RoomSummary[] {
    const isDeserted = ({ id, status, isPrivate }: RoomSummary): boolean =>
      status === "WAITING" && !isPrivate && !this.getSeatedHumans(id).some(({ clientId }) => isHere(clientId));
    return this.lobby.listRooms().filter((room) => !isDeserted(room)).map((room) => {
      const host = this.lobby.getRoom(room.id).hostPlayerId;
      const profile = host === undefined ? undefined : this.resolveSeatProfile?.(host);
      return profile === undefined ? room : { ...room, hostPublicKey: profile.publicKey };
    });
  }

  getRoomView(roomId: string): RoomView {
    const view = this.lobby.getRoomView(roomId);
    const engine = this.engines.get(roomId);
    // Fāze 4: bagātinām cilvēku sēdvietas ar reģistrētā spēlētāja profilu (avatars/
    // tituls); vārdu tai jau devis LobbyManager (`nameOf`).
    // clientId nāk no iekšējā Room (publiskais skats to neatklāj). Anonīmiem nekas.
    // Bota izskats izriet no istabas un vietas, tāpēc to nekur neglabā.
    const internal = this.lobby.getRoom(roomId);
    return {
      ...view,
      seats: view.seats.map((bare) => {
        const gift = this.resolveSeatGift?.(roomId, bare.index);
        const seat = gift === undefined ? bare : { ...bare, gift };
        if (seat.kind === "bot") return { ...seat, loadout: botLoadout(roomId, seat.index, "middle") };
        if (seat.kind !== "human") return seat;
        const hintsUsed = engine?.hintsUsedThisRound(corePlayerIdForSeat(seat.index)) ?? 0;
        const played = hintsUsed > 0 ? { ...seat, hintsUsed } : seat;
        const clientId = internal.seats[seat.index]?.playerId;
        const profile = clientId !== undefined ? this.resolveSeatProfile?.(clientId) : undefined;
        if (profile === undefined) return played;
        // Rangu badge aprēķina svaigi (mainīgs); iekļauj TIKAI ja definēts, lai
        // nepievienotu `rankBadge: undefined` (drošs pret strict-equality testiem).
        const rankBadge = clientId !== undefined ? this.resolveRankBadge?.(clientId) : undefined;
        return {
          ...played,
          avatar: profile.avatar,
          publicKey: profile.publicKey,
          title: profile.title,
          ...(rankBadge !== undefined ? { rankBadge } : {}),
          ...(profile.loadout !== undefined ? { loadout: profile.loadout } : {})
        };
      })
    };
  }

  roomOf(clientId: string): string | undefined {
    return this.clientRoom.get(clientId);
  }

  /** Host aizpilda tukšās sēdvietas ar botiem (deleģē LobbyManager host pārbaudi). */
  fillSeatsWithBots(clientId: string): Room {
    const roomId = this.requireRoomOf(clientId);
    return this.lobby.fillSeatsWithBots(roomId, clientId);
  }

  /**
   * Host sāk spēli: izveido šīs istabas RoomEngine + GameDirector un pāriet uz
   * IN_GAME. Spēles cilpu (līdz 1. cilvēka turnam) palaiž atsevišķi ar
   * `advanceGame`, ko maršrutētājs izsauc gan pēc starta, gan pēc katra SUBMIT.
   *
   * `lightningOwners`: which of `accountsToStart` own Lightning. It is held against who sits
   * where now, and kept with the match. `eyeOwners`: the same of Crystal Eye, with the team each has it with.
   * `startsNow`: there is no wait before the first turn.
   */
  startGame(
    clientId: string,
    lightningOwners: ReadonlySet<string> = NO_OWNERS,
    eyeOwners: ReadonlyMap<string, string> = NO_TEAMS
  ): { readonly room: Room; readonly startsAt: number; readonly startsNow: boolean } {
    const roomId = this.requireRoomOf(clientId);
    const startingRoom = this.lobby.startGame(roomId, clientId); // host + min-to-start → STARTING
    // Who is away has gone from this match only now: it gives them its whole time to come back.
    for (const human of this.getSeatedHumans(roomId)) this.presence.delete(human.clientId);

    // Lobby cilvēku/botu sastāvs → dzinēja spēlētāji. Sēdvietas indekss i atbilst
    // core spēlētājam String(i+1) (sk. corePlayerIdForSeat / createNewGame).
    const humanSeatIndices = startingRoom.seats
      .filter((seat) => seat.kind === "human")
      .map((seat) => seat.index);

    const engine = new RoomEngine({
      clock: this.clock,
      scheduler: this.createTurnScheduler(),
      onTurnTimeout: (events) => this.handleTurnTimeout(roomId, events),
      // Persistence (10.3): visi room eventi no dzinēja vienīgā numerācijas punkta.
      onEventsAppended: (events) => {
        this.onMatchEvents?.(events);
        // Fāze 3: pie GAME_OVER aprēķinām pilnu rangu no dzinēja gala stāvokļa
        // (core `getStandings`) un paziņojam kontu iznākuma reģistrētājam.
        if (this.onMatchFinished && events.some((entry) => entry.event.type === "GAME_OVER")) {
          const { coreState, players } = engine.getGameState();
          this.onMatchFinished(roomId, getStandings(coreState), awayPlayers(players));
        }
      },
      onEyeOpened: (opening) => this.onEyeOpened?.(roomId, opening)
    });
    // Satveram seed mainīgajā, lai to gan padotu dzinējam (determinisms), gan
    // saglabātu match metadata (atkārtotai izspēlei). Maisīšanas loģika nemainās.
    const seed = this.createSeed();
    const accounts = startingRoom.seats.map((seat) => this.accountAt(seat));
    const owners = lightningSeats(accounts, lightningOwners);
    const teams = eyeTeams(accounts, eyeOwners);
    const created = engine.dispatch({
      type: "CREATE_GAME",
      gameId: roomId,
      requestId: `create:${roomId}`,
      seed,
      humanSeatIndices,
      numberOfRounds: startingRoom.numberOfRounds,
      ...(owners.length > 0 ? { lightning: { seed: lightningSeed(seed), seats: owners } } : {}),
      eye: { seed: eyeSeed(seed), teams },
      ...(this.turnDurationMs !== undefined ? { turnDurationMs: this.turnDurationMs } : {})
    });
    if (!created.accepted) {
      throw new LobbyError("FORBIDDEN", `Failed to create game for room ${roomId}.`);
    }
    this.engines.set(roomId, engine);
    this.directors.set(roomId, new GameDirector({ engine, gameId: roomId }));
    const room = this.lobby.markInGame(roomId);
    this.emitMatchStarted(roomId, seed, startingRoom, { lightningSeats: owners, eyeTeams: teams });

    // Pirms-spēles grace: pirmo turnu atver tikai pēc `startsAt`. Ja delay=0,
    // sākam uzreiz (maršrutētājs to izdara inline; nekas netiek ieplānots).
    const startsAt = this.clock() + this.preGameDelayMs;
    if (this.preGameDelayMs > 0) {
      const timer = this.createTurnScheduler();
      this.preGameTimers.set(roomId, timer);
      timer.schedule(startsAt, () => this.firePreGameStart(roomId));
    }
    return { room, startsAt, startsNow: this.preGameDelayMs <= 0 };
  }

  /** The accounts at the table of `clientId`, if they may start its game now; nobody otherwise. */
  accountsToStart(clientId: string): readonly string[] {
    const roomId = this.clientRoom.get(clientId);
    if (roomId === undefined || !this.lobby.canStartGame(roomId)) return [];
    const { hostPlayerId, seats } = this.lobby.getRoom(roomId);
    return hostPlayerId === clientId
      ? seats.map((seat) => this.accountAt(seat)).filter((userId) => userId !== undefined)
      : [];
  }

  /** The account of the person in the seat; `undefined` for a bot, a guest and an empty seat. */
  private accountAt(seat: Seat): string | undefined {
    return seat.kind === "human" && seat.playerId !== undefined ? this.resolveUserId?.(seat.playerId) : undefined;
  }

  /**
   * Pirms-spēles timera izpilde: atver pirmo turnu (dzen cilpu līdz 1. cilvēkam)
   * un piegādā eventus. Idempotents pret istabu, kas starplaikā iznīcināta.
   */
  private firePreGameStart(roomId: string): void {
    this.preGameTimers.delete(roomId);
    // Sargs pret istabu, kas starplaikā iznīcināta: `advanceGame` prasa DIREKTORU
    // (ne tikai engine), tāpēc pārbaudām `directors` (saskan ar `handleTurnTimeout`).
    // Citādi novēlots timeris mestu neapstrādātu `ROOM_NOT_FOUND` setTimeout callback iekšā.
    if (!this.directors.has(roomId)) return;
    const events = this.advanceGame(roomId);
    // Pacētā režīmā `advanceGame` atgriež [] un piegādā soļus caur sink pati;
    // sinhronā režīmā piegādājam savāktos eventus.
    if (events.length > 0) {
      this.gameUpdateSink?.(roomId, events);
    }
  }

  /**
   * Pieslēdz piegādes sink servera-iniciētiem atjauninājumiem (turn timeout).
   * Net slānis to iestata ar `publishGameUpdate(gateway, ...)`.
   */
  setGameUpdateSink(sink: (roomId: string, events: readonly SequencedRoomEvent[]) => void): void {
    this.gameUpdateSink = sink;
  }

  /**
   * Pieslēdz dalības-zaudēšanas novērotāju (M3). Izsaukts katru reizi, kad
   * `clientId` tiek izņemts no dalības (pamet / forfeit / istabu iznīcina), lai
   * net slānis varētu atbrīvot offline spēlētāja durable sesiju.
   */
  setMemberDepartedHandler(handler: (clientId: string) => void): void {
    this.memberDepartedHandler = handler;
  }

  /** Pieslēdz `clientId` → `userId` atrisinātāju (no sesijām) statistikas attiecināšanai. */
  setUserIdResolver(resolver: (clientId: string) => string | undefined): void {
    this.resolveUserId = resolver;
  }

  /** Pieslēdz `clientId` → publiskā profila atrisinātāju (avatars/tituls/username) seat skatam. */
  setSeatProfileResolver(resolver: (clientId: string) => SeatProfile | undefined): void {
    this.resolveSeatProfile = resolver;
  }

  /** Pieslēdz `clientId` → globālā ranga badge atrisinātāju (Leaderboard) seat skatam. */
  setRankBadgeResolver(resolver: (clientId: string) => RankBadgeId | undefined): void {
    this.resolveRankBadge = resolver;
  }

  /** Who knows the gifts beside each seat of a room, for its view. */
  setSeatGiftResolver(resolver: (roomId: string, seat: number) => SeatGift | undefined): void {
    this.resolveSeatGift = resolver;
  }

  /** Izņem dalību un (ja tā tiešām pastāvēja) paziņo dalības-zaudēšanas novērotājam. */
  private departMember(clientId: string): void {
    this.presence.delete(clientId);
    if (this.clientRoom.delete(clientId)) {
      this.memberDepartedHandler?.(clientId);
    }
  }

  /**
   * Sastāda un izsūta partijas sākuma ierakstu persistencei (10.3). Sēdvietu
   * sastāvs (cilvēks/bots + displayId) tiek momentuzņemts partijas sākumā. Tukšas
   * sēdvietas neiekļaujam (startGame jau prasa pilnu galdu). Blakusefekts.
   */
  private emitMatchStarted(roomId: string, seed: string, room: Room, playedWith: { readonly [Field in "lightningSeats" | "eyeTeams"]: NonNullable<MatchStartedRecord[Field]> }): void {
    if (!this.onMatchStarted) return;
    const players: MatchSeatRecord[] = room.seats
      .filter((seat) => seat.kind !== "empty")
      .map((seat) => {
        const isHuman = seat.kind !== "bot";
        // Momentuzņemam autentificēto userId (ja ielogojies) cilvēka sēdvietai —
        // tieši partijas sākumā, lai vēlāka login/logout nemainītu vēsturi (Fāze 3).
        const userId = this.accountAt(seat);
        const displayId = this.lobby.numberOf(seat);
        return {
          seatIndex: seat.index,
          corePlayerId: corePlayerIdForSeat(seat.index),
          kind: seat.kind === "bot" ? "bot" : "human",
          // Cilvēka `seat.playerId` ir stabilais clientId (reconnect identitāte) — to
          // lieto statistikas atslēgai (F5). Botiem to neiekļaujam.
          ...(isHuman && seat.playerId !== undefined ? { clientId: seat.playerId } : {}),
          ...(displayId !== undefined ? { displayId } : {}),
          ...(userId !== undefined ? { userId } : {})
        };
      });
    this.onMatchStarted({
      matchId: roomId,
      seed,
      numberOfRounds: room.numberOfRounds,
      players,
      startedAt: this.clock(),
      lightningSeats: playedWith.lightningSeats,
      ...(playedWith.eyeTeams.some((team) => team !== null) ? { eyeTeams: playedWith.eyeTeams } : {}),
      // Fāze 3: pods partijas sākumā (poda izmaksai pie GAME_OVER); 0 bezmaksas istabās.
      ...(room.pot > 0 ? { pot: room.pot } : {})
    });
  }

  /**
   * Turn timeout āķis (no `RoomEngine.onTurnTimeout`): auto-play jau noticis core
   * pusē; te turpinām cilpu un piegādājam timeout + advance eventus klientiem.
   */
  private handleTurnTimeout(roomId: string, timeoutEvents: readonly SequencedRoomEvent[]): void {
    // Aizsardzība: ja istaba starplaikā iznīcināta (piem. pēdējais cilvēks pameta),
    // novēlots turn-timeout nedrīkst avarēt serveri.
    if (!this.directors.has(roomId)) return;
    const advanceEvents = this.advanceGame(roomId, timeoutEvents);
    if (timeoutEvents.length > 0 || advanceEvents.length > 0) {
      this.gameUpdateSink?.(roomId, [...timeoutEvents, ...advanceEvents]);
    }
  }

  /**
   * Dzen istabas spēles cilpu uz priekšu. Ja `botPaceMs === 0` (testi/noklusējums)
   * — sinhroni līdz nākamajam cilvēka turnam un atgriež visus eventus. Ja
   * `botPaceMs > 0` (produkcija) — izspēlē botus PA VIENAM ar aizturi caur sink,
   * tā ka cilvēka turns (un 10s deadline) sākas tikai tad, kad boti nospēlējuši;
   * šajā gadījumā atgriež `[]` (botu eventi atnāk vēlāk caur sink).
   *
   * While the countdown runs nothing moves, whoever asks: the players were promised `startsAt`, and the countdown's own
   * timer goes on from there.
   *
   * `after`: what a person's seat has just done, if the game goes on from that. The table rests after it as after a bot's.
   */
  advanceGame(roomId: string, after: readonly SequencedRoomEvent[] = []): readonly SequencedRoomEvent[] {
    const director = this.directors.get(roomId);
    if (!director) {
      throw new LobbyError("ROOM_NOT_FOUND", `Room ${roomId} has no active game.`);
    }
    if (this.preGameTimers.has(roomId)) return [];
    if (this.botPaceMs <= 0) {
      return director.advance().events;
    }
    this.beginPacedAdvance(roomId, after);
    return [];
  }

  /**
   * Servera-pacēta izspēle: izpilda dzinēja soļus pa vienam ar aizturi (bots
   * domā → liek; pēc pabeigta trika — garāka pauze) un piegādā katru soli caur
   * sink, līdz sasniegts cilvēka turns vai gameEnd. Pirmo soli ieplāno ar aizturi,
   * lai cilvēka gājiens paspēj parādīties pirms pirmā bota.
   */
  private beginPacedAdvance(roomId: string, after: readonly SequencedRoomEvent[]): void {
    this.pacingTimers.get(roomId)?.cancel();
    const timer = this.pacingTimers.get(roomId) ?? this.createTurnScheduler();
    this.pacingTimers.set(roomId, timer);

    const runStep = (): void => {
      const director = this.directors.get(roomId);
      if (!director) {
        this.clearPacing(roomId);
        return;
      }
      const result = director.step();
      if (result.events.length > 0) {
        this.gameUpdateSink?.(roomId, result.events);
      }
      // Piegāde (sink) pēc GAME_OVER var iznīcināt istabu — tad cilpa apstājas un
      // timeri netiek atkārtoti ieplānoti (citādi rastos orfana timeris).
      if (!this.directors.has(roomId)) {
        this.clearPacing(roomId);
        return;
      }
      if (result.status === "awaiting-human" || result.status === "game-over") {
        this.clearPacing(roomId);
        return;
      }
      runStepAfter(this.pacingDelayFor(result));
    };
    const runStepAfter = (delayMs: number): void => {
      const engine = this.requireEngine(roomId);
      const now = this.clock();
      timer.schedule(now + nextStepDelay(delayMs, { turn: engine.getGameState().currentTurn, struckAt: engine.struckAt }, now), runStep);
    };

    runStepAfter(this.pacingDelayFor(seatActed(after)));
  }

  /** Aizture pirms NĀKAMĀ soļa pēc dotā soļa veida. */
  private pacingDelayFor(result: StepResult): number {
    return pacingDelayAfter(result, { botPaceMs: this.botPaceMs, trickPauseMs: this.trickPauseMs });
  }

  private clearPacing(roomId: string): void {
    this.pacingTimers.get(roomId)?.cancel();
    this.pacingTimers.delete(roomId);
  }

  /** Pašreizējais istabas dzinēja room-eventu seq (STATE_SNAPSHOT korelācijai). */
  getSeq(roomId: string): number {
    return this.requireEngine(roomId).getSeq();
  }

  /**
   * Seq-atjaunošana `REQUEST_SNAPSHOT(lastSeq)` vajadzībām. `lastSeq === undefined`
   * → vienmēr pilns snapshot; citādi deleģē dzinēja ring-buferim.
   */
  getEventsSince(roomId: string, lastSeq?: number): SnapshotRecovery {
    const engine = this.requireEngine(roomId);
    return lastSeq === undefined ? { mode: "snapshot" } : engine.getEventsSince(lastSeq);
  }

  /** Core spēlētāja id dotajam savienojuma `clientId` šajā istabā (met, ja nav sēdvietas). */
  corePlayerIdForClient(roomId: string, clientId: string): string {
    const seat = this.lobby.getRoom(roomId).seats.find((candidate) => candidate.playerId === clientId);
    if (!seat) {
      throw new LobbyError("PLAYER_NOT_IN_ROOM", `Player ${clientId} has no seat in room ${roomId}.`);
    }
    return corePlayerIdForSeat(seat.index);
  }

  /** Šīs istabas sēdošie cilvēki (clientId + core spēlētāja id) — boti izlaisti. */
  getSeatedHumans(roomId: string): readonly SeatedHuman[] {
    const room = this.lobby.getRoom(roomId);
    const humans: SeatedHuman[] = [];
    for (const seat of room.seats) {
      if (seat.kind === "human" && seat.playerId !== undefined) {
        humans.push({ clientId: seat.playerId, corePlayerId: corePlayerIdForSeat(seat.index) });
      }
    }
    return humans;
  }

  /**
   * Maršrutē komandu uz konkrētās istabas dzinēju. Komanda nevar ietekmēt citu
   * istabu: `command.gameId` jāsakrīt ar `roomId`.
   */
  routeMessageToRoomEngine(roomId: string, command: MultiplayerCommand): RoomDispatchResult {
    const engine = this.engines.get(roomId);
    if (!engine) {
      throw new LobbyError("ROOM_NOT_FOUND", `Room ${roomId} has no active game.`);
    }
    if (command.gameId !== roomId) {
      throw new LobbyError(
        "FORBIDDEN",
        `Command for game ${command.gameId} cannot be routed to room ${roomId}.`
      );
    }
    return engine.dispatch(command);
  }

  /**
   * "supportHuman" padoma kvotas vārti (B daļa, D7). Deleģē istabas dzinējam (servera-
   * autoritatīvā efemērā kvota). Īpašumtiesības pārbauda AUGSTĀK (router/aplikācijas
   * slānis) PIRMS šī — `RoomEngine` neatkarīgs no Wallet/storage. Ja istabai vēl nav
   * aktīvas spēles (WAITING), atgriež `no_active_game` (nevis met) — tā padoma noraidījums
   * ir godīgs `HINT_DENIED` iznākums, ne protokola kļūda. Met `PLAYER_NOT_IN_ROOM`, ja
   * klientam nav sēdvietas (transports; router to pārvērš par ERROR).
   */
  requestHint(roomId: string, clientId: string, turnId: string, requestId: string, perRound: number): HintOutcome {
    const engine = this.engines.get(roomId);
    if (!engine) {
      return { granted: false, reason: "no_active_game", hintsRemaining: 0 };
    }
    const corePlayerId = this.corePlayerIdForClient(roomId, clientId);
    return engine.requestHint(corePlayerId, turnId, requestId, perRound);
  }

  /** How many hints the player has used in the round being played. */
  hintsUsedBy(roomId: string, clientId: string): number {
    return this.engines.get(roomId)?.hintsUsedThisRound(this.corePlayerIdForClient(roomId, clientId)) ?? 0;
  }

  /** Drops the hint counts of a round that is over; true if there were any, which the table was shown. */
  dropPastHints(roomId: string): boolean {
    return this.engines.get(roomId)?.dropPastHints() ?? false;
  }

  /** Reconnect: personalizēts snapshot tikai istabas dalībniekam. */
  getSnapshotForClient(roomId: string, clientId: string): PlayerSnapshot {
    const engine = this.engines.get(roomId);
    if (!engine) {
      throw new LobbyError("ROOM_NOT_FOUND", `Room ${roomId} has no active game.`);
    }
    if (this.clientRoom.get(clientId) !== roomId) {
      throw new LobbyError("FORBIDDEN", `Player ${clientId} is not a member of room ${roomId}.`);
    }
    const seat = this.lobby
      .getRoom(roomId)
      .seats.find((candidate) => candidate.playerId === clientId);
    if (!seat) {
      throw new LobbyError("PLAYER_NOT_IN_ROOM", `Player ${clientId} has no seat in room ${roomId}.`);
    }
    return engine.getSnapshotForPlayer(corePlayerIdForSeat(seat.index));
  }

  /**
   * Pēc partijas beigām (GAME_OVER): IN_GAME → FINISHED → DESTROYED. Atbrīvo
   * dzinēju (atceļ gaidošo turn-timeout timeri caur `disposeRoom`), visus
   * per-istabas timerus un sēdošo dalības, lai pabeigta partija neatstāj atmiņas
   * noplūdi un spēlētāji atkal drīkst izveidot/pievienoties istabai. Idempotents:
   * atkārtots izsaukums (jau DESTROYED) neko nedara.
   */
  destroyFinishedRoom(roomId: string): void {
    const room = this.lobby.getRoom(roomId);
    if (room.status === "DESTROYED") return;
    if (room.status === "IN_GAME") {
      this.lobby.markFinished(roomId);
    }
    for (const [clientId, rid] of this.clientRoom) {
      if (rid === roomId) {
        this.departMember(clientId);
      }
    }
    this.lobby.destroyRoom(roomId);
    this.disposeRoom(roomId);
  }

  assertNotInRoom(clientId: string): void {
    if (this.clientRoom.has(clientId)) {
      throw new LobbyError(
        "ALREADY_IN_ROOM",
        `Player ${clientId} is already in room ${this.clientRoom.get(clientId)}.`
      );
    }
  }

  // ---- iekšējie palīgi ----

  private assertOpen(): void {
    if (this.closed) {
      throw new LobbyError("FORBIDDEN", "The server is restarting.");
    }
  }

  private requireRoomOf(clientId: string): string {
    const roomId = this.clientRoom.get(clientId);
    if (roomId === undefined) {
      throw new LobbyError("PLAYER_NOT_IN_ROOM", `Player ${clientId} is not in any room.`);
    }
    return roomId;
  }

  private requireEngine(roomId: string): RoomEngine {
    const engine = this.engines.get(roomId);
    if (!engine) {
      throw new LobbyError("ROOM_NOT_FOUND", `Room ${roomId} has no active game.`);
    }
    return engine;
  }

  private openRoomById(roomId: string): Room {
    const room = this.lobby.getRoom(roomId);
    if (room.visibility === "private") {
      throw new LobbyError("FORBIDDEN", `Private room ${roomId} can only be joined with its code.`);
    }
    // One that is over is kept for a while, and is nobody's to see: by its code it is not found either.
    if (room.status === "FINISHED" || room.status === "DESTROYED") throw roomGone();
    return room;
  }

  private findByCode(code: string): Room {
    const room = this.lobby.findRoomByCode(code);
    if (!room) {
      throw new LobbyError("ROOM_NOT_FOUND", `No joinable room with code ${code}.`);
    }
    return room;
  }
}

/** Core player ids of the seats the game played for at the end: who left, and who is idle. */
function awayPlayers(players: readonly MultiplayerPlayerState[]): readonly string[] {
  return players.filter(({ autoPlayEnabled }) => autoPlayEnabled).map(({ playerId }) => playerId);
}

function defaultSeed(): string {
  return globalThis.crypto.randomUUID();
}

/** Maksas sēdvietas refunda info, ja sēdvieta ir apmaksāta (cilvēks ar `entry`); citādi `undefined`. */
function seatRefundOf(seat: Seat, fee: number): SeatRefund | undefined {
  if (seat.entry === undefined || seat.playerId === undefined) return undefined;
  return {
    clientId: seat.playerId,
    payerUserId: seat.entry.payerUserId,
    entryId: seat.entry.entryId,
    fee
  };
}

/** Visu istabas apmaksāto sēdvietu refundi (pirms-spēles iznīcināšanas ceļiem). */
function collectSeatRefunds(room: Room): readonly SeatRefund[] {
  const refunds: SeatRefund[] = [];
  for (const seat of room.seats) {
    const refund = seatRefundOf(seat, room.entryFee);
    if (refund) refunds.push(refund);
  }
  return refunds;
}
