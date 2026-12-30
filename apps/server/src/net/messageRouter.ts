import { randomUUID } from "node:crypto";

import type {
  ChatMessage,
  ClientMessage,
  EyeErrorCode,
  HintDenyReason,
  ProtocolErrorCode,
  PublicKey,
  ReactionErrorCode,
  ServerEvent
} from "@domino-poker/shared";
import { hintsPerRound } from "@domino-poker/shared";

import type { LobbyChat } from "../chat/LobbyChat.js";
import { noGiftTill, type GiftTill } from "../reactions/GiftTill.js";
import { TableGifts, type GiftSender, type GiftVerdict } from "../reactions/TableGifts.js";
import { TableReactions, type ReactionVerdict } from "../reactions/TableReactions.js";
import type { RoomSummary, SeatEntry } from "../rooms/LobbyManager.js";
import { LobbyError, roomGone, type LobbyErrorCode } from "../rooms/lobbyErrors.js";
import {
  noopRoomOwnershipGuard,
  type MaybePromise,
  type RoomOwnershipGuard
} from "../rooms/RoomOwnershipGuard.js";
import type { RoomDispatchResult, SequencedRoomEvent } from "../rooms/RoomEngine.js";
import type { RoomManager, SeatRefund } from "../rooms/RoomManager.js";
import { NO_OWNERS, type LightningOwners } from "../store/lightning.js";
import { NO_TEAMS, type EyeOwners } from "../teams/eyeTeams.js";
import { PendingWork } from "../update/PendingWork.js";
import type { WalletService } from "../wallet/WalletService.js";
import { publishGameUpdate, publishRoomView } from "./gameUpdateDelivery.js";
import { errorEvent } from "./gatewayEvents.js";
import type { GatewayConnection } from "./GatewayConnection.js";
import type { GatewayHub } from "./GatewayHub.js";
import { createTokenBucket, takeToken, type TokenBucket } from "./tokenBucket.js";
import type { SessionIdentity as ConnectionIdentity } from "../sessions/SessionManager.js";

/**
 * ⚠️ PLĀNOTĀ SADALĪŠANA (arhitektūras audita Fāze 3, 14. punkts — apzināti ATLIKTA):
 * šis fails (~950 r.) ir paredzēts sadalīšanai, BET tikai kopā ar nākamo lielāko
 * funkciju šajā failā, NE preventīvi (abu auditu konsolidētais slēdziens).
 * Kad te nākamreiz pievieno būtisku funkcionalitāti, VISPIRMS veic ekstrakciju:
 *   1) `RoomLifecycleService` — sākot ar game-over teardown un reconnect/finalization
 *      ceļiem (abandon/destroy/finalize loģika ārā no maršrutēšanas);
 *   2) per-room `RoomRuntime` — aptver engine/director/timers vienam room.
 * Verifikācija: esošie routing/lifecycle testi (`test/net/*`) + MP e2e smoke.
 */

/** Visi klienta ziņojumi pēc handshake (HELLO apstrādā pats gateway). */
export type PostHandshakeMessage = Exclude<ClientMessage, { type: "HELLO" }>;

/**
 * Istabu-izveides rate-limit (M5): token-bucket uz savienojumu, kā čatam. Ļauj
 * cilvēcisku uzliesmojumu (līdz `ROOM_CREATE_BURST` istabām pēc kārtas), tad
 * ierobežo līdz ~1 istabai ik `ROOM_CREATE_REFILL_MS` — pasargā no `create →
 * leave → create` spama, neapgrūtinot normālu lietošanu.
 */
/**
 * `REQUEST_HINT` drosele uz spēlētāju: katrs pieprasījums maksā DB vaicājumus, tāpēc
 * pēc `HINT_REQUEST_BURST` pēc kārtas atļauj vienu ik `HINT_REQUEST_REFILL_MS`.
 * Cilvēks padomu prasa dažas reizes gājienā; tas viņu neskar.
 */
const HINT_REQUEST_BURST = 5;
const HINT_REQUEST_REFILL_MS = 2000;
/**
 * Istabas meklēšana pēc koda (`VIEW_ROOM`/`JOIN_ROOM` ar `code`) uz spēlētāju: pēc
 * `CODE_LOOKUP_BURST` pēc kārtas viena ik `CODE_LOOKUP_REFILL_MS`. Cilvēks kodu ievada
 * dažas reizes; skripts, kas kodus min, tiek apturēts.
 */
const CODE_LOOKUP_BURST = 10;
const CODE_LOOKUP_REFILL_MS = 6000;
const ROOM_CREATE_BURST = 5;
const ROOM_CREATE_REFILL_MS = 5000;

const NO_GAME_ON: ReactionVerdict = { ok: false, error: "not_playing" };
const REACTION_REFUSALS: Readonly<Record<ReactionErrorCode, string>> = {
  reaction_not_owned: "You do not own this sticker.",
  reaction_rate_limited: "You are reacting too quickly."
};
const GIFT_REFUSALS: Readonly<Record<Extract<GiftVerdict, { ok: false }>["error"], readonly [ProtocolErrorCode, string]>> = {
  not_playing: ["FORBIDDEN", "Only a player can give a gift, while the game is on."],
  account_needed: ["FORBIDDEN", "Sign in to give a gift."],
  own_seat: ["FORBIDDEN", "A gift is for another player."],
  gift_rate_limited: ["gift_rate_limited", "You are giving too quickly."],
  insufficient_coins: ["insufficient_coins", "Not enough gold for this gift."],
  gift_mismatch: ["gift_mismatch", "This gift was already sent as another one."]
};
/** By the codes of the engine. */
const EYE_REFUSALS: Readonly<Record<string, readonly [EyeErrorCode, string]>> = {
  no_eye: ["eye_not_owned", "This seat has no Crystal Eye."],
  used: ["eye_used", "Crystal Eye was already used in this round."],
  no_such_back: ["eye_no_such_back", "This tile cannot be opened."]
};

export type { GatewayHub };

/** Maršrutēšanas konteksts: kas sūta, kur atbildēt, un kā sasniegt pārējos. */
export interface RouteContext {
  readonly identity: ConnectionIdentity;
  readonly conn: GatewayConnection;
  readonly hub: GatewayHub;
  /** Servera laiks šī ziņojuma apstrādes brīdī (serveris ir laika autoritāte). */
  readonly serverNow: number;
}

export interface MessageRouter {
  route(ctx: RouteContext, message: PostHandshakeMessage): MaybePromise<void>;
  /** Pēc handshake: jauns lobby dalībnieks (čata vēsture + onlineCount push). */
  onConnected(ctx: RouteContext): MaybePromise<void>;
  /**
   * Pēc savienojuma aizvēršanas: atjauno onlineCount pārējiem. Ja `disconnected`
   * padots (spēlētājs PILNĪBĀ atvienojies — nav cita aktīva socketa), un viņš sēž
   * spēlē, atzīmē `connectionState = disconnected` (spēle turpinās, sēdvieta paliek).
   */
  onDisconnected(
    hub: GatewayHub,
    serverNow: number,
    disconnected?: ConnectionIdentity
  ): MaybePromise<void>;
  /**
   * Periodiska istabu TTL izslaukšana (net slānis to sauc ar `setInterval`):
   * iznīcina istabas, kurām beidzies laiks, un, ja kāda iznīcināta, pārraida
   * jauno LOBBY_STATE (lai klienti noņem istabu no saraksta).
   */
  sweepExpiredRooms(hub: GatewayHub, now: number): MaybePromise<void>;
  /** The public profiles of these players changed: whoever sits with them gets the room again. */
  onProfilesChanged(hub: GatewayHub, playerIds: readonly string[]): void;
  /**
   * The account of these players is banned or deleted. In a room that waits their seat is free at once; the fee goes
   * back as for who leaves, but with a deleted account its coins are gone. A match knows nothing of it.
   */
  onAccountEnded(hub: GatewayHub, playerIds: readonly string[], isDeleted: boolean): void;
}

/**
 * Maks debet/refund vajadzībām (Fāze 3) + īpašumtiesību lasīšanai (B daļa: MP padoma
 * vārti pārbauda padomnieka līmeni un reakcijas — uzlīmju paku caur `listOwnedItems`). Opcionāls — bez tā
 * maksas istabas un padomi tiek noraidīti deterministiski.
 */
export type RouterWallet = Pick<
  WalletService,
  "debitEntryFee" | "refundEntryFee" | "listOwnedItems"
> &
  // Neobligāts: maks bez turējumu glabātuves (vai testa dubultnieks) darbojas kā agrāk.
  Partial<Pick<WalletService, "holdEntryFee">>;

export interface CoreMessageRouterOptions {
  readonly rooms: RoomManager;
  readonly chat: LobbyChat;
  readonly roomOwnership?: RoomOwnershipGuard;
  /**
   * Zelta monētu maks (Fāze 3) maksas istabu dalības maksas debetam/refundam. Ja nav
   * injicēts, `entryFee > 0` istabas tiek noraidītas deterministiski (nekad neizveido
   * neapmaksātu maksas istabu). Bezmaksas istabas strādā bez tā.
   */
  readonly wallet?: RouterWallet;
  /** Where gifts are paid for, one for every game of the server. Left out, nobody has coins for one. */
  readonly gifts?: GiftTill;
  /** Vienreizēja sēdvietas ieņemšanas id ģenerators (injicējams testiem). */
  readonly createEntryId?: () => string;
  /**
   * LOBBY_STATE broadcast koalescēšana (ms). 0 (noklusējums) = izsūta uzreiz
   * (testi paliek sinhroni). Produkcijā (`index.ts`) > 0: vairāki istabu izmaiņu
   * notikumi īsā logā tiek apvienoti VIENĀ broadcast, lai pie liela klientu skaita
   * (1000+) neveidotos fanout pārslodze (O(izmaiņas × klienti) → OOM aizsardzība).
   */
  readonly lobbyStateDebounceMs?: number;
  /** Whether a new match may start now; not while an update comes. Default: always. */
  readonly mayStartGame?: () => boolean;
  /** Asked once as a match starts; without it nobody plays with Lightning. */
  readonly lightningOwners?: LightningOwners;
  /** The same for Crystal Eye. */
  readonly eyeOwners?: EyeOwners;
}

