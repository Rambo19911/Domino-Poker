import type { AuthStore } from "../auth/AuthStore.js";
import type { LetterService } from "../letters/LetterService.js";
import { letterSums, type LetterSums } from "../storage/LetterStore.js";
import type { GameStatsAggregateRow, PlayerStatsStore } from "../storage/PlayerStatsStore.js";
import type { ScriptRunner } from "../storage/script.js";
import type { StoragePort, UserStatsRecord } from "../storage/StoragePort.js";
import { teamSums, type AccountDeletion, type TeamSums } from "../storage/TeamStore.js";
import type { TeamsModule } from "../teams/mountTeams.js";
import type { WalletService } from "../wallet/WalletService.js";
import type { AdminAuditService } from "./AdminAuditService.js";
import type {
  AdminStore,
  BanRecord,
  LedgerEntryView,
  LoginAttemptView
} from "./AdminStore.js";
import { AskedFriends, type AskedFriendsHub } from "./AskedFriends.js";

/**
 * Admin spēlētāju PĀRVALDĪBAS serviss (Fāze 4B.2, D5): pilns datu eksports + hard-delete.
 *
 * **Eksports/snapshot ir ALLOWLIST** (NE `UserRecord`, kas satur `password_hash`): skaidrs
 * `AdminPlayerExport` DTO ar TIKAI atļautajiem laukiem — bez paroles hash, bez tokenu hash,
 * bez admin sesijām. Visi lasījumi ir PILNI (bez limita), lai D5 backup nebūtu klusi apgriezts.
 *
 * **Dzēšanas secība (Codex):** snapshot → audit (= backup) → anonimizē matches → hard-delete.
 * Snapshot/audit tiek persistēti PIRMS destrukcijas; ja kāds no tiem met kļūdu, dzēšana NEturpinās.
 * Soļi NAV viena transakcija pāri spējām (tas pats pieņemtais reziduāls kā Fāzē 2/3) — starpstāvokļi
 * (matches anonimizēti, bet konts vēl eksistē) ir idempotenti pārpalaižami.
 */

/** Pilns spēlētāja eksports (allowlist; NEKAD passwordHash/tokenu hash). */
export interface AdminPlayerExport {
  readonly account: {
    readonly id: string;
    readonly username: string;
    readonly email?: string | undefined;
    readonly avatar: string;
    readonly createdAt: number;
    readonly updatedAt: number;
  };
  readonly balance: number;
  readonly stats: { readonly wins: number; readonly losses: number; readonly gamesPlayed: number } | null;
  readonly language: string;
  readonly hasCustomAvatar: boolean;
  readonly logins: readonly LoginAttemptView[];
  readonly ledger: readonly LedgerEntryView[];
  readonly gameResults: readonly GameStatsAggregateRow[];
  readonly bans: readonly BanRecord[];
  /** Its teams, and what it moved in each: never anything somebody wrote there. */
  readonly teams: readonly TeamSums[];
  /** Numbers alone: the export is kept in the audit log for ever, and nobody's words may be. */
  readonly letters: LetterSums;
}

/** `in_cup`: the account plays in a Weekly Cup that is not settled yet, or a cup holds its donation (`AuthStore.hardDeleteUser`); nothing was changed. */
export type DeletePlayerOutcome = "deleted" | "not_found" | "in_cup";

/** Glabātuve, kas atbalsta pārvaldību (visi backendi implementē visus). */
export type GovernanceStore = AuthStore &
  AdminStore &
  PlayerStatsStore &
  ScriptRunner &
  AccountDeletion &
  Pick<StoragePort, "anonymizeUserInMatches">;

export class AdminPlayerGovernanceService {
  private readonly asked: AskedFriends;

