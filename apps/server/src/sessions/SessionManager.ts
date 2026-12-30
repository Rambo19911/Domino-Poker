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

/**
 * `register` rezultāts. `token_mismatch` → savienojums uzdodas par esošu
 * `clientId`, bet `reconnectToken` nesakrīt (vai nav padots) → noraidām.
 */
export type RegisterResult =
  | {
      readonly ok: true;
      readonly identity: SessionIdentity;
      readonly isReconnect: boolean;
      /** Iepriekšējais aktīvais savienojums šim `clientId` (jāaizver — viens socket). */
      readonly replacedConnectionId: string | undefined;
    }
  | { readonly ok: false; readonly reason: "token_mismatch" };

export interface SessionManagerOptions {
  readonly displayIds: DisplayIdRegistry;
  readonly createSessionId?: () => string;
  readonly createReconnectToken?: () => string;
  readonly durableStore?: DurableSessionStore;
  readonly clock?: () => number;
}

export type MaybePromise<T> = T | Promise<T>;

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
   * Piesaista identitāti savienojumam (HELLO). Jauns `clientId` → svaiga sesija
   * ar jaunu `reconnectToken`. Zināms `clientId` → jāsakrīt token (citādi noraida).
   * Ja `clientId` jau bija aktīvs citā savienojumā, tas tiek aizstāts.
   */
  register(connectionId: string, clientId: string, providedToken?: string): RegisterResult {
    const playerId = clientId.trim();
    if (playerId === "") {
      throw new Error("SessionManager.register requires a non-empty clientId.");
    }

    return this.registerLocal(connectionId, playerId, providedToken);
  }

  registerAsync(
    connectionId: string,
    clientId: string,
    providedToken?: string
  ): MaybePromise<RegisterResult> {
    const playerId = clientId.trim();
    if (playerId === "") {
      throw new Error("SessionManager.register requires a non-empty clientId.");
    }
    if (this.durableStore !== undefined) {
      return this.registerDurable(connectionId, playerId, providedToken);
    }
    return this.registerLocal(connectionId, playerId, providedToken);
  }

  private registerLocal(connectionId: string, playerId: string, providedToken?: string): RegisterResult {
    const existingToken = this.tokens.get(playerId);
    let reconnectToken: string;
    let isReconnect: boolean;
    if (existingToken !== undefined) {
      if (providedToken !== existingToken) {
        return { ok: false, reason: "token_mismatch" };
      }
      reconnectToken = existingToken;
      isReconnect = true;
    } else {
      reconnectToken = this.createReconnectToken();
      this.tokens.set(playerId, reconnectToken);
      isReconnect = false;
    }

    const bound = this.bindActiveConnection(connectionId, playerId, {
      reconnectToken,
      displayId: this.displayIds.assign(playerId)
    });

    return {
      ok: true,
      identity: bound.identity,
      isReconnect,
      replacedConnectionId: bound.replacedConnectionId
    };
  }

  private async registerDurable(
    connectionId: string,
    playerId: string,
    providedToken?: string
  ): Promise<RegisterResult> {
    if (this.durableStore === undefined) {
      throw new Error("Durable session store is not configured.");
    }

    const now = this.clock();
    const existing = await this.durableStore.getSession(playerId);
    if (existing !== undefined) {
      if (providedToken !== existing.reconnectToken) {
        return { ok: false, reason: "token_mismatch" };
      }
      const isThere = now - existing.updatedAt < NOTE_HOLDS_MS || (await this.durableStore.noteSessionsUsed([playerId], now)) > 0;
      if (!isThere) {
        // It ended in this very moment, unused for so long: they begin a new one.
        return this.registerDurable(connectionId, playerId, providedToken);
      }
      const bound = this.bindActiveConnection(connectionId, playerId, existing);
      return {
        ok: true,
        identity: bound.identity,
        isReconnect: true,
        replacedConnectionId: bound.replacedConnectionId
      };
    }

    const reconnectToken = this.createReconnectToken();
    const displayId = await this.durableStore.createSessionIfAbsent({
      playerId,
      reconnectToken,
      displayIds: displayIdCandidates(playerId),
      createdAt: now,
      updatedAt: now
    });
    if (displayId === undefined) {
      return this.registerDurable(connectionId, playerId, providedToken);
    }
    const bound = this.bindActiveConnection(connectionId, playerId, { reconnectToken, displayId });
    return {
      ok: true,
      identity: bound.identity,
      isReconnect: false,
      replacedConnectionId: bound.replacedConnectionId
    };
  }

  private bindActiveConnection(
    connectionId: string,
    playerId: string,
    session: { readonly reconnectToken: string; readonly displayId: string }
  ): { readonly identity: SessionIdentity; readonly replacedConnectionId: string | undefined } {
    const identity: SessionIdentity = {
      connectionId,
      sessionId: this.createSessionId(),
      playerId,
      displayId: session.displayId,
      reconnectToken: session.reconnectToken
    };

    const previous = this.activeByPlayer.get(playerId);
    const replacedConnectionId = previous !== undefined && previous !== connectionId ? previous : undefined;
    if (replacedConnectionId !== undefined) {
      this.byConnection.delete(replacedConnectionId);
    }
    this.byConnection.set(connectionId, identity);
    this.activeByPlayer.set(playerId, connectionId);
    // Whoever gave the number, this is the one the page is told: the player sits under it too.
    this.displayIds.tell(playerId, session.displayId);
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
   * pēc auth atrisināšanas). Bez tā `getUserId` atgrieztu `undefined`, jo `bind*`
   * izveido identitāti PIRMS auth (statistikas attiecināšana + seat ranga badge to lasa).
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