/** What the accounts asked about so far bring into the game that starts. */
interface Owners {
  readonly lightning: ReadonlySet<string>;
  /** With which team each has Crystal Eye. */
  readonly eye: ReadonlyMap<string, string>;
}

/**
 * Maršrutē validētu, autentificētu klienta ziņojumu uz pareizo apstrādātāju.
 * Gateway garantē, ka ziņojums jau ir izgājis JSON + Zod + handshake pārbaudi,
 * tāpēc maršrutētājs nesatur transporta vai protokola validāciju.
 *
 * Fāze 6.5 (lobby): `LIST_ROOMS`, `CREATE_ROOM`, `JOIN_ROOM`, `LEAVE_ROOM`,
 * `FILL_SEATS_WITH_BOTS` deleģē uz `RoomManager`; pieprasītājs saņem tiešo
 * atbildi (ROOM_LIST/ROOM_CREATED/ROOM_JOINED/ROOM_LEFT), un jebkura istabu
 * saraksta izmaiņa izsūta `LOBBY_STATE` visiem. `ALREADY_IN_ROOM` (viena istaba
 * vienlaikus) tiek piespiests caur `RoomManager`.
 *
 * Zelta noteikums: maršrutētājs nesatur spēles noteikumu loģiku — tā paliek
 * `RoomEngine`/`core`. `START_GAME` un spēles/čata ziņojumi (6.6/6.7) vēl nav
 * pieslēgti un saņem godīgu "vēl nav pieejams" atbildi, nevis kluso ignorēšanu.
 */
export class CoreMessageRouter implements MessageRouter {
  private readonly rooms: RoomManager;
  private readonly chat: LobbyChat;
  /** Whose account wrote each line of the chat: keyed by the chat's own line, so it goes when the chat drops the line. */
  private readonly chatAuthors = new WeakMap<ChatMessage, PublicKey>();
  private readonly roomOwnership: RoomOwnershipGuard;
  private readonly wallet: RouterWallet | undefined;
  private readonly createEntryId: () => string;
  private readonly lobbyStateDebounceMs: number;
  private readonly mayStartGame: () => boolean;
  private readonly lightningOwners: LightningOwners | undefined;
  private readonly eyeOwners: EyeOwners | undefined;
  /** Gaidošā debounce flush (ja kāda) + pēdējais hub LOBBY_STATE izsūtīšanai. */
  private lobbyFlushTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingLobbyHub: GatewayHub | undefined;
  /** Per-savienojuma istabu-izveides token-bucket (M5: novērš create-spam DoS). */
  private readonly roomCreateBuckets = new Map<string, { tokens: number; updatedAt: number }>();
  /** Per-spēlētāja `REQUEST_HINT` žetonu spainis (aizmirsts pie atvienošanās). */
  private readonly hintBuckets = new Map<string, TokenBucket>();
  /** Per-spēlētāja istabas-koda meklējumu žetonu spainis (aizmirsts pie atvienošanās). */
  private readonly codeLookupBuckets = new Map<string, TokenBucket>();
  /** The reactions of each room whose game is on: made as it starts, gone as the room ends. */
  private readonly reactions = new Map<string, TableReactions>();
  /** The gifts of the same rooms, for as long. */
  private readonly gifts = new Map<string, TableGifts>();
  private readonly giftTill: GiftTill;
  /**
   * Fāze 3 refundu retry rinda (atslēga = `entryId`): ja `refundEntryFee` DB izsaukums
   * neizdodas PĒC tam, kad sēdvieta jau atbrīvota, refundu aiztur šeit un periodiskais
   * `sweepExpiredRooms` to atkārto (idempotents pēc `entryId`). Tas novērš īslaicīgu DB
   * kļūmju radītu iesprūdušu maksu. Rinda ir tikai ātrāks ceļš: neatmaksātas iemaksas
   * turējums paliek DB (`mp_entry_holds`), tāpēc pēc kraha to atmaksā turējumu saskaņošana
   * (`WalletService.refundOrphanedEntries`), tiklīdz istaba vairs nav dzīva.
   */
  private readonly pendingRefunds = new Map<string, SeatRefund>();
  /** Every message and refund still being carried out: a debit under way must end before the server returns the fees. */
  private readonly work = new PendingWork();

  constructor(options: CoreMessageRouterOptions) {
    this.rooms = options.rooms;
    this.chat = options.chat;
    this.roomOwnership = options.roomOwnership ?? noopRoomOwnershipGuard;
    this.wallet = options.wallet;
    this.createEntryId = options.createEntryId ?? (() => randomUUID());
    this.lobbyStateDebounceMs = Math.max(0, options.lobbyStateDebounceMs ?? 0);
    this.mayStartGame = options.mayStartGame ?? (() => true);
    this.lightningOwners = options.lightningOwners;
    this.eyeOwners = options.eyeOwners;
    this.giftTill = options.gifts ?? noGiftTill();
    this.rooms.setSeatGiftResolver((roomId, seat) => this.gifts.get(roomId)?.at(seat));
  }

  route(ctx: RouteContext, message: PostHandshakeMessage): MaybePromise<void> {
    const handled = this.handle(ctx, message);
    return isPromiseLike(handled) ? this.work.track(handled) : handled;
  }

  /** Resolves when no message and no refund is being carried out. */
  settled(): Promise<void> {
    return this.work.settled();
  }

  private handle(ctx: RouteContext, message: PostHandshakeMessage): MaybePromise<void> {
    switch (message.type) {
      case "PING":
        ctx.conn.send({ type: "PONG", clientTime: message.clientTime, serverNow: ctx.serverNow });
        return;
      case "LIST_ROOMS":
        ctx.conn.send({ type: "ROOM_LIST", rooms: this.listRooms(ctx.hub) });
        return;
      case "CREATE_ROOM":
        return this.handleCreateRoom(ctx, message);
      case "VIEW_ROOM":
        return this.handleViewRoom(ctx, message);
      case "JOIN_ROOM":
        return this.handleJoinRoom(ctx, message);
      case "LEAVE_ROOM":
        return this.handleLeaveRoom(ctx);
      case "DELETE_ROOM":
        return this.handleDeleteRoom(ctx);
      case "FILL_SEATS_WITH_BOTS":
        return this.handleFillSeats(ctx);
      case "START_GAME":
        return this.handleStartGame(ctx);
      case "SUBMIT_BID":
        return this.handleSubmitBid(ctx, message);
      case "SUBMIT_MOVE":
        return this.handleSubmitMove(ctx, message);
      case "OPEN_EYE":
        return this.handleOpenEye(ctx, message);
      case "REQUEST_HINT":
        return this.handleRequestHint(ctx, message);
      case "REQUEST_SNAPSHOT":
        return this.handleRequestSnapshot(ctx, message);
      case "PLAYER_RESUME":
        return this.handlePlayerResume(ctx, message);
      case "SEND_CHAT":
        this.handleSendChat(ctx, message);
        return;
      case "SEND_REACTION":
        return this.handleSendReaction(ctx, message);
      case "SEND_GIFT":
        return this.handleSendGift(ctx, message);
      default: {
        // Izsmeļošības pārbaude kompilēšanas laikā: ja pievieno jaunu ziņojuma
        // tipu, šī piešķire `never` neizdosies, kamēr nav pievienots `case`.
        const unexpected: never = message;
        void unexpected;
        ctx.conn.send(errorEvent("INTERNAL_ERROR", "Unsupported message."));
      }
    }
  }