  constructor(
    private readonly store: GovernanceStore,
    private readonly wallet: WalletService,
    private readonly audit: AdminAuditService,
    private readonly clock: () => number,
    /** Atvieno dzīvās WS sesijas pēc dzēšanas (push, kā ban); `undefined` = nav gateway. */
    private readonly onUserDeleted?: ((userId: string) => void) | undefined,
    hub: AskedFriendsHub = () => undefined,
    /** Without teams an account leaves its own unheard. */
    private readonly teams: () => Pick<TeamsModule, "farewellTo"> | undefined = () => undefined,
    /** Without letters nobody had a talk with it. */
    private readonly letters: () => Pick<LetterService, "farewell"> | undefined = () => undefined,
    log: (line: string) => void = (line) => console.error(line)
  ) {
    this.asked = new AskedFriends(store, hub, log);
  }

  /** Pilns spēlētāja eksports (allowlist) vai `undefined`, ja konts neeksistē. */
  async exportPlayer(userId: string): Promise<AdminPlayerExport | undefined> {
    const user = await this.store.getUserById(userId);
    if (!user) {
      return undefined;
    }
    const [balance, stats, language, avatar, logins, ledger, gameResults, bans, teams, letters] = await Promise.all([
      this.wallet.getBalance(userId),
      this.store.getUserStats(userId),
      this.store.getUserLanguage(userId),
      this.store.getUserAvatar(userId),
      this.store.exportUserLoginHistory(userId),
      this.store.exportUserLedger(userId),
      this.store.getPlayerGameStats(userId),
      this.store.exportUserBans(userId),
      teamSums(this.store, userId),
      letterSums(this.store, userId)
    ]);
    return {
      // Allowlist: NEKAD passwordHash / passwordReset / tokenu hash.
      account: {
        id: user.id,
        username: user.username,
        email: user.email,
        avatar: user.avatar,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
      },
      balance,
      stats: toStats(stats),
      language: language ?? "en",
      hasCustomAvatar: avatar !== undefined,
      logins,
      ledger,
      gameResults,
      bans,
      teams,
      letters
    };
  }

  /**
   * Hard-delete spēlētāju (Fāze 4B.2, D5). Snapshot → audit (backup) → anonimizē matches →
   * hard-delete (CASCADE). `not_found`, ja konts neeksistē; tad nekas nemainās.
   */
  async deletePlayer(
    userId: string,
    ctx: { readonly ip?: string | undefined }
  ): Promise<DeletePlayerOutcome> {
    // 1. Pilns snapshot (ja konts nav → not_found pirms jebkādas mutācijas).
    const snapshot = await this.exportPlayer(userId);
    if (!snapshot) {
      return "not_found";
    }
    // Before anything is written or anonymized: an account in a cup that is not settled stays. `hardDeleteUser` holds the same line.
    if (await this.store.accountInCup(userId)) {
      return "in_cup";
    }
    const tellAsked = await this.asked.of(userId);
    const tellTalks = await this.letters()?.farewell(userId);
    // 2. Audit ar PILNU snapshot = backup. Tiek persistēts PIRMS destrukcijas; ja met → abort.
    await this.audit.record({
      action: "player.delete",
      targetType: "player",
      targetId: userId,
      summary: `Hard-deleted "${snapshot.account.username}" (full snapshot stored)`,
      diff: { snapshot },
      ip: ctx.ip
    });
    // 3. Anonimizē partiju datus (noņem userId/clientId no players_json; idempotents).
    await this.store.anonymizeUserInMatches(userId);
    // 4. Hard-delete kontu (FK CASCADE); with it the account leaves its team. A cup that started, or a donation made, in the instant since the check above keeps the account.
    if ((await this.store.hardDeleteUser(userId, this.teams()?.farewellTo(userId))) === "in_cup") {
      return "in_cup";
    }
    // 5. Atvieno dzīvās WS sesijas (push, kā ban) — autentificēta WS nedrīkst pārdzīvot dzēšanu (Codex).
    this.onUserDeleted?.(userId);
    tellTalks?.();
    await tellAsked();
    return "deleted";
  }
}

function toStats(
  stats: UserStatsRecord | undefined
): { readonly wins: number; readonly losses: number; readonly gamesPlayed: number } | null {
  return stats ? { wins: stats.wins, losses: stats.losses, gamesPlayed: stats.gamesPlayed } : null;
}
