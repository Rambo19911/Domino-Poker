import type { PublicKey, PublicLoadout, TitleId } from "@domino-poker/shared";

import { displayIdCandidates, type DisplayIdRegistry } from "../identity/DisplayIdRegistry.js";
import type { DurableSessionStore } from "./DurableSessionStore.js";

/**
 * Reģistrēta spēlētāja publiskais profils (Fāze 4), ko citi redz seat'os. Kešots
 * pēc `clientId` un PĀRDZĪVO atvienojumu (līdz `release`) — atvienota spēlētāja
 * sēdvieta joprojām rāda viņa avataru/titulu/lietotājvārdu. Atrisināts HELLO laikā.
 */
export interface SeatProfile {
  readonly publicKey: PublicKey;
  readonly username: string;
  readonly avatar: string;
  readonly title: TitleId;
  /** What the player wears; missing until it has been read. */
  readonly loadout?: PublicLoadout | undefined;
}

/** A profile with the account it belongs to: after a disconnect no identity says whose it is. */
interface OwnedProfile {
  readonly userId: string;
  readonly profile: SeatProfile;
}

/**
 * Savienojumam piesaistītā identitāte. `playerId` = `HELLO.clientId` (stabils
 * starp savienojumiem); `displayId` ir vienīgā publiski atklājamā forma;
 * `reconnectToken` ir **slepens** (netiek logots) un nodots tikai pašam
 * spēlētājam `WELCOME` ziņojumā.
 */
export interface SessionIdentity {
  readonly connectionId: string;
  readonly sessionId: string;
  readonly playerId: string;
  readonly displayId: string;
  readonly reconnectToken: string;
  /**
   * Autentificēta lietotāja id (opcionāls). Aizpildīts tikai, ja HELLO nesa derīgu
   * `authToken`. Tad `displayId` ir pārrakstīts ar `username`. Anonīmam `undefined`.
   * Lieto statistikas attiecināšanai (Fāze 3) un publiskā lietotājvārda rādīšanai.
   */
  readonly userId?: string;
  /** What others know that account by: there whenever `userId` is. */
  readonly publicKey?: PublicKey;
}

/** The session of a client that says HELLO. Nobody is online by it: that begins with `bind`. */
export interface OpenedSession {
  readonly ok: true;
  readonly playerId: string;
  readonly reconnectToken: string;
  readonly displayId: string;
  /** Whether it was there before. One made for this HELLO is known to nobody until its WELCOME. */
  readonly isReconnect: boolean;
}

/**
 * `open` rezultāts. `token_mismatch` → savienojums uzdodas par esošu
 * `clientId`, bet `reconnectToken` nesakrīt (vai nav padots) → noraidām.
 * `too_many_new`: there is no session for this client, and none may be made now.
 */
export type OpenResult = OpenedSession | { readonly ok: false; readonly reason: "token_mismatch" | "too_many_new" };

export interface BoundConnection {
  readonly identity: SessionIdentity;
  /** Iepriekšējais aktīvais savienojums šim `clientId` (jāaizver — viens socket). */
  readonly replacedConnectionId: string | undefined;
}

export interface SessionManagerOptions {
  readonly displayIds: DisplayIdRegistry;
  readonly createSessionId?: () => string;
  readonly createReconnectToken?: () => string;
  readonly durableStore?: DurableSessionStore;
  readonly clock?: () => number;
}

export type MaybePromise<T> = T | Promise<T>;

/** Asked before a session is made, and only then: whoever has one is never asked about. */
export type MayBegin = () => MaybePromise<boolean>;

const always: MayBegin = () => true;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A session in the table that nobody has used for so long ends, and its number is free. No room, cup or game lasts nearly as long. */
const UNUSED_ENDS_MS = 30 * DAY_MS;

/** That a session is in use is written down again once the last note is so old: one write a day, not one for each connection. */
const NOTE_HOLDS_MS = DAY_MS;

/** So many ended sessions are deleted at once. */
const ENDED_AT_ONCE = 1_000;