  private handleCreateRoom(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "CREATE_ROOM" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      // M5: rate-limits istabu izveidi pirms jebkādas state izmaiņas (un pirms debeta).
      if (!this.consumeRoomCreateToken(ctx.identity.playerId, ctx.serverNow)) {
        ctx.conn.send(errorEvent("RATE_LIMITED", "You are creating rooms too quickly."));
        return;
      }
      // Fāze 3: maksas istaba — hosts vispirms atomiski debitēts (D6), tad istaba.
      if ((message.entryFee ?? 0) > 0) {
        return this.createPaidRoom(ctx, message, message.entryFee as number);
      }
      const room = this.rooms.createRoom(ctx.identity.playerId, {
        ...(message.visibility ? { visibility: message.visibility } : {}),
        ...(message.numberOfRounds !== undefined
          ? { numberOfRounds: message.numberOfRounds }
          : {})
      });
      return this.withNewRoomLease(ctx, room.id, () => {
        if (message.fillWithBots === true) {
          this.rooms.fillSeatsWithBots(ctx.identity.playerId);
        }
        ctx.conn.send({ type: "ROOM_CREATED", room: this.rooms.getRoomView(room.id) });
        this.pushLobbyState(ctx.hub);
      });
    });
  }

  /**
   * Maksas istabas izveide (Fāze 3, D6): atomiski debitē hostu PIRMS istabas, tad
   * izveido istabu ar `pot = entryFee` un hosta sēdvietu, kas nes `entryId`. Jebkura
   * KĻŪDA pēc debeta (createRoom / lease / fillWithBots) → idempotents refunds +
   * istabas iznīcināšana (Codex: pilns rollback). Anonīms / bez maka / nepietiekama
   * bilance → noraida pirms jebkādas state izmaiņas (neapmaksāta istaba nekad nerodas).
   */
  private async createPaidRoom(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "CREATE_ROOM" }>,
    fee: number
  ): Promise<void> {
    const userId = ctx.identity.userId;
    if (!this.wallet) {
      ctx.conn.send(errorEvent("INTERNAL_ERROR", "Gold coins are not available on this server."));
      return;
    }
    if (userId === undefined) {
      ctx.conn.send(errorEvent("FORBIDDEN", "Sign in to create a paid room."));
      return;
    }
    const entryId = this.createEntryId();
    const debit = await this.wallet.debitEntryFee(userId, entryId, fee);
    if (!debit.ok) {
      ctx.conn.send(errorEvent("INSUFFICIENT_FUNDS", "Not enough gold for this entry fee."));
      return;
    }
    const hostEntry: SeatEntry = { entryId, payerUserId: userId };

    let room;
    try {
      room = this.rooms.createRoom(ctx.identity.playerId, {
        ...(message.visibility ? { visibility: message.visibility } : {}),
        ...(message.numberOfRounds !== undefined ? { numberOfRounds: message.numberOfRounds } : {}),
        entryFee: fee,
        hostEntry
      });
      this.limitSeatsOfTheGone(ctx.hub, room.id);
    } catch (error) {
      // Istaba netika izveidota → tikai refunds (nav ko iznīcināt).
      await this.refundDebit(ctx.hub, hostEntry, fee, ctx.identity.playerId);
      throw error;
    }

    try {
      await this.holdEntry(hostEntry, fee, room.id);
      await this.ensureOwnership(room.id, ctx.serverNow);
      if (message.fillWithBots === true) {
        this.rooms.fillSeatsWithBots(ctx.identity.playerId);
      }
      ctx.conn.send({ type: "ROOM_CREATED", room: this.rooms.getRoomView(room.id) });
      ctx.conn.send({ type: "WALLET_UPDATED", balance: debit.balance });
      this.pushLobbyState(ctx.hub);
    } catch (error) {
      // Post-debet kļūda (lease / fillWithBots) → iznīcina istabu + refunds host.
      this.destroyRoomAfterFailedLease(ctx.hub, room.id);
      await this.refundDebit(ctx.hub, hostEntry, fee, ctx.identity.playerId);
      throw error;
    }
  }

  private handleJoinRoom(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "JOIN_ROOM" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      // Who sits at a table hears that first: no code is looked up for them, and no fee taken and given back.
      this.rooms.assertNotInRoom(ctx.identity.playerId);
      const code = message.code?.trim();
      if (code && !this.allowCodeLookup(ctx)) {
        return;
      }
      const target = this.rooms.viewRoom(roomNamed(code, message.roomId));
      if (target.entryFee > 0) {
        // Only who names a seat pays: whoever comes by a link has not seen the fee yet.
        if (message.seatIndex === undefined) {
          ctx.conn.send({ type: "ROOM_VIEW", room: this.rooms.getRoomView(target.id) });
          return;
        }
        // Fāze 3: maksas istaba — debet-tad-commit-seat ar rollback (skat. joinPaidRoom).
        return this.joinPaidRoom(ctx, target.id, target.entryFee, message);
      }
      return this.withOwnedRoom(ctx, target.id, () => {
        const room = code
          ? this.rooms.joinRoom(ctx.identity.playerId, { code, seatIndex: message.seatIndex })
          : this.rooms.joinRoom(ctx.identity.playerId, {
              roomId: target.id,
              seatIndex: message.seatIndex
            });
        this.limitSeatsOfTheGone(ctx.hub, room.id);
        this.pushRoomView(ctx.hub, room.id);
        this.pushLobbyState(ctx.hub);
      });
    });
  }

  /**
   * Maksas istabai pievienošanās (Fāze 3): **debet-tad-commit-seat**. Atomiski
   * debitē, TIKAI pēc veiksmīga debeta ieņem sēdvietu. Ja `assignSeat` met (piem.
   * ROOM_FULL race uz pēdējo sēdvietu pēc `await`), idempotents refunds + pārmet
   * kļūdu (nekad neatstāj neapmaksātu aizņemtu sēdvietu vai apmaksu bez sēdvietas).
   * Anonīms / bez maka / nepietiekama bilance / jau ieņemta sēdvieta šim userId →
   * noraida PIRMS debeta.
   */
  private async joinPaidRoom(
    ctx: RouteContext,
    roomId: string,
    fee: number,
    message: Extract<PostHandshakeMessage, { type: "JOIN_ROOM" }>
  ): Promise<void> {
    const userId = ctx.identity.userId;
    if (!this.wallet) {
      ctx.conn.send(errorEvent("INTERNAL_ERROR", "Gold coins are not available on this server."));
      return;
    }
    if (userId === undefined) {
      ctx.conn.send(errorEvent("FORBIDDEN", "Sign in to join a paid room."));
      return;
    }
    // Viens userId nedrīkst ieņemt vairākas maksas sēdvietas (konfliktētu ar
    // mp_payout/ref=matchId — viena izmaksa uz lietotāju uz spēli).
    if (this.rooms.isUserSeated(roomId, userId)) {
      ctx.conn.send(errorEvent("ALREADY_IN_ROOM", "You already hold a paid seat in this room."));
      return;
    }
    const entryId = this.createEntryId();
    const debit = await this.wallet.debitEntryFee(userId, entryId, fee);
    if (!debit.ok) {
      ctx.conn.send(errorEvent("INSUFFICIENT_FUNDS", "Not enough gold to join this room."));
      return;
    }
    const entry: SeatEntry = { entryId, payerUserId: userId };
    const code = message.code?.trim();
    try {
      await this.ensureOwnership(roomId, ctx.serverNow);
      // Race sargs: divas vienlaicīgas TĀ PAŠA userId sesijas var abas iziet cauri
      // sākotnējai isUserSeated pārbaudei pirms `await debitEntryFee`. Atkārto pārbaudi
      // ŠEIT — sinhroni, tieši pirms `joinRoom` (bez `await` starpā) — tāpēc pirmā
      // sēdvietas ieņemšana izpildās līdz galam pirms otrās; otrā tad redz aizņemtu
      // userId un tiek noraidīta (+ refunds caur catch). Novērš dubultu maksas sēdvietu
      // (kas konfliktētu ar mp_payout/ref=matchId).
      if (this.rooms.isUserSeated(roomId, userId)) {
        throw new LobbyError("ALREADY_IN_ROOM", "You already hold a paid seat in this room.");
      }
      const room = code
        ? this.rooms.joinRoom(ctx.identity.playerId, { code, seatIndex: message.seatIndex }, entry)
        : this.rooms.joinRoom(ctx.identity.playerId, { roomId, seatIndex: message.seatIndex }, entry);
      this.limitSeatsOfTheGone(ctx.hub, room.id);
      await this.holdEntry(entry, fee, room.id);
      this.pushRoomView(ctx.hub, room.id);
      ctx.conn.send({ type: "WALLET_UPDATED", balance: debit.balance });
      this.pushLobbyState(ctx.hub);
    } catch (error) {
      // Sēdvietas ieņemšana neizdevās pēc debeta → refunds + pārmet oriģinālo kļūdu.
      await this.refundDebit(ctx.hub, entry, fee, ctx.identity.playerId);
      throw error;
    }
  }

  private handleViewRoom(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "VIEW_ROOM" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      const code = message.code?.trim();
      if (code && !this.allowCodeLookup(ctx)) {
        return;
      }
      const room = this.rooms.viewRoom(roomNamed(code, message.roomId));
      ctx.conn.send({ type: "ROOM_VIEW", room: this.rooms.getRoomView(room.id) });
    });
  }

  private handleLeaveRoom(ctx: RouteContext): MaybePromise<void> {
    return this.guard(ctx, () => {
      const roomId = this.rooms.roomOf(ctx.identity.playerId);
      if (roomId === undefined) {
        throw roomGone();
      }
      // Spēles laikā "Exit" = forfeit (sēdvieta → bots / istabu iznīcina); citādi
      // parastā WAITING pamešana. Maksas WAITING sēdvietai → refunds (Fāze 3).
      // Validācija/mutācija notiek sinhroni (kļūdas piegādā sinhroni); refunds seko.
      return this.withOwnedRoom(ctx, roomId, () => {
        if (this.rooms.findRoom(roomId).status === "IN_GAME") {
          this.handleForfeit(ctx);
          return;
        }
        const refunded = this.leaveWaitingRoom(ctx.hub, ctx.identity.playerId);
        ctx.conn.send({ type: "ROOM_LEFT", roomId });
        return refunded;
      });
    });
  }

  /** Takes a person out of a room that waits, tells who stays, and gives their entry fee back if the account is there to get it. */
  private leaveWaitingRoom(hub: GatewayHub, playerId: string, hasPurse = true): MaybePromise<void> {
    // Read first: the seat forgets what was paid for it as it is left.
    const refund = hasPurse ? this.rooms.peekSeatRefund(playerId) : undefined;
    const room = this.rooms.leaveRoom(playerId);
    const refunded = refund === undefined ? undefined : this.refundSeats(hub, [refund]);
    if (room.status === "DESTROYED") {
      this.releaseRoomLease(room.id);
    } else {
      this.limitSeatsOfTheGone(hub, room.id);
      this.pushRoomView(hub, room.id);
    }
    this.pushLobbyState(hub);
    return refunded;
  }

  /**
   * Host dzēš savu GAIDOŠO istabu: atšķirībā no LEAVE_ROOM (kas migrē host un
   * istabu patur), šī iznīcina visu istabu un atgriež VISUS pievienotos cilvēkus
   * lobby. Katrs atbrīvotais saņem `ROOM_LEFT` (klienta reducers notīra `view.room`),
   * tad lease atbrīvo un pārraida jauno LOBBY_STATE. Tikai host; tikai WAITING fāze
   * (citādi `RoomManager.deleteWaitingRoomByHost` met NOT_HOST/GAME_ALREADY_STARTED).
   */
  private handleDeleteRoom(ctx: RouteContext): MaybePromise<void> {
    return this.guard(ctx, () => {
      const roomId = this.requireCurrentRoom(ctx);
      // Fāze 3: host-delete WAITING istabā → refunds VISIEM apmaksātajiem (incl. host).
      // Validācija/mutācija sinhroni (kļūdas sinhroni); refunds (async) seko pēc tam.
      let refunds: readonly SeatRefund[] = [];
      const owned = this.withOwnedRoom(ctx, roomId, () => {
        const result = this.rooms.deleteWaitingRoomByHost(ctx.identity.playerId);
        refunds = result.refunds;
        this.releaseRoomLease(roomId);
        for (const clientId of result.departedClientIds) {
          ctx.hub.sendToPlayer(clientId, { type: "ROOM_LEFT", roomId });
        }
        this.pushLobbyState(ctx.hub);
      });
      const refundAfter = (): MaybePromise<void> => this.refundSeats(ctx.hub, refunds);
      return isPromiseLike(owned) ? owned.then(refundAfter) : refundAfter();
    });
  }

  /**
   * Forfeit spēles laikā: pamet spēlētājs neatgriezeniski. Pieprasītājs saņem
   * `ROOM_LEFT` (→ atpakaļ lobby). Ja istaba turpinās → `PLAYER_LEFT` + spēles
   * cilpa (tagad-bots sēdvieta auto-spēlē) + svaigs snapshot + istabas skats
   * pārējiem. Ja iznīcināta (nepalika cilvēku) → tikai lobby state.
   */
  private handleForfeit(ctx: RouteContext): void {
    const { room, events, destroyed } = this.rooms.forfeitInGame(ctx.identity.playerId);
    ctx.conn.send({ type: "ROOM_LEFT", roomId: room.id });
    if (!destroyed) {
      const advanceEvents = this.rooms.advanceGame(room.id);
      this.deliverGameUpdate(ctx, room.id, [...events, ...advanceEvents]);
      this.pushRoomView(ctx.hub, room.id);
      // Ja pēc Exit istabā nepalika neviena tiešsaistes cilvēka (otrs jau atvienojies),
      // ieplāno pamešanas grace → istaba pazūd pēc īsa perioda (konsekventi ar
      // atvienojuma ceļu), nevis paliek līdz TTL / spēles beigām.
      this.maybeScheduleAbandonForRoom(ctx.hub, room.id);
    } else {
      this.releaseRoomLease(room.id);
    }
    this.pushLobbyState(ctx.hub);
  }

  private handleFillSeats(ctx: RouteContext): MaybePromise<void> {
    return this.guard(ctx, () => {
      // Host aizpilda tukšās sēdvietas ar botiem; pieprasītājs saņem atjaunoto
      // istabas skatu (ROOM_JOINED kā istabas state atsvaidze); ja istabā ir
      // vairāki cilvēki, visi redz vienu un to pašu sēdvietu skatu.
      const roomId = this.requireCurrentRoom(ctx);
      return this.withOwnedRoom(ctx, roomId, () => {
        const room = this.rooms.fillSeatsWithBots(ctx.identity.playerId);
        this.pushRoomView(ctx.hub, room.id);
        this.pushLobbyState(ctx.hub);
      });
    });
  }

  private handleStartGame(ctx: RouteContext): MaybePromise<void> {
    return this.guard(ctx, () => this.startWhenAsked(ctx, this.requireCurrentRoom(ctx), new Set(), { lightning: NO_OWNERS, eye: NO_TEAMS }));
  }

  /**
   * Starts the game once everybody who sits at the table has been asked about: who of them owns Lightning, and who has
   * Crystal Eye. The question takes time, and so may the lease of the room; meanwhile people sit down, leave, and an update comes.
   * So all that is looked at in one step with the start, and for accounts nobody has asked about yet it goes round
   * once more. Nobody is asked about for a room its sender may not start, nor for one with guests and bots only.
   */
  private startWhenAsked(ctx: RouteContext, roomId: string, asked: ReadonlySet<string>, owners: Owners): MaybePromise<void> {
    return this.withOwnedRoom(ctx, roomId, () => {
      this.requireMembership(ctx, roomId);
      if (!this.mayStartGame()) {
        // The clients that are already open show this text as it is.
        throw new LobbyError("FORBIDDEN", "An update is coming. New games start after it.");
      }
      const unasked = this.rooms.accountsToStart(ctx.identity.playerId).filter((userId) => !asked.has(userId));
      const { lightningOwners, eyeOwners } = this;
      if ((lightningOwners ?? eyeOwners) === undefined || unasked.length === 0) {
        this.startGame(ctx, owners);
        return;
      }
      return Promise.all([lightningOwners?.(unasked) ?? NO_OWNERS, eyeOwners?.(unasked) ?? NO_TEAMS]).then(([lightning, eye]) =>
        this.startWhenAsked(ctx, roomId, new Set([...asked, ...unasked]), {
          lightning: new Set([...owners.lightning, ...lightning]),
          eye: new Map([...owners.eye, ...eye])
        })
      );
    });
  }

  private startGame(ctx: RouteContext, { lightning, eye }: Owners): void {
    const { room, startsAt, startsNow } = this.rooms.startGame(ctx.identity.playerId, lightning, eye);
    this.limitSeatsOfTheGone(ctx.hub, room.id);
    this.reactions.set(room.id, new TableReactions(async (userId) => this.wallet?.listOwnedItems(userId) ?? []));
    this.gifts.set(room.id, new TableGifts(this.giftTill, room.id, ctx.serverNow));
    this.pushRoomView(ctx.hub, room.id);
    if (startsNow) {
      // Bez pirms-spēles grace: sākam uzreiz (dzen līdz 1. cilvēka turnam).
      const events = this.rooms.advanceGame(room.id);
      this.deliverGameUpdate(ctx, room.id, events);
    } else {
      // Pirms-spēles grace: galds + atskaite; pirmo turnu atver servera timeris.
      this.deliverGameStarting(ctx, room.id, startsAt);
    }
    // Istaba pārgāja IN_GAME → istabu saraksts mainījies.
    this.pushLobbyState(ctx.hub);
  }

  /**
   * Pirms-spēles piegāde: katram sēdošajam cilvēkam personalizēts atvēršanas
   * `STATE_SNAPSHOT` (galds ar rokām, vēl bez aktīva turna) + `GAME_STARTING` ar
   * `startsAt` (kad sāksies solījumi). Pirmo turnu atver servera timeris vēlāk.
   */
  private deliverGameStarting(ctx: RouteContext, roomId: string, startsAt: number): void {
    for (const human of this.rooms.getSeatedHumans(roomId)) {
      ctx.hub.sendToPlayer(human.clientId, {
        type: "STATE_SNAPSHOT",
        roomId,
        seq: this.rooms.getSeq(roomId),
        snapshot: this.rooms.getSnapshotForClient(roomId, human.clientId),
        serverNow: ctx.serverNow
      });
      ctx.hub.sendToPlayer(human.clientId, {
        type: "GAME_STARTING",
        roomId,
        startsAt,
        serverNow: ctx.serverNow
      });
    }
  }

  private handleSubmitBid(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "SUBMIT_BID" }>
  ): MaybePromise<void> {
    return this.handleSubmit(ctx, message.roomId, message.requestId, (corePlayerId) => ({
      type: "SUBMIT_BID",
      gameId: message.roomId,
      requestId: message.requestId,
      playerId: corePlayerId,
      turnId: message.turnId,
      now: 0,
      bid: message.bid
    }));
  }

  private handleSubmitMove(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "SUBMIT_MOVE" }>
  ): MaybePromise<void> {
    return this.handleSubmit(ctx, message.roomId, message.requestId, (corePlayerId) => ({
      type: "SUBMIT_MOVE",
      gameId: message.roomId,
      requestId: message.requestId,
      playerId: corePlayerId,
      turnId: message.turnId,
      now: 0,
      tile: message.move.tile,
      ...(message.move.declaredNumber !== undefined
        ? { declaredNumber: message.move.declaredNumber }
        : {})
    }));
  }

  /** Goes the way of a move, but the turn stays open and no event tells of it: each player's own view is all that is sent. */
  private handleOpenEye(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "OPEN_EYE" }>
  ): MaybePromise<void> {
    return this.handleSubmit(ctx, message.roomId, message.requestId, (corePlayerId) => ({
      type: "OPEN_EYE",
      gameId: message.roomId,
      requestId: message.requestId,
      playerId: corePlayerId,
      turnId: message.turnId,
      now: 0,
      target: message.seat,
      back: message.back
    }));
  }

  /**
   * Kopīgais gājiena ceļš (SUBMIT_BID/SUBMIT_MOVE/OPEN_EYE). Servera validācijas secība:
   * Zod (gateway) → roomId pieder spēlētājam (transports) → core (kārta, turnId,
   * deadline, requestId idempotence, legalitāte) caur `RoomEngine.dispatch`.
   * Klients NEKAD nesūta playerId — to autoritatīvi nosaka identitāte/sēdvieta.
   */
  private handleSubmit(
    ctx: RouteContext,
    roomId: string,
    requestId: string,
    buildCommand: (corePlayerId: string) => Parameters<RoomManager["routeMessageToRoomEngine"]>[1]
  ): MaybePromise<void> {
    return this.guard(
      ctx,
      () => {
        this.requireMembership(ctx, roomId);
        return this.withOwnedRoom(ctx, roomId, () => {
          const corePlayerId = this.rooms.corePlayerIdForClient(roomId, ctx.identity.playerId);
          const result = this.rooms.routeMessageToRoomEngine(roomId, buildCommand(corePlayerId));
          this.completeSubmit(ctx, roomId, requestId, result);
        });
      },
      requestId
    );
  }

  /** Apstrādā dispatch rezultātu: idempotents replay / noraidījums / pieņemts. */
  private completeSubmit(
    ctx: RouteContext,
    roomId: string,
    requestId: string,
    result: RoomDispatchResult
  ): void {
    if (result.idempotentReplay) {
      // Jau apstrādāts requestId — tikai pārsinhronizē pieprasītāju ar snapshot.
      ctx.conn.send(this.snapshotFor(ctx, roomId));
      return;
    }
    if (!result.accepted) {
      ctx.conn.send(errorEvent(...moveRefusal(result.errors), requestId));
      return;
    }
    // Pieņemts: gājiena eventi + tālāka cilpa (botu darbības/nākamais turns) → piegāde.
    const advanceEvents = this.rooms.advanceGame(roomId);
    this.deliverGameUpdate(ctx, roomId, [...result.events, ...advanceEvents]);
  }

  /**
   * MP "supportHuman" padoma kvotas vārti (B daļa, D7/D8/D9). Validācijas secība:
   * Zod (gateway) → dalība istabā (transports) → istabas līzings (šī instance) →
   * īpašumtiesības (aplikācijas slānis; `listOwnedItems` ietver `bot_purchase`) →
   * `RoomEngine` (kārta + kvota + idempotence). Serveris NEKAD nesūta pašu padomu — tikai
   * atļauju (`HINT_GRANTED`); klients rēķina lokāli (D8). Nepieder / anonīms / bez maka →
   * `HINT_DENIED("not_owned")` — noraidījums ir gaidīts iznākums, nevis protokola kļūda
   * (tāpēc events, ne ERROR). Dalība trūkst (nav istabā) paliek `guard`→ERROR (transports).
   */
  private handleRequestHint(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "REQUEST_HINT" }>
  ): MaybePromise<void> {
    return this.guard(
      ctx,
      async () => {
        this.requireMembership(ctx, message.roomId);
        if (!this.consumeHintToken(ctx.identity.playerId, ctx.serverNow)) {
          ctx.conn.send(
            errorEvent("RATE_LIMITED", "You are requesting hints too quickly.", message.requestId)
          );
          return;
        }
        await this.ensureOwnership(message.roomId, ctx.serverNow);
        const userId = ctx.identity.userId;
        if (userId === undefined || !this.wallet) {
          ctx.conn.send(hintDeniedEvent(message, "not_owned", 0));
          return;
        }
        const perRound = hintsPerRound(await this.wallet.listOwnedItems(userId));
        if (perRound === 0) {
          ctx.conn.send(hintDeniedEvent(message, "not_owned", 0));
          return;
        }
        const usedBefore = this.rooms.hintsUsedBy(message.roomId, ctx.identity.playerId);
        const outcome = this.rooms.requestHint(
          message.roomId,
          ctx.identity.playerId,
          message.turnId,
          message.requestId,
          perRound
        );
        ctx.conn.send(
          outcome.granted
            ? {
                type: "HINT_GRANTED",
                roomId: message.roomId,
                requestId: message.requestId,
                turnId: message.turnId,
                hintsRemaining: outcome.hintsRemaining
              }
            : hintDeniedEvent(message, outcome.reason, outcome.hintsRemaining)
        );
        // A hint is no secret: the table sees the count, not the tile. A refused or repeated request changes nothing.
        if (this.rooms.hintsUsedBy(message.roomId, ctx.identity.playerId) > usedBefore) {
          this.pushRoomView(ctx.hub, message.roomId);
        }
      },
      message.requestId
    );
  }

  /** Piegādā spēles atjauninājumu istabas dalībniekiem (kopīgs ar timeout ceļu). */
  private deliverGameUpdate(
    ctx: RouteContext,
    roomId: string,
    events: readonly SequencedRoomEvent[]
  ): void {
    this.publishAndFinalize(ctx.hub, roomId, events, ctx.serverNow);
  }

  /**
   * Servera-iniciētā (pacētā botu izspēle / turn timeout) spēles atjauninājuma
   * piegāde, ko `RoomManager` izsauc caur `setGameUpdateSink`. Tāpat kā
   * klienta-iniciētajā ceļā, pabeigta partija (GAME_OVER) iznīcina istabu un
   * atjauno lobby sarakstu.
   */
  deliverServerGameUpdate(
    hub: GatewayHub,
    roomId: string,
    events: readonly SequencedRoomEvent[],
    serverNow: number
  ): void {
    this.publishAndFinalize(hub, roomId, events, serverNow);
  }

  /** Everything that happened in a game goes out through here: a round that ended in it takes its gifts away. */
  private publishUpdate(hub: GatewayHub, roomId: string, events: readonly SequencedRoomEvent[], serverNow: number): void {
    const roundsOver = events.flatMap(({ event }) => (event.type === "ROUND_RESULT" ? [event.round] : []));
    const cleared = roundsOver.length > 0 && this.gifts.get(roomId)?.roundOver(Math.max(...roundsOver)) === true;
    publishGameUpdate(hub, this.rooms, roomId, events, serverNow);
    if (cleared) this.pushRoomView(hub, roomId);
  }

  /**
   * Izsūta spēles eventus + svaigus snapshotus, tad — ja partija beigusies
   * (saņemts `GAME_OVER`) — iznīcina pabeigto istabu un pārraida jauno
   * LOBBY_STATE. Citādi pabeigta partija paliktu IN_GAME mūžīgi (atmiņas/timeru
   * noplūde), un tās spēlētāji būtu "iesprūduši" (nevarētu izveidot jaunu istabu).
   * Iznīcināšana notiek PĒC piegādes, lai klienti saņem GAME_OVER + gala snapshotu.
   */
  private publishAndFinalize(
    hub: GatewayHub,
    roomId: string,
    events: readonly SequencedRoomEvent[],
    serverNow: number
  ): void {
    this.publishUpdate(hub, roomId, events, serverNow);
    if (events.some((entry) => entry.event.type === "GAME_OVER")) {
      this.rooms.destroyFinishedRoom(roomId);
      this.releaseRoomLease(roomId);
      this.pushLobbyState(hub);
    }
  }

  /**
   * Seq-atjaunošana pēc savienojuma pārrāvuma: ja klienta `lastSeq` joprojām ir
   * ring-buferī → sūta tikai trūkstošos `GAME_EVENT`; citādi pilnu personalizētu
   * `STATE_SNAPSHOT`. Atbild tikai pieprasītājam.
   */
  private handleRequestSnapshot(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "REQUEST_SNAPSHOT" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      this.requireMembership(ctx, message.roomId);
      return this.withOwnedRoom(ctx, message.roomId, () => {
        if (this.rooms.findRoom(message.roomId).status !== "IN_GAME") {
          // No game yet. An error here would tell a page that came back that its room is gone.
          ctx.conn.send({ type: "ROOM_JOINED", room: this.rooms.getRoomView(message.roomId) });
          return;
        }
        const recovery = this.rooms.getEventsSince(message.roomId, message.lastSeq);
        if (recovery.mode === "incremental") {
          for (const entry of recovery.events) {
            ctx.conn.send({
              type: "GAME_EVENT",
              roomId: message.roomId,
              seq: entry.seq,
              event: entry.event,
              serverNow: ctx.serverNow
            });
          }
          // A press of Crystal Eye has no number: the page may have the last event and not know of it. So while a tile is open
          // the view goes with the events, to everybody: that one is open they all may know, and before that nobody has the Eye.
          if (this.rooms.getSnapshotForClient(message.roomId, ctx.identity.playerId).eyed === undefined) return;
        }
        ctx.conn.send(this.snapshotFor(ctx, message.roomId));
      });
    });
  }

  /**
   * In-game reconnect: atjauno spēlētāja core connection state (emitē
   * `PLAYER_RESUMED`) un pilnībā re-sinhronizē atgriežos spēlētāju ar svaigu
   * `STATE_SNAPSHOT`. requestId atvasināts no `sessionId` (unikāls savienojumam),
   * tāpēc atkārtots resume tajā pašā savienojumā ir idempotents.
   */
  private handlePlayerResume(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "PLAYER_RESUME" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      this.requireMembership(ctx, message.roomId);
      return this.withOwnedRoom(ctx, message.roomId, () => {
        const corePlayerId = this.rooms.corePlayerIdForClient(message.roomId, ctx.identity.playerId);
        const result = this.rooms.routeMessageToRoomEngine(message.roomId, {
          type: "PLAYER_RESUME",
          gameId: message.roomId,
          requestId: `resume:${ctx.identity.sessionId}`,
          playerId: corePlayerId
        });

        if (result.idempotentReplay) {
        // Jau atjaunots šajā savienojumā → tikai resync snapshot pieprasītājam.
          ctx.conn.send(this.snapshotFor(ctx, message.roomId));
          return;
        }
        if (!result.accepted) {
          ctx.conn.send(errorEvent("FORBIDDEN", firstErrorMessage(result.errors)));
          return;
        }
      // PLAYER_RESUMED dalībniekiem + svaigs personalizēts snapshot katram.
        this.deliverGameUpdate(ctx, message.roomId, result.events);
      });
    });
  }

  /** Personalizēts pašreizējais `STATE_SNAPSHOT` events pieprasītājam. */
  private snapshotFor(ctx: RouteContext, roomId: string): ServerEvent {
    return {
      type: "STATE_SNAPSHOT",
      roomId,
      seq: this.rooms.getSeq(roomId),
      snapshot: this.rooms.getSnapshotForClient(roomId, ctx.identity.playerId),
      serverNow: ctx.serverNow
    };
  }

  private requireMembership(ctx: RouteContext, roomId: string): void {
    if (this.rooms.roomOf(ctx.identity.playerId) !== roomId) {
      if (!this.rooms.isOpen(roomId)) {
        throw roomGone();
      }
      throw new LobbyError("FORBIDDEN", `Player is not a member of room ${roomId}.`);
    }
  }

  private requireCurrentRoom(ctx: RouteContext): string {
    const roomId = this.rooms.roomOf(ctx.identity.playerId);
    if (roomId === undefined) {
      throw new LobbyError("PLAYER_NOT_IN_ROOM", `Player ${ctx.identity.playerId} is not in a room.`);
    }
    return roomId;
  }

  private handleSendChat(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "SEND_CHAT" }>
  ): void {
    const result = this.chat.submit(ctx.identity.playerId, ctx.identity.displayId, message.text);
    if (!result.ok) {
      ctx.conn.send(errorEvent(result.code, result.reason, message.requestId));
      return;
    }
    if (ctx.identity.publicKey !== undefined) this.chatAuthors.set(result.message, ctx.identity.publicKey);
    ctx.hub.broadcast({ type: "CHAT_MESSAGE", ...this.withAuthor(result.message) });
  }

  /**
   * A reaction goes the way a move does, through the room's lease, so everyone at the table is
   * told of both in the order they were sent. It never reaches the room's engine.
   */
  private handleSendReaction(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "SEND_REACTION" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      const roomId = this.requireCurrentRoom(ctx);
      return this.withOwnedRoom(ctx, roomId, () => {
        const sender = { userId: ctx.identity.userId, seatNow: () => this.seatIn(roomId, ctx.identity.playerId) };
        const verdict = this.reactions.get(roomId)?.send(sender, message.reactionId, ctx.serverNow) ?? NO_GAME_ON;
        return isPromiseLike(verdict)
          ? verdict.then((late) => this.answerReaction(ctx, roomId, late))
          : this.answerReaction(ctx, roomId, verdict);
      });
    });
  }

  /** Whose turn it is, or that the clock has moved for them, does not matter: the seat is theirs until they leave the room or it ends. */
  private seatIn(roomId: string, playerId: string): number | undefined {
    return this.rooms.roomOf(playerId) === roomId
      ? this.rooms.findRoom(roomId).seats.find((seat) => seat.playerId === playerId)?.index
      : undefined;
  }

  private answerReaction(ctx: RouteContext, roomId: string, verdict: ReactionVerdict): void {
    if (verdict.ok) {
      const { seat, reactionId } = verdict;
      for (const human of this.rooms.getSeatedHumans(roomId)) {
        ctx.hub.sendToPlayer(human.clientId, { type: "REACTION_RECEIVED", seat, reactionId });
      }
      return;
    }
    ctx.conn.send(
      verdict.error === "not_playing"
        ? errorEvent("FORBIDDEN", "Only a player can react, while the game is on.")
        : errorEvent(verdict.error, REACTION_REFUSALS[verdict.error])
    );
  }

  /**
   * A gift goes the way of a reaction, and what it waits for is its payment. Nothing of the game
   * waits: the connection's next messages, and everyone's moves, are handled meanwhile.
   */
  private handleSendGift(
    ctx: RouteContext,
    message: Extract<PostHandshakeMessage, { type: "SEND_GIFT" }>
  ): MaybePromise<void> {
    return this.guard(ctx, () => {
      const roomId = this.requireCurrentRoom(ctx);
      return this.withOwnedRoom(ctx, roomId, () => {
        const gifts = this.gifts.get(roomId);
        const sender: GiftSender = {
          userId: ctx.identity.userId,
          seatNow: () => this.seatIn(roomId, ctx.identity.playerId),
          matchOn: () => this.gifts.get(roomId) === gifts && this.rooms.isOpen(roomId)
        };
        const verdict: GiftVerdict | Promise<GiftVerdict> = gifts?.send(sender, message, ctx.serverNow) ?? { ok: false, error: "not_playing" };
        return isPromiseLike(verdict)
          ? verdict.then((late) => this.answerGift(ctx, roomId, late))
          : this.answerGift(ctx, roomId, verdict);
      });
    });
  }

  private answerGift(ctx: RouteContext, roomId: string, verdict: GiftVerdict): void {
    if (!verdict.ok) {
      ctx.conn.send(errorEvent(...GIFT_REFUSALS[verdict.error]));
      return;
    }
    const { playerId } = ctx.identity;
    ctx.hub.sendToPlayer(playerId, { type: "WALLET_UPDATED", balance: verdict.balance });
    const told = { type: "GIFT_RECEIVED", ...verdict.gift } as const;
    if (verdict.audience === "sender") {
      ctx.hub.sendToPlayer(playerId, told);
      return;
    }
    for (const human of this.rooms.getSeatedHumans(roomId)) {
      ctx.hub.sendToPlayer(human.clientId, told);
    }
    this.pushRoomView(ctx.hub, roomId);
  }

  private withAuthor(line: ChatMessage): ChatMessage {
    const publicKey = this.chatAuthors.get(line);
    return publicKey === undefined ? line : { ...line, publicKey };
  }

  /** Pēc handshake: jaunajam dalībniekam čata vēsture + onlineCount push visiem. */
  onConnected(ctx: RouteContext): MaybePromise<void> {
    ctx.conn.send({ type: "CHAT_HISTORY", messages: this.chat.history().map((line) => this.withAuthor(line)) });
    this.pushLobbyState(ctx.hub);
    return this.restoreRoomOnReconnect(ctx);
  }

  /**
   * Reconnect/refresh atjaunošana: ja spēlētājs joprojām sēž istabā (dalība
   * saglabājās pāri atvienojumam), proaktīvi atjauno istabas skatu, un, ja spēle
   * notiek — connection state (`PLAYER_RESUMED`) + svaigu personalizētu snapshot
   * ar aktuālo `deadlineAt`. Pirmajā savienojumā (vēl nav istabā) — nekas.
   */
  private restoreRoomOnReconnect(ctx: RouteContext): MaybePromise<void> {
    const roomId = this.rooms.roomOf(ctx.identity.playerId);
    if (roomId === undefined) return;
    // Cilvēks atgriezās → atceļam pamešanas grace (istaba netiek iznīcināta) un
    // viņa sēdvietas auto-forfeit timeri (5.6).
    this.rooms.cancelAbandonGrace(roomId);
    this.limitSeatsOfTheGone(ctx.hub, roomId);
    return this.guard(ctx, () => this.withOwnedRoom(ctx, roomId, () => {
      ctx.conn.send({ type: "ROOM_JOINED", room: this.rooms.getRoomView(roomId) });
      if (this.rooms.findRoom(roomId).status !== "IN_GAME") return; // gaidītava — pietiek ar skatu
      const corePlayerId = this.rooms.corePlayerIdForClient(roomId, ctx.identity.playerId);
      const result = this.rooms.routeMessageToRoomEngine(roomId, {
        type: "PLAYER_RESUME",
        gameId: roomId,
        requestId: `resume:${ctx.identity.sessionId}`,
        playerId: corePlayerId
      });
      if (result.accepted && result.events.length > 0) {
        // PLAYER_RESUMED visiem + svaigs snapshot katram (ieskaitot atgriezušos).
        this.deliverGameUpdate(ctx, roomId, result.events);
      } else {
        // Jau pieslēgts / idempotent → tikai resync pieprasītājam.
        ctx.conn.send(this.snapshotFor(ctx, roomId));
      }
    }));
  }

  /** Pēc aizvēršanas: onlineCount samazinājies → atjauno pārējiem (+ disconnect mark). */
  onDisconnected(
    hub: GatewayHub,
    serverNow: number,
    disconnected?: ConnectionIdentity
  ): MaybePromise<void> {
    let disconnectResult: MaybePromise<void> | undefined;
    if (disconnected !== undefined) {
      disconnectResult = this.markPlayerDisconnected(hub, serverNow, disconnected);
      this.maybeScheduleAbandon(hub, disconnected);
      // Atbrīvojam čata + istabu-izveides rate-limit stāvokli (atmiņa neaug pie
      // liela mēroga; atgriežoties spēlētājs sāk ar pilnu uzliesmojuma budžetu).
      this.chat.forget(disconnected.playerId);
      this.roomCreateBuckets.delete(disconnected.playerId);
      this.hintBuckets.delete(disconnected.playerId);
      this.codeLookupBuckets.delete(disconnected.playerId);
      // M3 piezīme: durable sesiju (token + displayId) NEATBRĪVOJAM šeit — token
      // apzināti pārdzīvo atvienojumu (reconnect grace + nepareiza-token impostora
      // noraidīšana, sk. WebSocketGateway token validāciju). Atbrīvošana notiek
      // pie dalības zaudēšanas offline spēlētājam (`onMemberDeparted` →
      // `releaseSession`), kad istaba tiek pamesta/iznīcināta.
    }
    this.pushLobbyState(hub);
    return disconnectResult;
  }

  /**
   * 9.3-b: ja pēc atvienojuma istabā NAV neviena tiešsaistes cilvēka, ieplāno
   * istabas iznīcināšanu pēc grace perioda (refresh paspēj atgriezties). Reconnect
   * grace laikā to atceļ; ja neviens neatgriežas → `destroyAbandonedRoom`.
   */
  private maybeScheduleAbandon(hub: GatewayHub, identity: ConnectionIdentity): void {
    try {
      const roomId = this.rooms.roomOf(identity.playerId);
      if (roomId === undefined) return;
      this.maybeScheduleAbandonForRoom(hub, roomId);
    } catch (error) {
      // Best-effort: atvienojuma apstrāde nedrīkst sabrukt. ROOM_NOT_FOUND ir gaidīts
      // (istaba pa to laiku pazuda); citas kļūdas ir negaidītas → padarām redzamas.
      logUnexpectedBestEffort(error, "maybeScheduleAbandon", identity.playerId);
    }
  }

  /**
   * Ja istaba ir IN_GAME un tajā NAV neviena tiešsaistes cilvēka, ieplāno pamešanas
   * grace → iznīcina pēc perioda. Izsaukts gan no atvienojuma ceļa, gan pēc explicit
   * Exit/forfeit: kad pamet pēdējais TIEŠSAISTES cilvēks, kamēr otrs jau atvienojies,
   * `forfeitSeat` istabu neiznīcina (atvienotais joprojām ir "human" sēdvieta), tāpēc
   * šeit ieplānojam grace — citādi istaba paliktu sarakstā līdz TTL / spēles beigām.
   */
  private maybeScheduleAbandonForRoom(hub: GatewayHub, roomId: string): void {
    if (this.rooms.findRoom(roomId).status !== "IN_GAME") return;
    const anyOnline = this.rooms.getSeatedHumans(roomId).some((human) => hub.isOnline(human.clientId));
    if (anyOnline) return; // vismaz viens cilvēks tiešsaistē → spēle turpinās
    this.rooms.scheduleAbandonGrace(roomId, () => this.destroyAbandonedRoom(hub, roomId));
  }

  /** Grace beidzies: ja joprojām neviens cilvēks nav tiešsaistē → iznīcina istabu. */
  private destroyAbandonedRoom(hub: GatewayHub, roomId: string): void {
    try {
      const room = this.rooms.findRoom(roomId);
      if (room.status !== "IN_GAME") return;
      const anyOnline = this.rooms.getSeatedHumans(roomId).some((human) => hub.isOnline(human.clientId));
      if (anyOnline) return; // kāds atgriezās starplaikā
      this.rooms.destroyRoom(roomId);
      this.releaseRoomLease(roomId);
      this.pushLobbyState(hub);
    } catch (error) {
      // Best-effort: ROOM_NOT_FOUND nozīmē, ka istaba jau iznīcināta (piem. spēle
      // beidzās) — gaidīts, nekas nav jādara. Citas kļūdas (destroyRoom/pushLobbyState)
      // ir negaidītas → padarām redzamas operatoram.
      logUnexpectedBestEffort(error, "destroyAbandonedRoom", roomId);
    }
  }

  /**
   * Whoever is not here keeps their seat for a while only (`seatKeptUntil`). Asked whenever who sits in the room or who
   * is here has changed, also as a seat is taken: what it waited for, its payment or the room's lease, may have taken
   * longer than the connection lived.
   */
  private limitSeatsOfTheGone(hub: GatewayHub, roomId: string): void {
    this.rooms.limitSeatsOfTheGone(
      roomId,
      (playerId) => hub.isOnline(playerId),
      (playerId, now) => this.giveUpSeatOfTheGone(hub, roomId, playerId, now)
    );
  }

  /**
   * Atvienota spēlētāja sēdvieta pēc grace (5.6). Re-pārbauda pie nostrādes: spēlētājs
   * joprojām offline + sēž. A room that waits is left as by the button; a match goes on without them. Best-effort.
   */
  private giveUpSeatOfTheGone(
    hub: GatewayHub,
    roomId: string,
    clientId: string,
    serverNow: number
  ): void {
    try {
      if (hub.isOnline(clientId)) return; // atgriezies
      if (!this.rooms.getSeatedHumans(roomId).some((human) => human.clientId === clientId)) return; // jau aizgājis
      const { status } = this.rooms.findRoom(roomId);
      if (status === "WAITING") {
        this.vacateSeat(hub, clientId, true);
      } else if (status === "IN_GAME") {
        this.forfeitSeatOfTheGone(hub, roomId, clientId, serverNow);
      }
    } catch (error) {
      // ROOM_NOT_FOUND: istaba jau iznīcināta / spēle beigusies — nekas nav jādara.
      logUnexpectedBestEffort(error, "giveUpSeatOfTheGone", clientId);
    }
  }

  /** Out of a room that waits, without anybody having asked for it. Nobody waits for the refund but the server as it stops. */
  private vacateSeat(hub: GatewayHub, playerId: string, hasPurse: boolean): void {
    const refunded = this.leaveWaitingRoom(hub, playerId, hasPurse);
    if (isPromiseLike(refunded)) void this.work.track(refunded);
  }

  onAccountEnded(hub: GatewayHub, playerIds: readonly string[], isDeleted: boolean): void {
    for (const playerId of playerIds) {
      const roomId = this.rooms.roomOf(playerId);
      if (roomId !== undefined && this.rooms.findRoom(roomId).status === "WAITING") this.vacateSeat(hub, playerId, !isDeleted);
    }
  }

  /**
   * Ja ir vismaz viens CITS tiešsaistes cilvēks (citādi pilnas istabas abandon ceļš apstrādā visus),
   * forfeitē sēdvietu (→ bots, `lose` caur RoomManager hook) un piegādā atjauninājumu pārējiem
   * (ctx-brīvi, kā turn-timeout).
   */
  private forfeitSeatOfTheGone(hub: GatewayHub, roomId: string, clientId: string, serverNow: number): void {
    const otherOnline = this.rooms.getSeatedHumans(roomId).some(
      (human) => human.clientId !== clientId && hub.isOnline(human.clientId)
    );
    if (!otherOnline) return; // neviens cits online → abandon ceļš apstrādā visus, or it is asked again as somebody is back
    const { room, events, destroyed } = this.rooms.forfeitInGame(clientId);
    if (destroyed) {
      this.releaseRoomLease(room.id);
    } else {
      const advanceEvents = this.rooms.advanceGame(room.id);
      this.publishUpdate(hub, room.id, [...events, ...advanceEvents], serverNow);
      this.pushRoomView(hub, room.id);
    }
    this.pushLobbyState(hub);
  }

  /**
   * Limits how long the seat is kept, and
   * atzīmē spēlētāju kā atvienotu spēlē (ja viņš sēž IN_GAME istabā). Spēle NETIEK
   * apturēta — sēdvieta paliek rezervēta, turn timeris turpinās (timeout politika
   * auto-izspēlē). Best-effort: kļūdas tiek apslāpētas (savienojuma vairs nav).
   */
  private markPlayerDisconnected(
    hub: GatewayHub,
    serverNow: number,
    identity: ConnectionIdentity
  ): MaybePromise<void> {
    try {
      const roomId = this.rooms.roomOf(identity.playerId);
      if (roomId === undefined) return;
      this.limitSeatsOfTheGone(hub, roomId);
      if (this.rooms.findRoom(roomId).status !== "IN_GAME") return;
      return this.runOwnedRoomBestEffort(roomId, serverNow, () => {
        const corePlayerId = this.rooms.corePlayerIdForClient(roomId, identity.playerId);
        const result = this.rooms.routeMessageToRoomEngine(roomId, {
          type: "PLAYER_DISCONNECT",
          gameId: roomId,
          requestId: `disconnect:${identity.sessionId}`,
          playerId: corePlayerId
        });
        if (result.accepted && result.events.length > 0) {
          this.publishUpdate(hub, roomId, result.events, serverNow);
        }
      });
    } catch {
      // Atvienojuma apstrāde nedrīkst sabrukt (piem. istaba jau iznīcināta).
    }
  }

  sweepExpiredRooms(hub: GatewayHub, now: number): void {
    const { roomIds, departed, refunds } = this.rooms.destroyExpiredRooms(now);
    if (roomIds.length > 0) {
      for (const roomId of roomIds) {
        this.releaseRoomLease(roomId);
      }
      for (const { clientId, roomId } of departed) {
        hub.sendToPlayer(clientId, { type: "ROOM_LEFT", roomId, reason: "gone" });
      }
      this.pushLobbyState(hub);
    }
    // Fāze 3: iznīcinātajām (WAITING/STARTING) maksas istabām refundē sēdvietas.
    // Fire-and-forget (sweep no setInterval; refunds idempotenti pēc entryId).
    if (refunds.length > 0) {
      void this.work.track(this.refundSeats(hub, refunds));
    }
    // Fāze 3: izlej iepriekš neizdevušos refundus (transienta DB kļūme → retry).
    this.retryPendingRefunds(hub);
  }

  /**
   * Istabu-izveides token-bucket (M5): atjauno atļaujas pēc pagājušā laika (līdz
   * `ROOM_CREATE_BURST`), tad mēģina patērēt vienu. Atgriež `true`, ja izveide
   * atļauta. Atspoguļo `LobbyChat.consumeToken` loģiku; stāvoklis tiek iztīrīts
   * pie pilnas atvienošanās (`onDisconnected`).
   */
  /** Patērē vienu koda meklējumu; ja budžets izsmelts, atbild `RATE_LIMITED` un atgriež `false`. */
  private allowCodeLookup(ctx: RouteContext): boolean {
    const playerId = ctx.identity.playerId;
    let bucket = this.codeLookupBuckets.get(playerId);
    if (!bucket) {
      bucket = createTokenBucket(CODE_LOOKUP_BURST, ctx.serverNow);
      this.codeLookupBuckets.set(playerId, bucket);
    }
    if (takeToken(bucket, ctx.serverNow, CODE_LOOKUP_BURST, CODE_LOOKUP_REFILL_MS)) {
      return true;
    }
    ctx.conn.send(errorEvent("RATE_LIMITED", "You are trying room codes too quickly."));
    return false;
  }

  private consumeHintToken(playerId: string, now: number): boolean {
    let bucket = this.hintBuckets.get(playerId);
    if (!bucket) {
      bucket = createTokenBucket(HINT_REQUEST_BURST, now);
      this.hintBuckets.set(playerId, bucket);
    }
    return takeToken(bucket, now, HINT_REQUEST_BURST, HINT_REQUEST_REFILL_MS);
  }

  private consumeRoomCreateToken(playerId: string, now: number): boolean {
    const bucket = this.roomCreateBuckets.get(playerId);
    if (!bucket) {
      this.roomCreateBuckets.set(playerId, { tokens: ROOM_CREATE_BURST - 1, updatedAt: now });
      return true;
    }
    const elapsed = Math.max(0, now - bucket.updatedAt);
    const replenished = Math.min(ROOM_CREATE_BURST, bucket.tokens + elapsed / ROOM_CREATE_REFILL_MS);
    bucket.updatedAt = now;
    if (replenished < 1) {
      bucket.tokens = replenished; // saglabājam daļēju uzkrājumu
      return false;
    }
    bucket.tokens = replenished - 1;
    return true;
  }

  /** Izpilda istabu mutāciju, pārvēršot `LobbyError` par drošu `ERROR` eventu. */
  private guard(
    ctx: RouteContext,
    run: () => MaybePromise<void>,
    requestId?: string
  ): MaybePromise<void> {
    try {
      const result = run();
      if (isPromiseLike(result)) {
        return result.catch((error: unknown) => this.handleGuardError(ctx, error, requestId));
      }
      return result;
    } catch (error) {
      return this.handleGuardError(ctx, error, requestId);
    }
  }

  private handleGuardError(ctx: RouteContext, error: unknown, requestId?: string): void {
    if (error instanceof LobbyError) {
      ctx.conn.send(errorEvent(toProtocolErrorCode(error.code), error.message, requestId));
      return;
    }
    throw error;
  }

  private withOwnedRoom(
    ctx: RouteContext,
    roomId: string,
    run: () => MaybePromise<void>
  ): MaybePromise<void> {
    const ownership = this.roomOwnership.ensureOwner(roomId, ctx.serverNow);
    if (isPromiseLike(ownership)) {
      return ownership.then(run);
    }
    return run();
  }

  private withNewRoomLease(
    ctx: RouteContext,
    roomId: string,
    run: () => void
  ): MaybePromise<void> {
    try {
      const ownership = this.roomOwnership.ensureOwner(roomId, ctx.serverNow);
      if (isPromiseLike(ownership)) {
        return ownership.then(run, (error: unknown) => {
          this.destroyRoomAfterFailedLease(ctx.hub, roomId);
          throw error;
        });
      }
    } catch (error) {
      this.destroyRoomAfterFailedLease(ctx.hub, roomId);
      throw error;
    }
    run();
  }

  private runOwnedRoomBestEffort(
    roomId: string,
    now: number,
    run: () => void
  ): MaybePromise<void> {
    try {
      const ownership = this.roomOwnership.ensureOwner(roomId, now);
      if (isPromiseLike(ownership)) {
        return ownership.then(run).catch(() => {
          // Best-effort lifecycle event: wrong-owner or already-destroyed room is ignored.
        });
      }
      run();
    } catch {
      // Best-effort lifecycle event: wrong-owner or already-destroyed room is ignored.
    }
  }

  private destroyRoomAfterFailedLease(hub: GatewayHub, roomId: string): void {
    try {
      this.rooms.destroyRoom(roomId);
      this.pushLobbyState(hub);
    } catch {
      // Room may already have been destroyed by another code path.
    }
  }

  /**
   * Nodrošina šīs instances istabas līzingu kā Promise (vienots sync/async lease
   * guard maksas ceļiem). Atraisa, ja līzingu neizdodas iegūt (orķestrācija tad refundē).
   */
  private ensureOwnership(roomId: string, now: number): Promise<void> {
    return Promise.resolve(this.roomOwnership.ensureOwner(roomId, now));
  }

  /**
   * Noturīgi reģistrē apmaksātu sēdvietu kā turētu iemaksu, lai restarts/krahs to
   * nesadedzinātu (sk. `WalletService.holdEntryFee`). Kļūda NEATCEĻ sēdvietu: spēlētājs
   * jau samaksāja un sēž; zaudēta tiktu tikai aizsardzība pret restartu, tāpēc reģistrējam.
   */
  private async holdEntry(entry: SeatEntry, fee: number, roomId: string): Promise<void> {
    try {
      await this.wallet?.holdEntryFee?.(entry.payerUserId, entry.entryId, fee, roomId);
    } catch (error) {
      console.error(`[wallet] failed to hold entry ${entry.payerUserId}/${entry.entryId}:`, error);
    }
  }

  /**
   * Idempotents dalības maksas refunds (Fāze 3, rollback ceļiem) + WALLET_UPDATED
   * push samaksātājam. Neizdošanās → aizturēts retry rindā (sk. `tryRefund`).
   */
  private async refundDebit(
    hub: GatewayHub,
    entry: SeatEntry,
    fee: number,
    clientId: string
  ): Promise<void> {
    await this.tryRefund(hub, { clientId, payerUserId: entry.payerUserId, entryId: entry.entryId, fee });
  }

  /**
   * Idempotenti refundē apmaksātās sēdvietas (pirms-spēles atbrīvošana: leave /
   * host-delete / TTL) un katram nosūta WALLET_UPDATED. Idempotents pēc `entryId`,
   * tāpēc dubults izsaukums (leave + TTL) neieskaita divreiz. Neizdevušies → retry rinda.
   */
  private async refundSeats(hub: GatewayHub, refunds: readonly SeatRefund[]): Promise<void> {
    for (const refund of refunds) {
      await this.tryRefund(hub, refund);
    }
  }

  /**
   * Viens idempotents refunda mēģinājums: pie veiksmes — push WALLET_UPDATED un
   * izņem no retry rindas; pie neizdošanās — aiztur rindā (retry caur sweep) un
   * reģistrē. NEKAD nemet (refundu kļūda nedrīkst maskēt sākotnējo darbības kļūdu).
   */
  private async tryRefund(hub: GatewayHub, refund: SeatRefund): Promise<void> {
    if (!this.wallet) return;
    try {
      const balance = await this.wallet.refundEntryFee(
        refund.payerUserId,
        refund.entryId,
        refund.fee
      );
      hub.sendToPlayer(refund.clientId, { type: "WALLET_UPDATED", balance });
      this.pendingRefunds.delete(refund.entryId);
    } catch (error) {
      this.pendingRefunds.set(refund.entryId, refund);
      console.error(
        `[wallet] refund failed (queued for retry) ${refund.payerUserId}/${refund.entryId}:`,
        error
      );
    }
  }

  /** Atkārto aizturētos refundus (idempotenti pēc entryId); izsauc periodiskais sweep. */
  private retryPendingRefunds(hub: GatewayHub): void {
    if (this.pendingRefunds.size === 0) return;
    for (const refund of [...this.pendingRefunds.values()]) {
      void this.work.track(this.tryRefund(hub, refund));
    }
  }

  /** Every room whose game was on comes through here as it ends. */
  private releaseRoomLease(roomId: string): void {
    this.reactions.delete(roomId);
    this.gifts.delete(roomId);
    const released = this.roomOwnership.release(roomId);
    if (isPromiseLike(released)) {
      void released.catch((error: unknown) => {
        console.error(`[room-ownership] failed to release lease for ${roomId}:`, error);
      });
    }
  }

  /**
   * Izsūta aktuālo istabu sarakstu + onlineCount visiem (jebkura lobby izmaiņa).
   * Ja `lobbyStateDebounceMs > 0`, vairākas izmaiņas īsā logā tiek koalescētas
   * VIENĀ broadcast (sk. opcijas komentāru) — flush nolasa state izsūtīšanas brīdī,
   * tāpēc vienmēr aizsūta jaunāko. Citādi izsūta uzreiz (sinhroni; testi).
   */
  private pushLobbyState(hub: GatewayHub): void {
    if (this.lobbyStateDebounceMs <= 0) {
      this.broadcastLobbyState(hub);
      return;
    }
    this.pendingLobbyHub = hub;
    if (this.lobbyFlushTimer !== undefined) {
      return; // flush jau ieplānots; tas aizsūtīs jaunāko state
    }
    this.lobbyFlushTimer = setTimeout(() => {
      this.lobbyFlushTimer = undefined;
      if (this.pendingLobbyHub) {
        this.broadcastLobbyState(this.pendingLobbyHub);
      }
    }, this.lobbyStateDebounceMs);
    // Neļaujam šim taimerim turēt procesu dzīvu (serveris dzīvo caur socketiem).
    this.lobbyFlushTimer.unref?.();
  }

  private listRooms(hub: GatewayHub): readonly RoomSummary[] {
    return this.rooms.listRooms((playerId) => hub.isOnline(playerId));
  }

  private broadcastLobbyState(hub: GatewayHub): void {
    hub.broadcast({
      type: "LOBBY_STATE",
      rooms: this.listRooms(hub),
      onlineCount: hub.onlineCount()
    });
  }

  onProfilesChanged(hub: GatewayHub, playerIds: readonly string[]): void {
    const roomIds = new Set(playerIds.map((playerId) => this.rooms.roomOf(playerId)));
    for (const roomId of roomIds) {
      if (roomId !== undefined) this.pushRoomView(hub, roomId);
    }
  }

  private pushRoomView(hub: GatewayHub, roomId: string): void {
    publishRoomView(hub, this.rooms, roomId);
  }
}