/**
 * Durable sesiju pārvaldnieks (Fāze 9.1). Atšķirībā no agrākā `SessionRegistry`,
 * `reconnectToken` **saglabājas pāri atvienojumiem** (līdz `release`), tāpēc
 * refresh/reconnect var validēt token un atjaunot identitāti.
 *
 * Politikas:
 *  - **Viens aktīvs socket uz `clientId`**: jauns savienojums aizstāj veco
 *    (`replacedConnectionId` → gateway aizver veco). Novērš dubultu kontroli.
 *  - **Token validācija**: ja `clientId` jau ir zināms, jaunajam savienojumam
 *    jāuzrāda tieši tas pats `reconnectToken`, citādi noraida (`token_mismatch`).
 *  - `displayId` un `reconnectToken` ir **stabili** sesijā (līdz `release`).
 *
 * Zelta noteikums: te nav spēles loģikas — tikai identitāte/savienojumi.
 */
export class SessionManager {
  /** Durable: `playerId → reconnectToken` (saglabājas pāri atvienojumiem). */
  private readonly tokens = new Map<string, string>();
  /** Publiskie profili (`playerId → SeatProfile`); pārdzīvo atvienojumu līdz `release`. */
  private readonly publicProfiles = new Map<string, OwnedProfile>();
  /** Aktīvais savienojums katram spēlētājam (viens socket). */
  private readonly activeByPlayer = new Map<string, string>();
  /** Aktīvo savienojumu identitātes. */
  private readonly byConnection = new Map<string, SessionIdentity>();
  private readonly displayIds: DisplayIdRegistry;
  private readonly createSessionId: () => string;
  private readonly createReconnectToken: () => string;
  private readonly durableStore: DurableSessionStore | undefined;
  private readonly clock: () => number;

  constructor(options: SessionManagerOptions) {
    this.displayIds = options.displayIds;
    this.createSessionId = options.createSessionId ?? defaultToken;
    this.createReconnectToken = options.createReconnectToken ?? defaultToken;
    this.durableStore = options.durableStore;
    this.clock = options.clock ?? (() => Date.now());
  }

  /**
   * Finds the client's session, or makes one (HELLO). Zināms `clientId` → jāsakrīt token (citādi noraida).
   * Nothing is said of who is online, so whoever does not come in after all has nothing to take back but a session
   * made for them (`release`).
   */
  open(clientId: string, providedToken?: string, mayBegin: MayBegin = always): MaybePromise<OpenResult> {
    const playerId = clientId.trim();
    if (playerId === "") {
      throw new Error("SessionManager.open requires a non-empty clientId.");
    }
    return this.durableStore === undefined
      ? this.openLocal(playerId, providedToken, mayBegin)
      : this.openDurable(this.durableStore, playerId, providedToken, mayBegin);
  }

  private openLocal(playerId: string, providedToken: string | undefined, mayBegin: MayBegin): MaybePromise<OpenResult> {
    const existingToken = this.tokens.get(playerId);
    if (existingToken !== undefined && providedToken !== existingToken) {
      return { ok: false, reason: "token_mismatch" };
    }
    if (existingToken === undefined) {
      const isAllowed = mayBegin();
      // Another page of the same client can have made the session meanwhile: looked for once more.
      if (typeof isAllowed !== "boolean") return isAllowed.then((yes) => this.openLocal(playerId, providedToken, () => yes));
      if (!isAllowed) return { ok: false, reason: "too_many_new" };
    }
    const reconnectToken = existingToken ?? this.createReconnectToken();
    this.tokens.set(playerId, reconnectToken);
    return { ok: true, playerId, reconnectToken, displayId: this.displayIds.assign(playerId), isReconnect: existingToken !== undefined };
  }