/** The room a message names: by its code, or by the id a public room has in the list. */
function roomNamed(code: string | undefined, roomId: string | undefined): { readonly code: string } | { readonly roomId: string } {
  if (code) return { code };
  if (roomId !== undefined) return { roomId };
  throw new LobbyError("ROOM_NOT_FOUND", "A room is named by its id or its code.");
}

/**
 * Kartē iekšējo `LobbyErrorCode` uz publisko `ProtocolErrorCode`. Iekšējie
 * precizējumi, kuriem nav publiska koda, tiek saplacināti uz `FORBIDDEN`.
 */
function toProtocolErrorCode(code: LobbyErrorCode): ProtocolErrorCode {
  switch (code) {
    case "ROOM_NOT_FOUND":
    case "ROOM_FULL":
    case "GAME_ALREADY_STARTED":
    case "NOT_HOST":
    case "ALREADY_IN_ROOM":
    case "FORBIDDEN":
      return code;
    case "NOT_ENOUGH_PLAYERS":
    case "PLAYER_NOT_IN_ROOM":
      return "FORBIDDEN";
    default:
      return assertNever(code);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled lobby error code: ${String(value)}`);
}

/**
 * Best-effort istabas dzīves cikla ceļiem: gaidīto `ROOM_NOT_FOUND` (istaba jau
 * pazudusi) klusē, bet padara negaidītas kļūdas redzamas ar kontekstu (operācija +
 * room/player id), lai produkcijas incidentus var izsekot. NEKAD nepārmet tālāk —
 * šie ceļi (atvienojums/teardown) nedrīkst sabrukt.
 */
function logUnexpectedBestEffort(error: unknown, operation: string, contextId: string): void {
  if (error instanceof LobbyError && error.code === "ROOM_NOT_FOUND") {
    return;
  }
  console.error(`[room-lifecycle] ${operation} failed for ${contextId}:`, error);
}

/** Kartē core gājiena/solījuma kļūdas kodu uz publisko `ProtocolErrorCode`. */
function toMoveErrorCode(errors: RoomDispatchResult["errors"]): ProtocolErrorCode {
  switch (errors[0]?.code) {
    case "ACTION_TOO_LATE":
      return "ACTION_TOO_LATE";
    case "wrong_player":
    case "turn_not_started":
    case "turn_id_mismatch":
      return "NOT_YOUR_TURN";
    default:
      // bid_rejected / move_rejected / action_not_allowed / queued / u.c. → nelegāls gājiens.
      return "MOVE_REJECTED";
  }
}

/** What the sender of a move or a press is told of its refusal. */
function moveRefusal(errors: RoomDispatchResult["errors"]): readonly [ProtocolErrorCode, string] {
  return EYE_REFUSALS[errors[0]?.code ?? ""] ?? [toMoveErrorCode(errors), firstErrorMessage(errors)];
}

function firstErrorMessage(errors: RoomDispatchResult["errors"]): string {
  return errors[0]?.message ?? "Action rejected.";
}

/** Sastāda `HINT_DENIED` eventu (B daļa) no pieprasījuma + iemesla + atlikušās kvotas. */
function hintDeniedEvent(
  message: Extract<PostHandshakeMessage, { type: "REQUEST_HINT" }>,
  reason: HintDenyReason,
  hintsRemaining: number
): ServerEvent {
  return {
    type: "HINT_DENIED",
    roomId: message.roomId,
    requestId: message.requestId,
    reason,
    hintsRemaining
  };
}

function isPromiseLike<T>(value: MaybePromise<T>): value is Promise<T> {
  return typeof (value as { readonly then?: unknown } | undefined)?.then === "function";
}