  private async openDurable(
    durableStore: DurableSessionStore,
    playerId: string,
    providedToken: string | undefined,
    mayBegin: MayBegin
  ): Promise<OpenResult> {
    const now = this.clock();
    const existing = await durableStore.getSession(playerId);
    if (existing !== undefined) {
      const { reconnectToken, displayId } = existing;
      if (providedToken !== reconnectToken) {
        return { ok: false, reason: "token_mismatch" };
      }
      const isThere = now - existing.updatedAt < NOTE_HOLDS_MS || (await durableStore.noteSessionsUsed([playerId], now)) > 0;
      if (!isThere) {
        // It ended in this very moment, unused for so long: they begin a new one.
        return this.openDurable(durableStore, playerId, providedToken, mayBegin);
      }
      return { ok: true, playerId, reconnectToken, displayId, isReconnect: true };
    }

    if (!(await mayBegin())) {
      return { ok: false, reason: "too_many_new" };
    }
    const reconnectToken = this.createReconnectToken();
    const displayId = await durableStore.createSessionIfAbsent({
      playerId,
      reconnectToken,
      displayIds: displayIdCandidates(playerId),
      createdAt: now,
      updatedAt: now
    });
    if (displayId === undefined) {
      return this.openDurable(durableStore, playerId, providedToken, mayBegin);
    }
    return { ok: true, playerId, reconnectToken, displayId, isReconnect: false };
  }

  /**
   * From here on the player is online, over this connection, until `unregister`. Ja `clientId` jau bija aktīvs
   * citā savienojumā, tas tiek aizstāts.
   */
  bind(connectionId: string, { playerId, displayId, reconnectToken }: OpenedSession): BoundConnection {
    const identity: SessionIdentity = {
      connectionId,
      sessionId: this.createSessionId(),
      playerId,
      displayId,
      reconnectToken
    };

    const previous = this.activeByPlayer.get(playerId);
    const replacedConnectionId = previous !== undefined && previous !== connectionId ? previous : undefined;
    if (replacedConnectionId !== undefined) {
      this.byConnection.delete(replacedConnectionId);
    }
    this.byConnection.set(connectionId, identity);
    this.activeByPlayer.set(playerId, connectionId);
    // Whoever gave the number, this is the one the page is told: the player sits under it too.
    this.displayIds.tell(playerId, displayId);
    return { identity, replacedConnectionId };
  }

  get(connectionId: string): SessionIdentity | undefined {
    return this.byConnection.get(connectionId);
  }

  /** Vai dotais savienojums pieder norādītajam spēlētājam (maršrutēšanai). */
  ownsPlayer(connectionId: string, playerId: string): boolean {
    return this.byConnection.get(connectionId)?.playerId === playerId;
  }

  /** Vai dotais savienojums joprojām ir spēlētāja AKTĪVAIS socket (ne aizstāts). */
  isActiveConnection(connectionId: string): boolean {
    const identity = this.byConnection.get(connectionId);
    return identity !== undefined && this.activeByPlayer.get(identity.playerId) === connectionId;
  }

  /** Vai spēlētājam ir kāds aktīvs socket (tiešsaistē). */
  hasActiveConnection(playerId: string): boolean {
    return this.activeByPlayer.has(playerId.trim());
  }

  /** The connection the player is online over. */
  activeConnection(playerId: string): string | undefined {
    return this.activeByPlayer.get(playerId.trim());
  }

  /** Aktīvā savienojuma autentificētais `userId` šim `clientId` (vai `undefined`). */
  getUserId(playerId: string): string | undefined {
    const connectionId = this.activeByPlayer.get(playerId.trim());
    if (connectionId === undefined) {
      return undefined;
    }
    return this.byConnection.get(connectionId)?.userId;
  }

  /**
   * Piesaista autentificēto `userId` KONKRĒTAM savienojuma identitātei (HELLO laikā,
   * pēc auth atrisināšanas). Bez tā `getUserId` atgrieztu `undefined`, jo `bind`
   * izveido identitāti bez konta (statistikas attiecināšana + seat ranga badge to lasa).
   * Validē pēc `connectionId` (NE tikai `playerId`), lai async/supersede sacensībā
   * neierakstītu novecojuša HELLO userId citā aktīvā savienojumā.
   */
  attachUserId(connectionId: string, userId: string): void {
    const identity = this.byConnection.get(connectionId);
    if (identity !== undefined) {
      this.byConnection.set(connectionId, { ...identity, userId });
    }
  }

  /**
   * Saglabā publisko profilu (HELLO laikā); pārdzīvo atvienojumu līdz `release`.
   * The look is not part of it: the same account keeps the one it had until `updateLoadoutForUser`.
   */
  setPublicProfile(playerId: string, userId: string, profile: Omit<SeatProfile, "loadout">): void {
    const key = playerId.trim();
    const previous = this.publicProfiles.get(key);
    const loadout = previous?.userId === userId ? previous.profile.loadout : undefined;
    this.publicProfiles.set(key, { userId, profile: { ...profile, loadout } });
  }

  /**
   * Puts a new look on every session of the account, disconnected ones too.
   * Returns the `playerId` of each whose look is now another one.
   */
  updateLoadoutForUser(userId: string, loadout: PublicLoadout): readonly string[] {
    const changed: string[] = [];
    for (const [playerId, owned] of this.publicProfiles) {
      if (owned.userId === userId && !isSameLook(owned.profile.loadout, loadout)) {
        this.publicProfiles.set(playerId, { userId, profile: { ...owned.profile, loadout } });
        changed.push(playerId);
      }
    }
    return changed;
  }

  /** The `playerId` of every session of the account, disconnected ones too. */
  playersOf(userId: string): readonly string[] {
    return [...this.publicProfiles].filter(([, owned]) => owned.userId === userId).map(([playerId]) => playerId);
  }

  /** The player is a guest now: nothing of an account is shown for them. */
  clearPublicProfile(playerId: string): void {
    this.publicProfiles.delete(playerId.trim());
  }

  /** Publiskais profils seat attēlošanai (vai `undefined`, ja anonīms/atbrīvots). */
  getPublicProfile(playerId: string): SeatProfile | undefined {
    return this.publicProfiles.get(playerId.trim())?.profile;
  }

  /**
   * Noņem AKTĪVO savienojumu (socket close). Durable `reconnectToken` **paliek**
   * (reconnect validācijai), līdz `release`. Aizstātam (vecam) savienojumam
   * atgriež `undefined`, jo tas jau noņemts no aktīvajiem.
   */
  unregister(connectionId: string): SessionIdentity | undefined {
    const identity = this.byConnection.get(connectionId);
    if (!identity) {
      return undefined;
    }
    this.byConnection.delete(connectionId);
    if (this.activeByPlayer.get(identity.playerId) === connectionId) {
      this.activeByPlayer.delete(identity.playerId);
      // The table keeps the number and says it again: without this every guest who ever came would hold one here too.
      if (this.durableStore !== undefined) this.displayIds.release(identity.playerId);
    }
    return identity;
  }

  /**
   * Atbrīvo durable sesiju (pēc istabas pamešanas / spēles beigām): `reconnectToken`
   * un `displayId`. Pēc tā tas pats `clientId` saņem svaigu sesiju.
   */
  release(playerId: string): MaybePromise<void> {
    const key = playerId.trim();
    this.tokens.delete(key);
    this.displayIds.release(key);
    this.publicProfiles.delete(key);
    return this.durableStore?.deleteSession(key);
  }

  /**
   * Ends the sessions in the table that nobody has used for `UNUSED_ENDS_MS`; whoever comes back later gets a new number and
   * token. Those of the players connected here are noted as used first, so that no server ends them; if that fails, none ends.
   * In memory they are until the server's end.
   */
  async endUnused(): Promise<void> {
    if (this.durableStore === undefined) return;
    const now = this.clock();
    await this.durableStore.noteSessionsUsed([...this.activeByPlayer.keys()], now);
    let ended: number;
    do {
      ended = await this.durableStore.deleteSessionsUnusedSince(now - UNUSED_ENDS_MS, ENDED_AT_ONCE);
    } while (ended === ENDED_AT_ONCE);
  }

  /** Unikālu tiešsaistes (ar aktīvu socket) spēlētāju skaits. */
  onlineCount(): number {
    return this.activeByPlayer.size;
  }
}

/** No look is the standard look. Every look comes out of one schema, so its fields are always in the same order. */
function isSameLook(a: PublicLoadout | undefined, b: PublicLoadout): boolean {
  return JSON.stringify(a ?? {}) === JSON.stringify(b);
}

function defaultToken(): string {
  return globalThis.crypto.randomUUID();
}
