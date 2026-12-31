import { timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { publicAvatarKey, update, type BossTicketTier, type ChatMessage, type CrestSize, type KeptOpening, type LoadoutChoice, type ProfileChoice, type PublicKey, type ReviewSummary, type SmallAvatarSize, type SpVariant, type WheelSpin } from "@domino-poker/shared";

import type {
  MatchEventRecord,
  MatchFinishedRecord,
  MatchOutcome,
  MatchStartedRecord,
  MatchSummaryRecord,
  PlayerStatsIncrementRecord,
  PlayerStatsRecord,
  StoragePort,
  UnfinishedMatch,
  UserStatsRecord
} from "./StoragePort.js";
import type {
  AccountLanguage,
  AdminAccountUpdate,
  AdminUpdateAccountResult,
  AuthStore,
  AuthTokenRecord,
  AvatarPicture,
  CreateUserResult,
  CustomAvatarRecord,
  SmallAvatarLookup,
  SmallAvatars,
  LeaderboardEntryRecord,
  PasswordResetTokenRecord,
  ProfileUpdate,
  RankSnapshotRecord,
  HardDeleteOutcome,
  UpdateProfileResult,
  StoredUser,
  UserRecord
} from "../auth/AuthStore.js";
import { accountCupsSql, accountDonationsSql, FORMER_PLAYER, holdsAccount, seenSql } from "../auth/AuthStore.js";
import {
  ADMIN_LOGIN_CODE_ID,
  type AdminAuditEntry,
  type AdminAuditListEntry,
  type AdminLoginCodeConsumeResult,
  type AdminLoginCodeRecord,
  type AdminPlayerRow,
  type AdminSessionRecord,
  type AdminStore,
  type AllCoins,
  allCoinsSql,
  coinFlowsSql,
  rowToAllCoins,
  dailyLoginsSql,
  lastLoginOf,
  type LastLoginRow,
  lastLoginSql,
  type CoinFlow,
  type BanListEntry,
  type BanRecord,
  type DailyCount,
  type LedgerEntryView,
  type LoginAttemptCounts,
  type LoginAttemptRecord,
  type LoginAttemptView,
  type LoginUserAgent,
  type LoginUserIp,
  type SegmentPlayer,
  type SuspiciousPlayer
} from "../admin/AdminStore.js";
import { rulePurchase, type BossTicket, type BossTicketChange, type OpenBossTicket } from "../sp/bossTicket.js";
import { BOSS_TICKET_COLUMNS, changingColumns, countByTier, rowToBossTicket, type BossTicketPurchase, type BossTicketRow, type BossTicketStore, type BuyBossTicketResult } from "./BossTicketStore.js";
import { allOrNone, assertDebited, listLedgerRowsSql, repeatedSpend, spendEntry, toLedgerRowView, type ApplyLedgerResult, type ApplyLedgersResult, type CoinStore, type LedgerEntryInput, type LedgerPart, type LedgerReason, type LedgerRow, type LedgerRowView, type SpendInput, type SpendRecord, type SpendResult, type SpendRow, type StoredLedgerRow } from "./CoinStore.js";
import { settleRoom, type EntryHold, type EntryHoldStore, type PaidShare, type SharesOf } from "./EntryHoldStore.js";
import { countFinishedGamesSql, countServerGamesSql, playedDaysSql, rowToPlayedDay, type FinishedGamesStore } from "./finishedGames.js";
import type { LoadoutStore } from "./LoadoutStore.js";
import { clubPatronSql, type ClubPatronRow, type PatronStore } from "./PatronStore.js";
import { profileSql, rowToProfile, type ProfileRecord, type ProfileRow, type ProfileStore } from "./ProfileStore.js";
import {
  recentReviewsSql,
  reviewEventsSql,
  reviewEyesSql,
  reviewMatchSql,
  rowToOpening,
  rowToReviewMatch,
  rowToReviewSummary,
  type RecentReviewRow,
  type ReviewEventRow,
  type ReviewEyeRow,
  type ReviewMatchRecord,
  type ReviewMatchRow,
  type ReviewStore
} from "./ReviewStore.js";
import type { AppliedRelease, ReleaseNotesStore, ReleaseNoteTranslation } from "./ReleaseNotesStore.js";
import {
  addPyramidDaySql,
  clearingEntry,
  clearPyramidRunSql,
  dayColumns,
  findPyramidDaySql,
  findPyramidRunSql,
  openPyramidRunSql,
  pyramidPlaceSql,
  pyramidTopSql,
  resultColumns,
  rowToPyramidDay,
  rowToPyramidEntry,
  rowToPyramidRun,
  settledRun,
  type PyramidDayRecord,
  type PyramidDayRow,
  type PyramidListEntry,
  type PyramidPlaceRow,
  type PyramidRun,
  type PyramidRunRow,
  type PyramidSettlement,
  type PyramidStore,
  type SettledPyramidRun
} from "./PyramidStore.js";
import { addSoloGameSql, columnsOf, findSoloGameSql, finishSoloGameSql, removalOf, removeOpenSoloGamesSql, rowToSoloGame, type NewSoloGame, type SoloGame, type SoloGameRow, type SoloGameStore } from "./SoloGameStore.js";
import { checked, statementSql, type Script, type ScriptRunner, type Step } from "./script.js";
import type { SpTokenRecord, SpTokenStore } from "./SpTokenStore.js";
import { deleteBy, deletion, isDeletion, leaveForGood, silentFarewell, type Deletion, type Farewell } from "./TeamStore.js";
import {
  slotSpinRowToRecord,
  type SlotSpinRecord,
  type SlotSpinRow,
  type SlotSpinSettleInput,
  type SlotSpinSettleResult,
  type SlotStore
} from "./SlotStore.js";
import {
  findWheelSpinSql,
  goldenSpinsUsedSql,
  keepWheelSpinSql,
  listWheelSpinsSql,
  prizeEntry,
  rowToWheelSpin,
  settledSpin,
  spinColumns,
  wheelDaysSql,
  type DrawnWheelSpin,
  type SettledWheelSpin,
  type WheelCountRow,
  type WheelSpinRow,
  type WheelStore
} from "./WheelStore.js";
import {
  countVisitSql,
  rowToGameCount,
  rowToVisitGroup,
  visitColumns,
  visitGamesSql,
  visitsBySql,
  type GameCount,
  type GameCountRow,
  type VisitCount,
  type VisitDimension,
  type VisitGroup,
  type VisitGroupRow,
  type VisitStore,
  type VisitWindow
} from "./VisitStore.js";
import { scrubSeats } from "./matchAnonymize.js";
import { newPublicKey, storedPublicKey } from "./publicKey.js";
import {
  assertValidGameResult,
  bidStatsSql,
  countBids,
  ratedGamesSql,
  resultsByWeekSql,
  rowToWeekResults,
  type BidStatsRow,
  type GameDifficulty,
  type GameResultRecord,
  type GameStatsAggregateRow,
  type PlayerStatsStore,
  type WeekResultsDbRow,
  type WeekResultsRow
} from "./PlayerStatsStore.js";
import { buildMigrations, isActiveBan } from "./schema.js";
import { inOneSpelling } from "../net/ipAddress.js";
import type { CrestPictures, CrestStore, FoundCrest } from "../teams/crestImage.js";

export interface SqliteStorageOptions {
  /**
   * DB faila ceļš vai `:memory:` testiem. Lokālais noklusējums (`./data/dev.sqlite`)
   * tiek atvasināts no `DATABASE_URL` (sk. `openSqliteStorage`).
   */
  readonly filename: string;
}

/**
 * `StoragePort` implementācija ar iebūvēto `node:sqlite` (Fāze 10.2). Sinhronie
 * SQLite izsaukumi tiek ietīti `async` metodēs, lai izpildītu DB-agnostisko
 * līgumu (PostgresStorage pieslēdzas tāpat). Idempotence panākta ar
 * `INSERT OR IGNORE` / upsert, lai novēlota vai atkārtota piegāde nedublētu datus.
 *
 * Glabā tikai serializējamus DTO: partijas metadata + append-only event log
 * (state ir atjaunojams no `seed`), pamata statistiku un lobby čatu (pārdzīvo
 * restartu). Nekādu dzīvu objektu vai spēles state šeit.
 */
export class SqliteStorage
  implements
    StoragePort,
    AuthStore,
    CoinStore,
    BossTicketStore,
    EntryHoldStore,
    SpTokenStore,
    ReleaseNotesStore,
    LoadoutStore,
    ProfileStore,
    PatronStore,
    ReviewStore,
    SlotStore,
    PlayerStatsStore,
    FinishedGamesStore,
    SoloGameStore,
    PyramidStore,
    WheelStore,
    VisitStore,
    AdminStore,
    CrestStore,
    ScriptRunner
{
  private readonly db: DatabaseSync;

  constructor(options: SqliteStorageOptions) {
    if (options.filename !== ":memory:") {
      // Pārliecināmies, ka vecākmape (piem. ./data) eksistē pirms faila atvēršanas.
      mkdirSync(dirname(options.filename), { recursive: true });
    }
    this.db = new DatabaseSync(options.filename);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  /**
   * Forward-only migrāciju runner ar versiju izsekošanu (`schema_migrations`),
   * paralēli PostgreSQL `runMigrations`. DDL nāk no kopīgā `schema.ts`
   * (`buildMigrations("sqlite")`) — viens DDL avots abiem dialektiem.
   *
   * **Adopcija (drošs jau eksistējošām dev DB):** visi `CREATE` ir `IF NOT EXISTS`,
   * tāpēc, ja vecāks dev `.sqlite` fails jau satur tabulas, bet vēl bez
   * `schema_migrations` rindām, runner "piemēro" katru migrāciju (faktiski no-op)
   * un to ierakstā. Tā ir bāzlīnijas adopcija, NE shēmas validācija (esošs inline
   * `migrate()` arī nelaboja drift).
   */
  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id         TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);
    const appliedRows = this.db.prepare(`SELECT id FROM schema_migrations`).all() as Array<{
      readonly id: string;
    }>;
    const applied = new Set(appliedRows.map((row) => row.id));
    const insertApplied = this.db.prepare(
      `INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)`
    );
    for (const migration of buildMigrations("sqlite")) {
      if (applied.has(migration.id)) {
        continue;
      }
      if (migration.selfTransaction) {
        // `up` pats pārvalda savu BEGIN IMMEDIATE/COMMIT (0010/0013 pārbūve) — nedrīkst
        // ligzdot tx. Ieraksts atsevišķi; šīs migrācijas ir idempotentas atkārtotā palaišanā.
        this.db.exec(migration.up);
        insertApplied.run(migration.id, Date.now());
      } else {
        // Ietin `up` + `schema_migrations` ierakstu VIENĀ tx → atomiski (crash atstāj vai
        // nu abus, vai nevienu), tāpēc migrācija ir crash-rerun droša arī ne-idempotentam
        // `up` (piem. SQLite `ADD COLUMN`, kam nav `IF NOT EXISTS`).
        this.db.exec("BEGIN IMMEDIATE;");
        try {
          this.db.exec(migration.up);
          insertApplied.run(migration.id, Date.now());
          this.db.exec("COMMIT;");
        } catch (error) {
          this.db.exec("ROLLBACK;");
          throw error;
        }
      }
    }
  }

  async saveMatchStarted(match: MatchStartedRecord): Promise<void> {
    // Idempotents pēc match_id: atkārtots starts (piem. restart) nepārraksta.
    this.db
      .prepare(
        `INSERT OR IGNORE INTO matches
           (match_id, seed, number_of_rounds, players_json, started_at, lightning_seats, eye_teams)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        match.matchId,
        match.seed,
        match.numberOfRounds,
        JSON.stringify(match.players),
        match.startedAt,
        match.lightningSeats === undefined ? null : JSON.stringify(match.lightningSeats),
        match.eyeTeams === undefined ? null : JSON.stringify(match.eyeTeams)
      );
  }

  async appendMatchEvent(matchId: string, event: MatchEventRecord): Promise<void> {
    // Idempotents pēc (match_id, seq): novēlota/atkārtota piegāde nedublē žurnālu.
    this.db
      .prepare(
        `INSERT OR IGNORE INTO match_events (match_id, seq, event_json)
         VALUES (?, ?, ?)`
      )
      .run(matchId, event.seq, JSON.stringify(event.event));
  }

  async saveMatchEye(matchId: string, { round, by, target, tile, afterEvent }: KeptOpening): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO match_eyes (match_id, round, seat, target_seat, side1, side2, event_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(matchId, round, by, target, tile.side1, tile.side2, afterEvent);
  }

  async saveMatchFinished(result: MatchFinishedRecord): Promise<void> {
    // Idempotents: atkārtots finišs pārraksta to pašu rezultātu.
    this.db
      .prepare(
        `UPDATE matches
            SET finished_at = ?, winner_player_id = ?
          WHERE match_id = ?`
      )
      .run(result.finishedAt, result.winnerPlayerId ?? null, result.matchId);
  }

  async loadUnfinishedMatch(matchId: string): Promise<UnfinishedMatch | undefined> {
    const row = this.db
      .prepare(
        `SELECT match_id, seed, number_of_rounds, players_json, started_at, lightning_seats, eye_teams
           FROM matches
          WHERE match_id = ? AND finished_at IS NULL`
      )
      .get(matchId) as MatchRow | undefined;
    if (!row) {
      return undefined;
    }

    const eventRows = this.db
      .prepare(
        `SELECT seq, event_json FROM match_events
          WHERE match_id = ? ORDER BY seq ASC`
      )
      .all(matchId) as unknown as EventRow[];

    return {
      match: rowToMatchStarted(row),
      events: eventRows.map((entry) => ({
        seq: Number(entry.seq),
        event: JSON.parse(entry.event_json) as MultiplayerEvent
      }))
    };
  }

  async listRecentMatches(limit: number): Promise<readonly MatchSummaryRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT m.match_id, m.seed, m.number_of_rounds, m.started_at,
                m.finished_at, m.winner_player_id,
                (SELECT COUNT(*) FROM match_events e WHERE e.match_id = m.match_id) AS event_count
           FROM matches m
          ORDER BY m.started_at DESC
          LIMIT ?`
      )
      .all(clampLimit(limit)) as unknown as MatchSummaryRow[];

    return rows.map((row) => ({
      matchId: row.match_id,
      seed: row.seed,
      numberOfRounds: Number(row.number_of_rounds),
      startedAt: Number(row.started_at),
      finishedAt: row.finished_at === null ? undefined : Number(row.finished_at),
      winnerPlayerId: row.winner_player_id ?? undefined,
      eventCount: Number(row.event_count)
    }));
  }

  async anonymizeUserInMatches(userId: string): Promise<number> {
    // `userId` ir randomUUID (hex+defises, NAV LIKE wildcardu) → drošs LIKE bez escape.
    const rows = this.db
      .prepare(`SELECT match_id, players_json FROM matches WHERE players_json LIKE '%' || ? || '%'`)
      .all(userId) as Array<{ readonly match_id: string; readonly players_json: string }>;
    if (rows.length === 0) {
      return 0;
    }
    const update = this.db.prepare(`UPDATE matches SET players_json = ? WHERE match_id = ?`);
    this.db.exec("BEGIN");
    try {
      let changed = 0;
      for (const row of rows) {
        const scrubbed = scrubSeats(row.players_json, userId);
        if (scrubbed !== undefined) {
          update.run(JSON.stringify(scrubbed), row.match_id);
          changed += 1;
        }
      }
      this.db.exec("COMMIT");
      return changed;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async savePlayerStats(stats: PlayerStatsRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO player_stats (player_id, games_played, games_won, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(player_id) DO UPDATE SET
           games_played = excluded.games_played,
           games_won    = excluded.games_won,
           updated_at   = excluded.updated_at`
      )
      .run(stats.playerId, stats.gamesPlayed, stats.gamesWon, stats.updatedAt);
  }

  async incrementPlayerStats(stats: PlayerStatsIncrementRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO player_stats (player_id, games_played, games_won, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(player_id) DO UPDATE SET
           games_played = player_stats.games_played + excluded.games_played,
           games_won    = player_stats.games_won + excluded.games_won,
           updated_at   = max(player_stats.updated_at, excluded.updated_at)`
      )
      .run(stats.playerId, stats.gamesPlayedDelta, stats.gamesWonDelta, stats.updatedAt);
  }

  async getPlayerStats(playerId: string): Promise<PlayerStatsRecord | undefined> {
    const row = this.db
      .prepare(
        `SELECT player_id, games_played, games_won, updated_at
           FROM player_stats WHERE player_id = ?`
      )
      .get(playerId) as PlayerStatsRow | undefined;
    if (!row) {
      return undefined;
    }
    return {
      playerId: row.player_id,
      gamesPlayed: Number(row.games_played),
      gamesWon: Number(row.games_won),
      updatedAt: Number(row.updated_at)
    };
  }

  async appendChatMessage(message: ChatMessage): Promise<void> {
    // Idempotents pēc ziņas id (atkārtots id netiek dublēts).
    this.db
      .prepare(
        `INSERT OR IGNORE INTO chat_messages (id, author_display_id, text, server_now)
         VALUES (?, ?, ?, ?)`
      )
      .run(message.id, message.authorDisplayId, message.text, message.serverNow);
  }

  async loadRecentChatMessages(limit: number): Promise<readonly ChatMessage[]> {
    // Paņemam pēdējās N pēc `server_now` (ar `id` kā stabilu neizšķirtu), tad
    // apgriežam uz hronoloģisku (vecākās pirmās). Kārtošana SASKAŅOTA ar
    // `PostgresStorage` (m8: `server_now DESC, id DESC` → pēc reverse `server_now ASC,
    // id ASC`), lai abi backendi dod identisku secību arī pie vienāda `server_now`.
    const rows = this.db
      .prepare(
        `SELECT id, author_display_id, text, server_now
           FROM chat_messages
          ORDER BY server_now DESC, id DESC
          LIMIT ?`
      )
      .all(clampLimit(limit)) as unknown as ChatRow[];

    return rows
      .map((row) => ({
        id: row.id,
        authorDisplayId: row.author_display_id,
        text: row.text,
        serverNow: Number(row.server_now)
      }))
      .reverse();
  }

  async createUser(record: UserRecord): Promise<CreateUserResult> {
    try {
      this.db
        .prepare(
          `INSERT INTO users
             (id, username, username_norm, email, email_norm, password_hash, avatar, created_at, updated_at, public_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.username,
          record.usernameNorm,
          record.email ?? null,
          record.emailNorm ?? null,
          record.passwordHash,
          record.avatar,
          record.createdAt,
          record.updatedAt,
          newPublicKey()
        );
      return "created";
    } catch (error) {
      if (isSqliteUniqueViolation(error)) {
        return "conflict";
      }
      throw error;
    }
  }

  async getUserById(id: string): Promise<StoredUser | undefined> {
    const row = this.db.prepare(`${USER_SELECT} WHERE id = ?`).get(id) as UserRow | undefined;
    return this.toUser(row);
  }

  async getUserByUsernameNorm(usernameNorm: string): Promise<StoredUser | undefined> {
    const row = this.db
      .prepare(`${USER_SELECT} WHERE username_norm = ?`)
      .get(usernameNorm) as UserRow | undefined;
    return this.toUser(row);
  }

  async getUserByEmailNorm(emailNorm: string): Promise<StoredUser | undefined> {
    const row = this.db
      .prepare(`${USER_SELECT} WHERE email_norm = ?`)
      .get(emailNorm) as UserRow | undefined;
    return this.toUser(row);
  }

  private toUser(row: UserRow | undefined): StoredUser | undefined {
    const publicKey = row && this.publicKeyOf(row.id, row.public_key);
    return row && publicKey && rowToUser(row, publicKey);
  }

  private toLeaderboardEntry(row: LeaderboardRow | undefined): LeaderboardEntryRecord | undefined {
    const publicKey = row && this.publicKeyOf(row.user_id, row.public_key);
    return row && publicKey && rowToLeaderboardEntry(row, publicKey);
  }

  /**
   * The account's public key, made now where the release before this one left none.
   * `undefined`: the account was deleted meanwhile. One statement, so of two reads at once
   * the second is told the key of the first.
   */
  private publicKeyOf(userId: string, stored: string | null): PublicKey | undefined {
    if (stored !== null) return storedPublicKey(stored);
    const given = this.db
      .prepare(`UPDATE users SET public_key = COALESCE(public_key, ?) WHERE id = ? RETURNING public_key`)
      .get(newPublicKey(), userId) as { readonly public_key: string } | undefined;
    return given && storedPublicKey(given.public_key);
  }

  async seen(userId: string, at: number): Promise<void> {
    this.db.prepare(seenSql("?")).run(at, userId);
  }

  async updateUserProfile(id: string, update: ProfileUpdate): Promise<UpdateProfileResult> {
    const keepCustom = update.avatar === "custom";
    this.db.exec("BEGIN");
    try {
      // `'custom'` marķieri pārvalda TIKAI setAvatarUpload (uzliek) un preset-switch
      // (noņem) — profila update NEPIESKARAS avatar kolonnai, ja `'custom'`, tikai
      // username. Tas vienā atomiskā UPDATE novērš race + custom-bez-blob stāvokli.
      const result = keepCustom
        ? this.db
            .prepare(`UPDATE users SET username = ?, username_norm = ?, updated_at = ? WHERE id = ?`)
            .run(update.username, update.usernameNorm, update.updatedAt, id)
        : this.db
            .prepare(
              `UPDATE users SET username = ?, username_norm = ?, avatar = ?, updated_at = ? WHERE id = ?`
            )
            .run(update.username, update.usernameNorm, update.avatar, update.updatedAt, id);
      if (Number(result.changes) === 0) {
        this.db.exec("ROLLBACK");
        return "not_found";
      }
      // Pārslēdzoties uz preset, dzēš custom blob TAJĀ PAŠĀ transakcijā.
      if (!keepCustom) {
        this.db.prepare(`DELETE FROM user_avatars WHERE user_id = ?`).run(id);
      }
      this.db.exec("COMMIT");
      return "updated";
    } catch (error) {
      this.db.exec("ROLLBACK");
      if (isSqliteUniqueViolation(error)) {
        return "username_taken";
      }
      throw error;
    }
  }

  async adminUpdateAccount(
    id: string,
    update: AdminAccountUpdate
  ): Promise<AdminUpdateAccountResult> {
    this.db.exec("BEGIN");
    try {
      const result = this.db
        .prepare(
          `UPDATE users
              SET username = ?, username_norm = ?, email = ?, email_norm = ?,
                  avatar = ?, updated_at = ?
            WHERE id = ?`
        )
        .run(
          update.username,
          update.usernameNorm,
          update.email ?? null,
          update.emailNorm ?? null,
          update.avatar,
          update.updatedAt,
          id
        );
      if (Number(result.changes) === 0) {
        this.db.exec("ROLLBACK");
        return "not_found";
      }
      // Pārslēdzoties uz preset (NE 'custom'), dzēš orphan custom blob TAJĀ PAŠĀ transakcijā
      // (kā player-side `updateUserProfile`), citādi eksports rādītu `hasCustomAvatar:true` (Codex).
      if (update.avatar !== "custom") {
        this.db.prepare(`DELETE FROM user_avatars WHERE user_id = ?`).run(id);
      }
      this.db.exec("COMMIT");
      return "updated";
    } catch (error) {
      this.db.exec("ROLLBACK");
      if (isSqliteUniqueViolation(error)) {
        return "conflict";
      }
      throw error;
    }
  }

  async adminSetUserStats(
    userId: string,
    stats: { readonly gamesPlayed: number; readonly wins: number; readonly losses: number },
    updatedAt: number
  ): Promise<void> {
    // SET (NE inkrements): pārraksta agregātu uz admin doto vērtību (D3 korekcija).
    this.db
      .prepare(
        `INSERT INTO user_stats (user_id, games_played, wins, losses, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           games_played = excluded.games_played,
           wins         = excluded.wins,
           losses       = excluded.losses,
           updated_at   = excluded.updated_at`
      )
      .run(userId, stats.gamesPlayed, stats.wins, stats.losses, updatedAt);
  }

  async adminInvalidateCredentials(
    userId: string,
    newPasswordHash: string,
    now: number
  ): Promise<void> {
    // node:sqlite ir sinhrons → transakcija ir droša (bez interleaving).
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`)
        .run(newPasswordHash, now, userId);
      // Piespiedu izlogošana visur: dzēš VISUS lietotāja auth tokenus.
      this.db.prepare(`DELETE FROM auth_tokens WHERE user_id = ?`).run(userId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async createAuthToken(record: AuthTokenRecord, passwordHash: string): Promise<boolean> {
    const written = this.db
      .prepare(
        `INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at)
         SELECT ?, id, ?, ?, ? FROM users WHERE id = ? AND password_hash = ?`
      )
      .run(record.tokenHash, record.createdAt, record.lastUsedAt, record.expiresAt, record.userId, passwordHash);
    return Number(written.changes) > 0;
  }

  async getAuthToken(tokenHash: string): Promise<AuthTokenRecord | undefined> {
    const row = this.db
      .prepare(
        `SELECT token_hash, user_id, created_at, last_used_at, expires_at
           FROM auth_tokens WHERE token_hash = ?`
      )
      .get(tokenHash) as AuthTokenRow | undefined;
    if (!row) {
      return undefined;
    }
    return {
      tokenHash: row.token_hash,
      userId: row.user_id,
      createdAt: Number(row.created_at),
      lastUsedAt: Number(row.last_used_at),
      expiresAt: Number(row.expires_at)
    };
  }

  async touchAuthToken(tokenHash: string, lastUsedAt: number, expiresAt: number): Promise<void> {
    this.db
      .prepare(`UPDATE auth_tokens SET last_used_at = ?, expires_at = ? WHERE token_hash = ?`)
      .run(lastUsedAt, expiresAt, tokenHash);
  }

  async deleteAuthToken(tokenHash: string): Promise<void> {
    this.db.prepare(`DELETE FROM auth_tokens WHERE token_hash = ?`).run(tokenHash);
  }

  async deleteUserAuthTokens(userId: string): Promise<void> {
    this.db.prepare(`DELETE FROM auth_tokens WHERE user_id = ?`).run(userId);
  }

  async hardDeleteUser(userId: string, farewell: Farewell = silentFarewell()): Promise<HardDeleteOutcome> {
    return deleteBy(() => this.inTransaction(() => this.deleteIn(userId, farewell), isDeletion), farewell);
  }

  /** The deletion of an account. Whatever `isDeletion` says no to must be rolled back. */
  private deleteIn(userId: string, farewell: Farewell): Deletion {
    if (this.holdsAccountInCup(userId)) return deletion("in_cup");
    const changed = this.runSteps(leaveForGood(userId, farewell));
    if (changed === "moved") return deletion("moved");
    this.db.prepare(`UPDATE cup_donations SET display_name = ? WHERE user_id = ?`).run(FORMER_PLAYER, userId);
    // Atomiski (D5): PIRMS dzēšanas anonimizē piesaistītās login_attempts rindas (FK SET NULL
    // anulē tikai user_id, bet `username_tried`/`ip`/`user_agent` saglabātu PII — Codex). Tad
    // DELETE users; FK CASCADE noņem pārējās rindas, login_attempts.user_id → NULL (rindas paliek).
    this.db
      .prepare(
        `UPDATE login_attempts SET username_tried = '[deleted]', ip = NULL, user_agent = NULL
           WHERE user_id = ?`
      )
      .run(userId);
    const result = this.db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    return deletion(Number(result.changes) > 0 ? "deleted" : "not_found", changed);
  }

  async accountInCup(userId: string): Promise<boolean> {
    return this.holdsAccountInCup(userId);
  }

  /** Whether a cup keeps the account from being deleted, for its entry or its donation. One writer: nothing moves either meanwhile. */
  private holdsAccountInCup(userId: string): boolean {
    const rows = this.db.prepare(accountCupsSql("?")).all(userId) as { state: unknown }[];
    return holdsAccount(rows.map((row) => row.state)) || this.db.prepare(accountDonationsSql("?")).get(userId) !== undefined;
  }

  async deleteExpiredAuthTokens(now: number): Promise<void> {
    this.db.prepare(`DELETE FROM auth_tokens WHERE expires_at <= ?`).run(now);
  }

  async createPasswordResetToken(record: PasswordResetTokenRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO password_reset_tokens (token_hash, user_id, created_at, expires_at, used_at)
         VALUES (?, ?, ?, ?, NULL)`
      )
      .run(record.tokenHash, record.userId, record.createdAt, record.expiresAt);
  }

  async deleteUnusedPasswordResetTokens(userId: string): Promise<void> {
    this.db
      .prepare(`DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL`)
      .run(userId);
  }

  async resetPasswordWithToken(
    tokenHash: string,
    newPasswordHash: string,
    now: number
  ): Promise<string | undefined> {
    // node:sqlite ir sinhrons → transakcija ir droša (bez interleaving).
    this.db.exec("BEGIN");
    try {
      // Atomiski "claim" tokenu: tikai ja neizmantots UN nav beidzies (race-aizsardzība).
      const claimed = this.db
        .prepare(
          `UPDATE password_reset_tokens SET used_at = ?
            WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`
        )
        .run(now, tokenHash, now);
      if (Number(claimed.changes) === 0) {
        this.db.exec("ROLLBACK");
        return undefined;
      }
      const row = this.db
        .prepare(`SELECT user_id FROM password_reset_tokens WHERE token_hash = ?`)
        .get(tokenHash) as { user_id: string };
      this.db
        .prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`)
        .run(newPasswordHash, now, row.user_id);
      // Atsauc visas aktīvās sesijas + visus šī lietotāja reset tokenus (force re-login).
      this.db.prepare(`DELETE FROM auth_tokens WHERE user_id = ?`).run(row.user_id);
      this.db.prepare(`DELETE FROM password_reset_tokens WHERE user_id = ?`).run(row.user_id);
      this.db.exec("COMMIT");
      return row.user_id;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async deleteExpiredPasswordResetTokens(now: number): Promise<void> {
    this.db.prepare(`DELETE FROM password_reset_tokens WHERE expires_at <= ?`).run(now);
  }

  async setUserAvatar(record: CustomAvatarRecord): Promise<void> {
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO user_avatars (user_id, content_type, bytes, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET
             content_type = excluded.content_type,
             bytes        = excluded.bytes,
             updated_at   = excluded.updated_at`
        )
        .run(record.userId, record.contentType, record.bytes, record.updatedAt);
      this.db
        .prepare(`UPDATE users SET avatar = 'custom', updated_at = ? WHERE id = ?`)
        .run(record.updatedAt, record.userId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async findAvatarPicture(address: string): Promise<AvatarPicture | undefined> {
    const row = this.db.prepare(AVATAR_PICTURE_SQL).get(address, address) as { content_type: string; bytes: Uint8Array } | undefined;
    return row && { contentType: row.content_type, bytes: new Uint8Array(row.bytes) };
  }

  async findSmallAvatar(address: string, size: SmallAvatarSize): Promise<SmallAvatarLookup | undefined> {
    const row = this.db.prepare(smallAvatarSql(size)).get(address, address) as SmallAvatarRow | undefined;
    if (row === undefined) return undefined;
    const bytes = new Uint8Array(row.bytes);
    if (row.kept === 1) return { kind: "kept", bytes };
    return { kind: "missing", source: { userId: row.user_id, contentType: row.content_type, bytes, updatedAt: row.updated_at } };
  }

  async keepSmallAvatars({ userId, updatedAt }: Pick<CustomAvatarRecord, "userId" | "updatedAt">, copies: SmallAvatars): Promise<void> {
    this.db
      .prepare(`UPDATE user_avatars SET bytes_48 = ?, bytes_96 = ?, small_of = updated_at WHERE user_id = ? AND updated_at = ?`)
      .run(copies[48], copies[96], userId, updatedAt);
  }

  async findTeamCrest(code: string, size: CrestSize, standsFor = code): Promise<FoundCrest> {
    const row = this.db
      .prepare(`SELECT (SELECT bytes_${size} FROM team_crests WHERE code = ?1) AS bytes, EXISTS (SELECT 1 FROM teams WHERE crest IN (?1, ?2)) AS is_worn`)
      .get(code, standsFor) as { bytes: Uint8Array | null; is_worn: number };
    return { bytes: row.bytes, isWorn: row.is_worn === 1 };
  }

  async keepTeamCrest(code: string, pictures: CrestPictures, now: number): Promise<void> {
    this.db
      .prepare(`INSERT INTO team_crests (code, bytes_96, bytes_256, bytes_1024, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (code) DO NOTHING`)
      .run(code, pictures[96], pictures[256], pictures[1024], now);
  }

  async getUserAvatar(userId: string): Promise<CustomAvatarRecord | undefined> {
    const row = this.db
      .prepare(`SELECT content_type, bytes, updated_at FROM user_avatars WHERE user_id = ?`)
      .get(userId) as { content_type: string; bytes: Uint8Array; updated_at: number } | undefined;
    if (!row) {
      return undefined;
    }
    return {
      userId,
      contentType: row.content_type,
      bytes: row.bytes instanceof Uint8Array ? row.bytes : new Uint8Array(row.bytes),
      updatedAt: Number(row.updated_at)
    };
  }

  async deleteUserAvatar(userId: string): Promise<void> {
    this.db.prepare(`DELETE FROM user_avatars WHERE user_id = ?`).run(userId);
  }

  async recordUserMatchOutcome(
    matchId: string,
    userId: string,
    outcome: MatchOutcome,
    now: number
  ): Promise<boolean> {
    // node:sqlite ir sinhrons → transakcija ir droša (bez interleaving).
    this.db.exec("BEGIN");
    try {
      const inserted = this.db
        .prepare(
          `INSERT OR IGNORE INTO match_user_outcomes (match_id, user_id, outcome, recorded_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(matchId, userId, outcome, now);
      const isNew = Number(inserted.changes) > 0;
      if (isNew) {
        this.db
          .prepare(
            `INSERT INTO user_stats (user_id, games_played, wins, losses, updated_at)
             VALUES (?, 1, ?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET
               games_played = user_stats.games_played + 1,
               wins         = user_stats.wins + excluded.wins,
               losses       = user_stats.losses + excluded.losses,
               updated_at   = excluded.updated_at`
          )
          .run(userId, outcome === "win" ? 1 : 0, outcome === "lose" ? 1 : 0, now);
      }
      this.db.exec("COMMIT");
      return isNew;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async getBalance(userId: string): Promise<number> {
    return this.balanceOf(userId);
  }

  private balanceOf(userId: string): number {
    const row = this.db
      .prepare(`SELECT balance FROM coin_balances WHERE user_id = ?`)
      .get(userId) as { balance: number | bigint } | undefined;
    return row ? Number(row.balance) : 0;
  }

  async applyLedger(entry: LedgerEntryInput): Promise<ApplyLedgerResult> {
    return this.inTransaction(() => this.applyLedgerRow(entry), (result) => result.ok);
  }

  async applyLedgers(userId: string, entries: readonly LedgerPart[]): Promise<ApplyLedgersResult> {
    return this.inTransaction(() => allOrNone(entries.map((entry) => this.applyLedgerRow({ ...entry, userId }))), (result) => result.ok);
  }

  async spend(input: SpendInput): Promise<SpendResult> {
    return this.inTransaction(() => this.spendRow(input), ({ status }) => status !== "insufficient_coins");
  }

  /** One spend in the caller's transaction. `insufficient_coins` must be taken back: the ledger's row is written already. */
  private spendRow(input: SpendRecord): SpendResult {
    const before = this.db
      .prepare(`SELECT kind, item, price, target, created_at FROM store_spends WHERE user_id = ? AND uuid = ?`)
      .get(input.userId, input.uuid) as unknown as SpendRow | undefined;
    if (before !== undefined) {
      return repeatedSpend(before, input, this.balanceOf(input.userId));
    }
    const debit = this.applyLedgerRow(spendEntry(input));
    if (!debit.ok) {
      return { status: "insufficient_coins" };
    }
    assertDebited(debit.applied, input);
    this.db
      .prepare(`INSERT INTO store_spends (user_id, uuid, kind, item, price, target, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(input.userId, input.uuid, input.kind, input.item, input.price, input.target, input.now);
    return { status: "paid", balance: debit.balance, paidAt: input.now };
  }

  async buyBossTicket(purchase: BossTicketPurchase): Promise<BuyBossTicketResult> {
    const { userId, uuid, item: tier, now } = purchase;
    return this.inTransaction<BuyBossTicketResult>(
      () => {
        const ruling = rulePurchase({ known: this.bossTicket(userId, uuid), open: this.openTicket(userId), tier, now });
        if (ruling.ruling === "already") {
          return { status: "already", ticket: ruling.ticket, balance: this.balanceOf(userId) };
        }
        if (ruling.ruling !== "sell") {
          return { status: ruling.ruling };
        }
        const spent = this.spendRow(purchase);
        // `already` without a ticket: the uuid paid for something that was no ticket.
        if (spent.status !== "paid") {
          return { status: spent.status === "already" ? "mismatch" : spent.status };
        }
        if (ruling.usedUp !== undefined) {
          this.saveBossTicket(userId, ruling.usedUp);
        }
        this.db
          .prepare(`INSERT INTO boss_tickets (user_id, id, tier, status, starts, created_at) VALUES (?, ?, ?, 'open', 0, ?)`)
          .run(userId, uuid, tier, now);
        return { status: "paid", ticket: { id: uuid, tier, status: "open", starts: 0 }, balance: spent.balance };
      },
      ({ status }) => status === "paid"
    );
  }

  async changeBossTicket<Answer>(userId: string, id: string, change: (ticket: BossTicket) => BossTicketChange<Answer>): Promise<Answer | undefined> {
    return this.inTransaction(() => {
      const before = this.bossTicket(userId, id);
      if (before === undefined) return undefined;
      const { ticket, answer } = change(before);
      if (ticket !== before) this.saveBossTicket(userId, ticket);
      return answer;
    });
  }

  async openBossTicket(userId: string): Promise<OpenBossTicket | undefined> {
    return this.openTicket(userId);
  }

  async wonBossTickets(userId: string): Promise<Readonly<Record<BossTicketTier, number>>> {
    const rows = this.db.prepare(`SELECT tier, COUNT(*) AS won FROM boss_tickets WHERE user_id = ? AND status = 'won' GROUP BY tier`).all(userId);
    return countByTier(rows as unknown as { tier: BossTicketTier; won: number }[]);
  }

  private bossTicket(userId: string, id: string): BossTicket | undefined {
    const row = this.db.prepare(`SELECT ${BOSS_TICKET_COLUMNS} FROM boss_tickets WHERE user_id = ? AND id = ?`).get(userId, id);
    return row && rowToBossTicket(row as unknown as BossTicketRow);
  }

  private openTicket(userId: string): OpenBossTicket | undefined {
    const row = this.db.prepare(`SELECT ${BOSS_TICKET_COLUMNS} FROM boss_tickets WHERE user_id = ? AND status = 'open'`).get(userId);
    const ticket = row && rowToBossTicket(row as unknown as BossTicketRow);
    return ticket?.status === "open" ? ticket : undefined;
  }

  private saveBossTicket(userId: string, ticket: BossTicket): void {
    this.db
      .prepare(`UPDATE boss_tickets SET status = ?, starts = ?, started_at = ?, settled_at = ?, finished_at = ? WHERE user_id = ? AND id = ?`)
      .run(...changingColumns(ticket), userId, ticket.id);
  }

  async takeEntryFee(debit: LedgerEntryInput, roomId: string): Promise<ApplyLedgerResult> {
    return this.inTransaction(
      () => {
        const taken = this.applyLedgerRow(debit);
        if (taken.ok && taken.applied) {
          this.db
            .prepare(`INSERT INTO mp_entry_holds (entry_id, user_id, room_id, fee, created_at) VALUES (?, ?, ?, ?, ?)`)
            .run(debit.ref, debit.userId, roomId, -debit.delta, debit.now);
        }
        return taken;
      },
      (taken) => taken.ok
    );
  }

  async settleRoomHolds(roomId: string, people: readonly string[], sharesOf: SharesOf): Promise<readonly PaidShare[]> {
    return this.runScript(settleRoom(roomId, people, sharesOf), () => true);
  }

  async refundEntryHold(refund: LedgerEntryInput): Promise<number | undefined> {
    return this.inTransaction(() => {
      const held = this.db.prepare(`DELETE FROM mp_entry_holds WHERE entry_id = ?`).run(refund.ref);
      if (Number(held.changes) === 0) return undefined;
      const refunded = this.applyLedgerRow(refund);
      return refunded.ok ? refunded.balance : undefined;
    });
  }

  async runScript<T>(script: Script<T>, keep: (answer: T) => boolean): Promise<T> {
    return this.inTransaction(() => this.runSteps(checked(script, keep)), keep);
  }

  private runSteps<T>(steps: Script<T>): T {
    let step = steps.next();
    while (!step.done) step = steps.next(this.takeStep(step.value));
    return step.value;
  }

  /** One step of a script in its transaction. */
  private takeStep(step: Step): unknown {
    if ("wallet" in step) return this.holdWallet(step.wallet, step.now);
    if ("ledger" in step) return this.applyLedgerRow(step.ledger);
    return this.db.prepare(statementSql(step, "?")).all(...step.values);
  }

  /** The balance, with a row made if there is none: as on PostgreSQL, so nobody's account is refused here too. */
  private holdWallet(userId: string, now: number): number {
    this.db.prepare(`INSERT INTO coin_balances (user_id, balance, updated_at) VALUES (?, 0, ?) ON CONFLICT (user_id) DO NOTHING`).run(userId, now);
    const row = this.db.prepare(`SELECT balance FROM coin_balances WHERE user_id = ?`).get(userId) as { balance: number };
    return row.balance;
  }

  /** `run` vienā transakcijā (node:sqlite ir sinhrons → bez interleaving); kļūda vai `keep` noraidīts rezultāts to atritina. */
  private inTransaction<T>(run: () => T, keep: (result: T) => boolean = () => true): T {
    this.db.exec("BEGIN");
    try {
      const result = run();
      this.db.exec(keep(result) ? "COMMIT" : "ROLLBACK");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Viena naudas kustība izsaucēja transakcijā. `ok: false` jāatritina: ledger rinda jau ir ievietota. */
  private applyLedgerRow(entry: LedgerRow): ApplyLedgerResult {
    // Idempotences sargs: atkārtots (userId, reason, ref) → INSERT OR IGNORE neko
    // neraksta; tad delta NETIEK piemērota otrreiz.
    const inserted = this.db
      .prepare(
        `INSERT OR IGNORE INTO coin_ledger (id, user_id, delta, reason, ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(entry.id, entry.userId, entry.delta, entry.reason, entry.ref, entry.now);
    const currentRow = this.db
      .prepare(`SELECT balance FROM coin_balances WHERE user_id = ?`)
      .get(entry.userId) as { balance: number | bigint } | undefined;
    const current = currentRow ? Number(currentRow.balance) : 0;
    if (Number(inserted.changes) === 0) {
      return { ok: true, applied: false, balance: current };
    }
    const next = current + entry.delta;
    if (next < (entry.minBalance ?? 0)) {
      return { ok: false, reason: "insufficient" };
    }
    this.db
      .prepare(
        `INSERT INTO coin_balances (user_id, balance, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET balance = ?, updated_at = ?`
      )
      .run(entry.userId, next, entry.now, next, entry.now);
    return { ok: true, applied: true, balance: next };
  }

  async getSlotSpin(userId: string, spinId: string): Promise<SlotSpinRecord | undefined> {
    const row = this.db
      .prepare(
        `SELECT spin_id, line_bet, total_bet, payout, grid_json, wins_json, math_version, created_at
           FROM slot_spins WHERE user_id = ? AND spin_id = ?`
      )
      .get(userId, spinId) as SlotSpinRow | undefined;
    return row ? slotSpinRowToRecord(row) : undefined;
  }

  async settleSlotSpin(input: SlotSpinSettleInput): Promise<SlotSpinSettleResult> {
    // node:sqlite ir sinhrons → visa transakcija ir droša bez interleaving.
    this.db.exec("BEGIN");
    try {
      const balanceRow = this.db
        .prepare(`SELECT balance FROM coin_balances WHERE user_id = ?`)
        .get(input.userId) as { balance: number | bigint } | undefined;
      const current = balanceRow ? Number(balanceRow.balance) : 0;

      // Idempotence: jau norēķināts grieziens atgriež IERAKSTĪTO iznākumu. Tikko
      // ģenerētais režģis tiek izmests — atkārtojums nav kauliņu pārmešana.
      const existing = this.db
        .prepare(
          `SELECT spin_id, line_bet, total_bet, payout, grid_json, wins_json, math_version, created_at
             FROM slot_spins WHERE user_id = ? AND spin_id = ?`
        )
        .get(input.userId, input.spinId) as SlotSpinRow | undefined;
      if (existing) {
        this.db.exec("COMMIT");
        return { ok: true, applied: false, balance: current, spin: slotSpinRowToRecord(existing) };
      }

      const afterBet = current - input.totalBet;
      if (afterBet < 0) {
        // Nepietiek likmei — nekas netiek ierakstīts.
        this.db.exec("ROLLBACK");
        return { ok: false, reason: "insufficient", balance: current };
      }
      const next = afterBet + input.payout;

      this.db
        .prepare(
          `INSERT INTO slot_spins
             (user_id, spin_id, line_bet, total_bet, payout, grid_json, wins_json, math_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.userId,
          input.spinId,
          input.lineBet,
          input.totalBet,
          input.payout,
          input.gridJson,
          input.winsJson,
          input.mathVersion,
          input.now
        );
      this.db
        .prepare(
          `INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at)
           VALUES (?, ?, ?, 'slot_bet', ?, ?)`
        )
        .run(input.betLedgerId, input.userId, -input.totalBet, input.spinId, input.now);
      if (input.payout > 0) {
        // delta <> 0 CHECK: nulles izmaksai rindu neveido; grieziena ieraksts jau ir.
        this.db
          .prepare(
            `INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at)
             VALUES (?, ?, ?, 'slot_payout', ?, ?)`
          )
          .run(input.payoutLedgerId, input.userId, input.payout, input.spinId, input.now);
      }
      this.db
        .prepare(
          `INSERT INTO coin_balances (user_id, balance, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET balance = ?, updated_at = ?`
        )
        .run(input.userId, next, input.now, next, input.now);

      this.db.exec("COMMIT");
      return {
        ok: true,
        applied: true,
        balance: next,
        spin: {
          spinId: input.spinId,
          lineBet: input.lineBet,
          totalBet: input.totalBet,
          payout: input.payout,
          gridJson: input.gridJson,
          winsJson: input.winsJson,
          mathVersion: input.mathVersion,
          createdAt: input.now
        }
      };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async sumLedgerSince(userId: string, reason: string, sinceMs: number): Promise<number> {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(delta), 0) AS total
           FROM coin_ledger WHERE user_id = ? AND reason = ? AND created_at >= ?`
      )
      .get(userId, reason, sinceMs) as { total: number | bigint } | undefined;
    return row ? Number(row.total) : 0;
  }

  async listLedgerRefs(userId: string, reason: string): Promise<readonly string[]> {
    const rows = this.db
      .prepare(`SELECT ref FROM coin_ledger WHERE user_id = ? AND reason = ?`)
      .all(userId, reason) as Array<{ ref: string }>;
    return rows.map((row) => row.ref);
  }

  async listLedgerRows(userId: string, reason: LedgerReason): Promise<readonly LedgerRowView[]> {
    const rows = this.db.prepare(listLedgerRowsSql("?")).all(userId, reason) as unknown as StoredLedgerRow[];
    return rows.map(toLedgerRowView);
  }

  async putSpToken(record: SpTokenRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO sp_reward_tokens (token, user_id, difficulty, round_count, variant, issued_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.token,
        record.userId,
        record.difficulty,
        record.roundCount,
        record.variant ?? null,
        record.issuedAt
      );
  }

  async findSpToken(token: string): Promise<SpTokenRecord | undefined> {
    const row = this.db
      .prepare(`SELECT token, user_id, difficulty, round_count, variant, issued_at FROM sp_reward_tokens WHERE token = ?`)
      .get(token) as unknown as SpTokenRow | undefined;
    return row === undefined ? undefined : toSpTokenRecord(row);
  }

  async takeSpToken(token: string, userId: string): Promise<SpTokenRecord | undefined> {
    const row = this.db
      .prepare(
        `DELETE FROM sp_reward_tokens WHERE token = ? AND user_id = ?
         RETURNING token, user_id, difficulty, round_count, variant, issued_at`
      )
      .get(token, userId) as unknown as SpTokenRow | undefined;
    return row === undefined ? undefined : toSpTokenRecord(row);
  }

  async listSpTokens(userId: string): Promise<readonly SpTokenRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT token, user_id, difficulty, round_count, variant, issued_at FROM sp_reward_tokens
          WHERE user_id = ? ORDER BY issued_at, token`
      )
      .all(userId) as unknown as SpTokenRow[];
    return rows.map(toSpTokenRecord);
  }

  async deleteSpTokensIssuedUpTo(cutoff: number): Promise<void> {
    this.db.prepare(`DELETE FROM sp_reward_tokens WHERE issued_at <= ?`).run(cutoff);
  }

  async listAppliedReleases(): Promise<readonly AppliedRelease[]> {
    const rows = this.db.prepare(`SELECT version, applied_at, applied_with FROM applied_releases`).all() as unknown as {
      readonly version: string;
      readonly applied_at: number;
      readonly applied_with: string | null;
    }[];
    return rows.map((row) => ({ version: row.version, appliedAt: row.applied_at, appliedWith: row.applied_with }));
  }

  async recordAppliedReleases(releases: readonly AppliedRelease[]): Promise<void> {
    // One statement for all, so all or none.
    this.db
      .prepare(
        `INSERT OR IGNORE INTO applied_releases (version, applied_at, applied_with)
         SELECT value ->> 'version', value ->> 'appliedAt', value ->> 'appliedWith' FROM json_each(?)`
      )
      .run(JSON.stringify(releases));
  }

  async getReleaseNoteTranslations(lang: string, versions: readonly string[]): Promise<readonly ReleaseNoteTranslation[]> {
    const rows = this.db
      .prepare(
        `SELECT version, lang, source_hash, sections FROM release_note_translations
          WHERE lang = ? AND version IN (SELECT value FROM json_each(?))`
      )
      .all(lang, JSON.stringify(versions)) as unknown as {
      readonly version: string;
      readonly lang: string;
      readonly source_hash: string;
      readonly sections: string;
    }[];
    return rows.map((row) => ({
      version: row.version,
      lang: row.lang,
      sourceHash: row.source_hash,
      sections: JSON.parse(row.sections) as ReleaseNoteTranslation["sections"]
    }));
  }

  async putReleaseNoteTranslation(translation: ReleaseNoteTranslation): Promise<void> {
    this.db
      .prepare(`INSERT OR REPLACE INTO release_note_translations (version, lang, source_hash, sections) VALUES (?, ?, ?, ?)`)
      .run(translation.version, translation.lang, translation.sourceHash, JSON.stringify(translation.sections));
  }

  async getLastSeenRelease(userId: string): Promise<string | null> {
    return this.readLastSeenRelease(userId);
  }

  async raiseLastSeenRelease(userId: string, version: string): Promise<void> {
    // SQLite has nothing to split a version with. No `await` in between, so nobody else writes in between.
    const seen = this.readLastSeenRelease(userId);
    if (seen === null || update.compareVersions(seen, version) < 0) {
      this.db.prepare(`UPDATE users SET last_seen_release = ? WHERE id = ?`).run(version, userId);
    }
  }

  private readLastSeenRelease(userId: string): string | null {
    const row = this.db.prepare(`SELECT last_seen_release FROM users WHERE id = ?`).get(userId) as
      | { readonly last_seen_release: string | null }
      | undefined;
    return row?.last_seen_release ?? null;
  }

  async getLoadout(userId: string): Promise<unknown> {
    const row = this.db.prepare(`SELECT loadout FROM user_loadout WHERE user_id = ?`).get(userId) as
      | { readonly loadout: string }
      | undefined;
    return row && JSON.parse(row.loadout);
  }

  async putLoadout(userId: string, loadout: LoadoutChoice, now: number): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO user_loadout (user_id, loadout, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET loadout = excluded.loadout, updated_at = excluded.updated_at`
      )
      .run(userId, JSON.stringify(loadout), now);
  }

  async getProfileByKey(key: PublicKey): Promise<ProfileRecord | undefined> {
    return this.readProfile("public_key", key);
  }

  async getProfileOf(userId: string): Promise<ProfileRecord | undefined> {
    return this.readProfile("id", userId);
  }

  private readProfile(column: "id" | "public_key", value: string): ProfileRecord | undefined {
    const row = this.db.prepare(profileSql(column, "?")).get(value) as unknown as ProfileRow | undefined;
    return row && rowToProfile(row);
  }

  async isClubPatron(userId: string): Promise<boolean> {
    const row = this.db.prepare(clubPatronSql("?")).get(userId) as unknown as ClubPatronRow;
    return Boolean(row.patron);
  }

  async putProfileChoice(userId: string, choice: ProfileChoice): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO user_profile (user_id, public_stats, showcase) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET public_stats = excluded.public_stats, showcase = excluded.showcase`
      )
      .run(userId, Number(choice.publicStats), choice.showcase && JSON.stringify(choice.showcase));
  }

  async getReviewMatch(matchId: string): Promise<ReviewMatchRecord | undefined> {
    const row = this.db.prepare(reviewMatchSql("?")).get(matchId) as unknown as ReviewMatchRow | undefined;
    return row && rowToReviewMatch(row);
  }

  async getReviewEvents(matchId: string): Promise<readonly unknown[]> {
    const rows = this.db.prepare(reviewEventsSql("?")).all(matchId) as unknown as ReviewEventRow[];
    return rows.map((row) => row.event_json);
  }

  async getReviewEyes(matchId: string): Promise<readonly KeptOpening[]> {
    return (this.db.prepare(reviewEyesSql("?")).all(matchId) as unknown as ReviewEyeRow[]).map(rowToOpening);
  }

  async listRecentReviews(userId: string, limit: number): Promise<readonly ReviewSummary[]> {
    const rows = this.db.prepare(recentReviewsSql("?", "?")).all(userId, limit) as unknown as RecentReviewRow[];
    return rows.map(rowToReviewSummary);
  }

  async releaseEntryHold(entryId: string): Promise<void> {
    this.db.prepare(`DELETE FROM mp_entry_holds WHERE entry_id = ?`).run(entryId);
  }

  async releaseRoomEntryHolds(roomId: string): Promise<void> {
    this.db.prepare(`DELETE FROM mp_entry_holds WHERE room_id = ?`).run(roomId);
  }

  async listEntryHolds(): Promise<readonly EntryHold[]> {
    const rows = this.db
      .prepare(
        `SELECT entry_id, user_id, room_id, fee, created_at
           FROM mp_entry_holds ORDER BY created_at, entry_id`
      )
      .all() as unknown as EntryHoldRow[];
    return rows.map(toEntryHold);
  }

  async getUserStats(userId: string): Promise<UserStatsRecord | undefined> {
    const row = this.db
      .prepare(
        `SELECT user_id, games_played, wins, losses, updated_at
           FROM user_stats WHERE user_id = ?`
      )
      .get(userId) as UserStatsRow | undefined;
    if (!row) {
      return undefined;
    }
    return {
      userId: row.user_id,
      gamesPlayed: Number(row.games_played),
      wins: Number(row.wins),
      losses: Number(row.losses),
      updatedAt: Number(row.updated_at)
    };
  }

  async recordGameResult(record: GameResultRecord): Promise<boolean> {
    assertValidGameResult(record);
    return this.inTransaction(() => {
      const isNew = this.insertGameResult(record);
      if (isNew) this.addBids(record);
      return isNew;
    });
  }

  private addBids(record: GameResultRecord): void {
    const add = this.db.prepare(
      `INSERT INTO player_bid_stats (user_id, mode, bid, played, made, rated_played, rated_made) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, mode, bid) DO UPDATE SET
         played       = player_bid_stats.played + excluded.played,
         made         = player_bid_stats.made + excluded.made,
         rated_played = player_bid_stats.rated_played + excluded.rated_played,
         rated_made   = player_bid_stats.rated_made + excluded.rated_made`
    );
    for (const { bid, played, made } of countBids(record.rounds ?? [])) {
      add.run(record.userId, record.mode, bid, played, made, record.rated ? played : 0, record.rated ? made : 0);
    }
  }

  /** `false`: the game is already recorded. */
  private insertGameResult(record: GameResultRecord): boolean {
    const inserted = this.db
      .prepare(
        `INSERT OR IGNORE INTO player_game_results
           (id, user_id, mode, difficulty, placement, round_count,
            bid_met, bid_exceeded, bid_missed, completed_at, duration_ms, variant, away)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.userId,
        record.mode,
        record.difficulty ?? null,
        record.placement,
        record.roundCount,
        record.bidMet,
        record.bidExceeded,
        record.bidMissed,
        record.completedAt,
        record.durationMs ?? null,
        record.variant ?? null,
        record.away ?? null
      );
    return Number(inserted.changes) > 0;
  }

  async countSpWinsSince(
    userId: string,
    difficulty: GameDifficulty,
    sinceMs: number,
    untilMs: number,
    minDurationMs: number,
    minRounds: number
  ): Promise<number> {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS wins
           FROM player_game_results
          WHERE user_id = ? AND mode = 'sp' AND difficulty = ? AND placement <= 2
            AND completed_at >= ? AND completed_at < ?
            AND duration_ms IS NOT NULL AND duration_ms >= ?
            AND round_count >= ?`
      )
      .get(userId, difficulty, sinceMs, untilMs, minDurationMs, minRounds) as {
      wins: number | bigint;
    };
    return Number(row.wins);
  }

  async countMpFinishedSince(userId: string, sinceMs: number, untilMs: number): Promise<number> {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS games
           FROM player_game_results
          WHERE user_id = ? AND mode = 'mp'
            AND completed_at >= ? AND completed_at < ?`
      )
      .get(userId, sinceMs, untilMs) as { games: number | bigint };
    return Number(row.games);
  }

  async countSpTaskWins(
    userId: string,
    difficulty: GameDifficulty,
    variant: SpVariant | null,
    exactRounds: number,
    sinceMs: number,
    untilMs: number,
    minDurationMs: number,
    placementMax: number
  ): Promise<number> {
    // `variant IS NULL` un `variant = ?` NAV apvienojami vienā `=` izteiksmē (NULL nav salīdzināms),
    // tāpēc SQL zars atšķiras: standard (null) → `variant IS NULL`; speciālā → `variant = ?`.
    const variantClause = variant === null ? "variant IS NULL" : "variant = ?";
    const stmt = this.db.prepare(
      `SELECT COUNT(*) AS wins
         FROM player_game_results
        WHERE user_id = ? AND mode = 'sp' AND difficulty = ? AND placement <= ?
          AND round_count = ?
          AND completed_at >= ? AND completed_at < ?
          AND duration_ms IS NOT NULL AND duration_ms >= ?
          AND ${variantClause}`
    );
    const params =
      variant === null
        ? [userId, difficulty, placementMax, exactRounds, sinceMs, untilMs, minDurationMs]
        : [userId, difficulty, placementMax, exactRounds, sinceMs, untilMs, minDurationMs, variant];
    const row = stmt.get(...params) as { wins: number | bigint };
    return Number(row.wins);
  }

  async getPlayerGameStats(userId: string): Promise<readonly GameStatsAggregateRow[]> {
    const rows = this.db
      .prepare(
        `SELECT mode, difficulty, placement,
                id IN (${ratedGamesSql("?1")}) AS rated,
                COUNT(*)        AS games,
                SUM(bid_met)    AS bid_met,
                SUM(bid_exceeded) AS bid_exceeded,
                SUM(bid_missed) AS bid_missed
           FROM player_game_results
          WHERE user_id = ?1
          GROUP BY mode, difficulty, placement, rated`
      )
      .all(userId) as unknown as GameResultsAggRow[];
    return rows.map((row) => ({
      mode: row.mode as GameStatsAggregateRow["mode"],
      difficulty: (row.difficulty ?? null) as GameStatsAggregateRow["difficulty"],
      placement: Number(row.placement),
      rated: Boolean(row.rated),
      games: Number(row.games),
      bidMet: Number(row.bid_met),
      bidExceeded: Number(row.bid_exceeded),
      bidMissed: Number(row.bid_missed)
    }));
  }

  async getResultsByWeek(userId: string, firstWeek: number): Promise<readonly WeekResultsRow[]> {
    const rows = this.db.prepare(resultsByWeekSql("?")).all(userId, firstWeek) as unknown as WeekResultsDbRow[];
    return rows.map(rowToWeekResults);
  }

  async getBidStats(userId: string): Promise<readonly BidStatsRow[]> {
    const rows = this.db.prepare(bidStatsSql("?")).all(userId);
    return rows.map((row) => ({ ...row }) as unknown as BidStatsRow);
  }

  async getGameResultOwner(id: string): Promise<string | undefined> {
    const row = this.db
      .prepare(`SELECT user_id FROM player_game_results WHERE id = ?`)
      .get(id) as { user_id: string } | undefined;
    return row?.user_id;
  }

  async countFinishedGames(userId: string, from: number, to: number): Promise<number> {
    const row = this.db.prepare(countFinishedGamesSql("?")).get(userId, from, to) as { games: number };
    return row.games;
  }

  async listPlayedDays(userId: string, from: number): Promise<readonly string[]> {
    const rows = this.db.prepare(playedDaysSql("?")).all(userId, from) as unknown as { day: number }[];
    return rows.map(rowToPlayedDay);
  }

  async countServerGames(userId: string): Promise<number> {
    const row = this.db.prepare(countServerGamesSql("?")).get(userId) as { games: number };
    return row.games;
  }

  async startSoloGame(game: NewSoloGame, now: number): Promise<void> {
    this.inTransaction(() => {
      this.db.prepare(removeOpenSoloGamesSql("?")).run(...removalOf(game, now));
      this.db.prepare(addSoloGameSql("?")).run(...columnsOf(game, now));
    });
  }

  async findSoloGame(userId: string, id: string): Promise<SoloGame | undefined> {
    const row = this.db.prepare(findSoloGameSql("?")).get(userId, id);
    return row && rowToSoloGame(row as unknown as SoloGameRow);
  }

  async finishSoloGame(userId: string, id: string, place: number, now: number): Promise<SoloGame | undefined> {
    this.db.prepare(finishSoloGameSql("?")).run(userId, id, place, now);
    return this.findSoloGame(userId, id);
  }

  async ensurePyramidDay(day: PyramidDayRecord): Promise<PyramidDayRecord> {
    this.db.prepare(addPyramidDaySql("?")).run(...dayColumns(day));
    return (await this.findPyramidDay(day.day))!;
  }

  async findPyramidDay(day: string): Promise<PyramidDayRecord | undefined> {
    const row = this.db.prepare(findPyramidDaySql("?")).get(day);
    return row && rowToPyramidDay(row as unknown as PyramidDayRow);
  }

  async openPyramidRun(userId: string, day: string, now: number): Promise<PyramidRun> {
    return rowToPyramidRun(this.db.prepare(openPyramidRunSql("?")).get(userId, day, now) as unknown as PyramidRunRow);
  }

  async findPyramidRun(userId: string, day: string): Promise<PyramidRun | undefined> {
    return this.pyramidRun(userId, day);
  }

  private pyramidRun(userId: string, day: string): PyramidRun | undefined {
    const row = this.db.prepare(findPyramidRunSql("?")).get(userId, day);
    return row && rowToPyramidRun(row as unknown as PyramidRunRow);
  }

  async settlePyramidRun(settlement: PyramidSettlement): Promise<SettledPyramidRun | undefined> {
    return this.inTransaction(
      () => {
        const paid = this.applyLedgerRow(clearingEntry(settlement));
        this.db.prepare(clearPyramidRunSql("?")).run(...resultColumns(settlement));
        return settledRun(this.pyramidRun(settlement.userId, settlement.day), paid);
      },
      (settled) => settled !== undefined
    );
  }

  async listPyramidTop(day: string, limit: number): Promise<readonly PyramidListEntry[]> {
    const rows = this.db.prepare(pyramidTopSql("?")).all(day, limit) as unknown as PyramidPlaceRow[];
    return rows.flatMap((row) => {
      const publicKey = this.publicKeyOf(row.user_id, row.public_key);
      return publicKey === undefined ? [] : [rowToPyramidEntry(row, publicKey)];
    });
  }

  async pyramidPlace(userId: string, day: string): Promise<number | undefined> {
    const row = this.db.prepare(pyramidPlaceSql("?")).get(day, userId) as Pick<PyramidPlaceRow, "place"> | undefined;
    return row && Number(row.place);
  }

  async settleWheelSpin(spin: DrawnWheelSpin, now: number): Promise<SettledWheelSpin> {
    return this.inTransaction(() => {
      const kept = this.db.prepare(keepWheelSpinSql("?")).get(...spinColumns(spin, now));
      const stored = rowToWheelSpin(kept as unknown as WheelSpinRow);
      return settledSpin(stored, this.applyLedgerRow(prizeEntry(spin, stored, now)));
    });
  }

  async findWheelSpin(userId: string, ref: string): Promise<WheelSpin | undefined> {
    const row = this.db.prepare(findWheelSpinSql("?")).get(userId, ref);
    return row && rowToWheelSpin(row as unknown as WheelSpinRow);
  }

  async listWheelSpins(userId: string, day: string): Promise<readonly WheelSpin[]> {
    const rows = this.db.prepare(listWheelSpinsSql("?")).all(userId, day) as unknown as WheelSpinRow[];
    return rows.map(rowToWheelSpin);
  }

  async wheelDays(userId: string): Promise<number> {
    return this.countOfWheel(wheelDaysSql("?"), userId);
  }

  async goldenSpinsUsed(userId: string): Promise<number> {
    return this.countOfWheel(goldenSpinsUsedSql("?"), userId);
  }

  private countOfWheel(sql: string, userId: string): number {
    return Number((this.db.prepare(sql).get(userId) as unknown as WheelCountRow).total);
  }

  async getLeaderboard(limit: number, minGames: number): Promise<readonly LeaderboardEntryRecord[]> {
    // CTE: vispirms aprēķina `win_rate` (REAL), tad ranžē (nedrīkst lietot SELECT
    // aliasu ORDER BY iekšā ROW_NUMBER). LEFT JOIN preferences + COALESCE → veci
    // konti bez valodas rindas nav jābackfillo.
    const rows = this.db
      .prepare(
        `${SQLITE_LEADERBOARD_CTE}
         SELECT ${LEADERBOARD_RANK_EXPR} AS leaderboard_rank, ${LEADERBOARD_COLUMNS}
         FROM eligible
         ORDER BY leaderboard_rank
         LIMIT ?`
      )
      .all(minGames, limit) as unknown as LeaderboardRow[];
    return rows.map((row) => this.toLeaderboardEntry(row)).filter((entry) => entry !== undefined);
  }

  async getUserRank(userId: string, minGames: number): Promise<LeaderboardEntryRecord | null> {
    // Ranžē VISU kvalificēto kopu (globālā vieta), tikai pēc tam filtrē lietotāju.
    const row = this.db
      .prepare(
        `${SQLITE_LEADERBOARD_CTE},
         ranked AS (
           SELECT ${LEADERBOARD_RANK_EXPR} AS leaderboard_rank, ${LEADERBOARD_COLUMNS}
           FROM eligible
         )
         SELECT * FROM ranked WHERE user_id = ?`
      )
      .get(minGames, userId) as LeaderboardRow | undefined;
    return this.toLeaderboardEntry(row) ?? null;
  }

  async getRankedSnapshot(minGames: number): Promise<readonly RankSnapshotRecord[]> {
    const rows = this.db
      .prepare(
        `${SQLITE_LEADERBOARD_CTE}
         SELECT ${LEADERBOARD_RANK_EXPR} AS leaderboard_rank, user_id
         FROM eligible
         ORDER BY leaderboard_rank`
      )
      .all(minGames) as Array<{ readonly leaderboard_rank: number | bigint; readonly user_id: string }>;
    return rows.map((row) => ({ userId: row.user_id, rank: Number(row.leaderboard_rank) }));
  }

  async setUserLanguage(
    userId: string,
    language: AccountLanguage,
    updatedAt: number
  ): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO user_preferences (user_id, language, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           language   = excluded.language,
           updated_at = excluded.updated_at`
      )
      .run(userId, language, updatedAt);
  }

  async getUserLanguage(userId: string): Promise<AccountLanguage | undefined> {
    const row = this.db
      .prepare(`SELECT language FROM user_preferences WHERE user_id = ?`)
      .get(userId) as { readonly language: AccountLanguage } | undefined;
    return row?.language;
  }

  // --- AdminStore: spēlētāju lasīšana (Fāze 1) ---

  async searchPlayers(
    query: string | undefined,
    limit: number,
    offset: number
  ): Promise<readonly AdminPlayerRow[]> {
    const lim = clampLimit(limit);
    const off = Math.max(0, Math.trunc(offset));
    // Pēdējā VEIKSMĪGĀ pieslēgšanās (apakšvaicājums). ORDER BY lieto output aliasu kā ATSEVIŠĶU
    // terminu ar `DESC NULLS LAST` (nekad-pieslēgušies beigās) — validi UN identiski SQLite+PG.
    // (NElietot `last_login_at IS NULL` — PG nepieņem aliasu izteiksmes iekšienē; SQLite gan.)
    const base =
      `SELECT u.id, u.username, u.email, u.avatar, u.created_at,
              (${lastLoginSql("u.id")}) AS last_login_at
         FROM users u`;
    const order = `ORDER BY last_login_at DESC NULLS LAST, u.created_at DESC`;
    const trimmed = query?.trim();
    let rows: AdminPlayerSearchRow[];
    if (trimmed === undefined || trimmed === "") {
      rows = this.db.prepare(`${base} ${order} LIMIT ? OFFSET ?`).all(lim, off) as unknown as AdminPlayerSearchRow[];
    } else {
      const like = `%${escapeLike(trimmed.toLowerCase())}%`;
      rows = this.db
        .prepare(
          `${base}
            WHERE u.id = ?
               OR u.username_norm LIKE ? ESCAPE '\\'
               OR (u.email_norm IS NOT NULL AND u.email_norm LIKE ? ESCAPE '\\')
            ${order} LIMIT ? OFFSET ?`
        )
        .all(trimmed, like, like, lim, off) as unknown as AdminPlayerSearchRow[];
    }
    return rows.map(rowToAdminPlayer);
  }

  async getPlayerLastLogin(userId: string): Promise<number | undefined> {
    const row = this.db.prepare(lastLoginSql("?")).get(userId) as unknown as LastLoginRow;
    return lastLoginOf(row);
  }

  async getPlayerLoginHistory(
    userId: string,
    limit: number,
    offset: number
  ): Promise<readonly LoginAttemptView[]> {
    const rows = this.db
      .prepare(
        `SELECT id, ip, user_agent, source, success, created_at
           FROM login_attempts WHERE user_id = ?
          ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(userId, clampLimit(limit), Math.max(0, Math.trunc(offset))) as unknown as LoginAttemptRow[];
    return rows.map(rowToLoginAttempt);
  }

  async countPlayerLoginAttempts(userId: string): Promise<LoginAttemptCounts> {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed
           FROM login_attempts WHERE user_id = ?`
      )
      .get(userId) as { total: number | bigint; failed: number | bigint | null } | undefined;
    return { total: Number(row?.total ?? 0), failed: Number(row?.failed ?? 0) };
  }

  // --- AdminStore (admin-panel-plan.md, Fāze 0) ---

  async createAdminSession(record: AdminSessionRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO admin_sessions
           (token_hash, created_at, last_used_at, expires_at, revoked_at, ip, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.tokenHash,
        record.createdAt,
        record.lastUsedAt,
        record.expiresAt,
        record.revokedAt ?? null,
        record.ip ?? null,
        record.userAgent ?? null
      );
  }

  async getAdminSession(tokenHash: string): Promise<AdminSessionRecord | undefined> {
    const row = this.db
      .prepare(
        `SELECT token_hash, created_at, last_used_at, expires_at, revoked_at, ip, user_agent
           FROM admin_sessions WHERE token_hash = ?`
      )
      .get(tokenHash) as AdminSessionRow | undefined;
    return row ? rowToAdminSession(row) : undefined;
  }

  async touchAdminSession(tokenHash: string, lastUsedAt: number, expiresAt: number): Promise<boolean> {
    const touched = this.db
      .prepare(
        `UPDATE admin_sessions SET last_used_at = ?, expires_at = ?
          WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`
      )
      .run(lastUsedAt, expiresAt, tokenHash, lastUsedAt);
    return Number(touched.changes) === 1;
  }

  async revokeAdminSession(tokenHash: string, revokedAt: number): Promise<void> {
    this.db
      .prepare(`UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ?`)
      .run(revokedAt, tokenHash);
  }

  async deleteExpiredAdminSessions(now: number): Promise<void> {
    this.db.prepare(`DELETE FROM admin_sessions WHERE expires_at <= ?`).run(now);
  }

  async createAdminLoginCode(record: AdminLoginCodeRecord): Promise<void> {
    // Singleton rinda (viens aktīvs izaicinājums): atomisks upsert aizvieto iepriekšējo
    // kodu un atiestata attempts/consumed_at. Viena statement → nav race ar paralēlu login.
    this.db
      .prepare(
        `INSERT INTO admin_login_codes (id, code_hash, created_at, expires_at, attempts, consumed_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           code_hash   = excluded.code_hash,
           created_at  = excluded.created_at,
           expires_at  = excluded.expires_at,
           attempts    = excluded.attempts,
           consumed_at = excluded.consumed_at`
      )
      .run(
        ADMIN_LOGIN_CODE_ID,
        record.codeHash,
        record.createdAt,
        record.expiresAt,
        record.attempts,
        record.consumedAt ?? null
      );
  }

  async consumeAdminLoginCode(
    submittedCodeHash: string,
    now: number,
    maxAttempts: number
  ): Promise<AdminLoginCodeConsumeResult> {
    // node:sqlite ir sinhrons → transakcija serializē read-modify-write (bez interleaving).
    this.db.exec("BEGIN");
    try {
      const row = this.db
        .prepare(
          `SELECT code_hash, expires_at, attempts FROM admin_login_codes
            WHERE id = ? AND consumed_at IS NULL`
        )
        .get(ADMIN_LOGIN_CODE_ID) as
        | { code_hash: string; expires_at: number; attempts: number }
        | undefined;
      if (!row) {
        this.db.exec("COMMIT");
        return { status: "no_code" };
      }
      const consume = (): void => {
        this.db.prepare(`UPDATE admin_login_codes SET consumed_at = ? WHERE id = ?`).run(now, ADMIN_LOGIN_CODE_ID);
      };
      if (Number(row.expires_at) <= now) {
        consume();
        this.db.exec("COMMIT");
        return { status: "expired" };
      }
      const attempts = Number(row.attempts) + 1;
      if (attempts > maxAttempts) {
        consume();
        this.db.exec("COMMIT");
        return { status: "locked" };
      }
      if (timingSafeEqualHex(row.code_hash, submittedCodeHash)) {
        consume();
        this.db.exec("COMMIT");
        return { status: "ok" };
      }
      this.db.prepare(`UPDATE admin_login_codes SET attempts = ? WHERE id = ?`).run(attempts, ADMIN_LOGIN_CODE_ID);
      this.db.exec("COMMIT");
      return { status: "invalid" };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async deleteExpiredAdminLoginCodes(now: number): Promise<void> {
    this.db.prepare(`DELETE FROM admin_login_codes WHERE expires_at <= ?`).run(now);
  }

  async appendAdminAudit(entry: AdminAuditEntry): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO admin_audit_log
           (id, action, target_type, target_id, summary, diff_json, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.summary,
        entry.diff === undefined ? null : JSON.stringify(entry.diff),
        entry.ip ?? null,
        entry.createdAt
      );
  }

  async listAdminAudit(limit: number, offset: number): Promise<readonly AdminAuditListEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.action, a.target_type, a.target_id, a.summary, a.diff_json, a.ip, a.created_at, u.username AS target_name
           FROM admin_audit_log a LEFT JOIN users u ON a.target_type = 'player' AND u.id = a.target_id
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT ? OFFSET ?`
      )
      .all(clampLimit(limit), Math.max(0, Math.trunc(offset))) as unknown as AdminAuditRow[];
    return rows.map(rowToAdminAudit);
  }

  async appendLoginAttempt(record: LoginAttemptRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO login_attempts
           (id, user_id, username_tried, ip, user_agent, source, success, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.userId ?? null,
        record.usernameTried,
        record.ip ?? null,
        record.userAgent ?? null,
        record.source,
        record.success ? 1 : 0,
        record.createdAt
      );
  }

  async createBan(record: BanRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO bans
           (id, user_id, ip, reason, kind, duration_label, expires_at, created_at, revoked_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.userId ?? null,
        record.ip ?? null,
        record.reason,
        record.kind,
        record.durationLabel,
        record.expiresAt ?? null,
        record.createdAt,
        record.revokedAt ?? null,
        record.createdBy
      );
  }

  async listBans(limit: number, offset: number): Promise<readonly BanListEntry[]> {
    const rows = this.db
      .prepare(`SELECT b.*, u.username FROM (${BAN_SELECT}) b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC, b.id DESC LIMIT ? OFFSET ?`)
      .all(limit, offset) as unknown as BanRow[];
    return rows.map(rowToBan);
  }

  async getBanById(id: string): Promise<BanRecord | undefined> {
    const row = this.db.prepare(`${BAN_SELECT} WHERE id = ?`).get(id) as BanRow | undefined;
    return row ? rowToBan(row) : undefined;
  }

  async revokeBan(id: string, now: number): Promise<boolean> {
    // Atsauc TIKAI, ja šobrīd AKTĪVS (nav atsaukts UN nav beidzies) — idempotents pret dubultu
    // revoke; jau-beidzies temporary bans → `false` (`not_active`, atbilst servisa semantikai).
    const result = this.db
      .prepare(
        `UPDATE bans SET revoked_at = ?
           WHERE id = ? AND revoked_at IS NULL AND (kind = 'permanent' OR expires_at > ?)`
      )
      .run(now, id, now);
    return Number(result.changes) > 0;
  }

  async findActiveUserBan(userId: string, now: number): Promise<BanRecord | undefined> {
    const row = this.db
      .prepare(`${BAN_SELECT} WHERE user_id = ? AND ${BAN_ACTIVE_CLAUSE} ORDER BY created_at DESC LIMIT 1`)
      .get(userId, now) as BanRow | undefined;
    return row ? rowToBan(row) : undefined;
  }

  async findActiveIpBan(ip: string, now: number): Promise<BanRecord | undefined> {
    const rows = this.db
      .prepare(`${BAN_SELECT} WHERE ip IS NOT NULL AND ${BAN_ACTIVE_CLAUSE} ORDER BY created_at DESC`)
      .all(now) as unknown as BanRow[];
    return rows.map(rowToBan).find((ban) => ban.ip === ip);
  }

  async addBlockedWord(word: string, now: number): Promise<void> {
    this.db
      .prepare(`INSERT OR IGNORE INTO chat_blocked_words (word, created_at) VALUES (?, ?)`)
      .run(word, now);
  }

  async removeBlockedWord(word: string): Promise<void> {
    this.db.prepare(`DELETE FROM chat_blocked_words WHERE word = ?`).run(word);
  }

  async listBlockedWords(): Promise<readonly string[]> {
    const rows = this.db
      .prepare(`SELECT word FROM chat_blocked_words ORDER BY word ASC`)
      .all() as Array<{ readonly word: string }>;
    return rows.map((r) => r.word);
  }

  // --- Analītika (Fāze 4A) ---

  private scalar(sql: string, ...params: Array<string | number>): number {
    const row = this.db.prepare(sql).get(...params) as { readonly v: number | bigint } | undefined;
    return row ? Number(row.v) : 0;
  }

  async countUsers(): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM users`);
  }

  async countNewUsers(sinceMs: number): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM users WHERE created_at >= ?`, sinceMs);
  }

  async countActiveUsers(sinceMs: number): Promise<number> {
    return this.scalar(
      `SELECT COUNT(DISTINCT user_id) AS v FROM login_attempts
         WHERE success = 1 AND user_id IS NOT NULL AND created_at >= ?`,
      sinceMs
    );
  }

  async countMatches(): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM matches`);
  }

  async sumCoins(): Promise<AllCoins> {
    return rowToAllCoins(this.db.prepare(allCoinsSql).get() as unknown as AllCoins);
  }

  async countActiveBans(now: number): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM bans WHERE ${BAN_ACTIVE_CLAUSE}`, now);
  }

  private dailyCounts(sql: string, sinceMs: number): readonly DailyCount[] {
    const rows = this.db.prepare(sql).all(sinceMs) as Array<{
      readonly day: number | bigint;
      readonly c: number | bigint;
    }>;
    return rows.map((r) => ({ day: Number(r.day), count: Number(r.c) }));
  }

  async dailyRegistrations(sinceMs: number): Promise<readonly DailyCount[]> {
    return this.dailyCounts(
      `SELECT created_at / 86400000 AS day, COUNT(*) AS c FROM users
         WHERE created_at >= ? GROUP BY day ORDER BY day ASC`,
      sinceMs
    );
  }

  async dailyLogins(sinceMs: number): Promise<readonly DailyCount[]> {
    return this.dailyCounts(dailyLoginsSql("?"), sinceMs);
  }

  // --- Visits ---

  async countVisit(count: VisitCount): Promise<void> {
    this.db.prepare(countVisitSql("?")).run(...visitColumns(count));
  }

  async visitsBy(dimension: VisitDimension, { sinceDay, without }: VisitWindow): Promise<readonly VisitGroup[]> {
    const rows = this.db.prepare(visitsBySql(dimension, "?")).all(sinceDay, without) as unknown as VisitGroupRow[];
    return rows.map(rowToVisitGroup);
  }

  async visitGames({ sinceDay, without }: VisitWindow): Promise<readonly GameCount[]> {
    const rows = this.db.prepare(visitGamesSql("?")).all(sinceDay, without) as unknown as GameCountRow[];
    return rows.map(rowToGameCount);
  }

  async coinFlows(sinceMs: number): Promise<readonly CoinFlow[]> {
    const rows = this.db.prepare(coinFlowsSql("?1")).all(sinceMs) as unknown as CoinFlowRow[];
    return rows.map(rowToCoinFlow);
  }

  // --- Segmenti (Fāze 4A.2) ---

  async listNewPlayers(sinceMs: number, limit: number): Promise<readonly SegmentPlayer[]> {
    const rows = this.db
      .prepare(
        `SELECT id, username, created_at FROM users
           WHERE created_at >= ? ORDER BY created_at DESC LIMIT ?`
      )
      .all(sinceMs, clampLimit(limit)) as unknown as SegmentPlayerRow[];
    return rows.map(rowToSegmentPlayer);
  }

  async listInactivePlayers(beforeMs: number, limit: number): Promise<readonly SegmentPlayer[]> {
    const rows = this.db
      .prepare(
        `SELECT id, username, created_at FROM users u
           WHERE NOT EXISTS (
             SELECT 1 FROM login_attempts la
              WHERE la.user_id = u.id AND la.success = 1 AND la.created_at >= ?
           )
           ORDER BY created_at ASC LIMIT ?`
      )
      .all(beforeMs, clampLimit(limit)) as unknown as SegmentPlayerRow[];
    return rows.map(rowToSegmentPlayer);
  }

  async listSuspiciousPlayers(
    sinceMs: number,
    minFailed: number,
    limit: number
  ): Promise<readonly SuspiciousPlayer[]> {
    const rows = this.db
      .prepare(
        `SELECT u.id, u.username, COUNT(*) AS failed
           FROM login_attempts la JOIN users u ON u.id = la.user_id
          WHERE la.success = 0 AND la.created_at >= ?
          GROUP BY u.id HAVING COUNT(*) >= ?
          ORDER BY failed DESC LIMIT ?`
      )
      .all(sinceMs, minFailed, clampLimit(limit)) as Array<{
      readonly id: string;
      readonly username: string;
      readonly failed: number | bigint;
    }>;
    return rows.map((r) => ({ id: r.id, username: r.username, failedAttempts: Number(r.failed) }));
  }

  async successfulLoginUserIps(sinceMs: number, limit: number): Promise<readonly LoginUserIp[]> {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT user_id, ip FROM login_attempts
           WHERE success = 1 AND user_id IS NOT NULL AND ip IS NOT NULL AND created_at >= ?
           ORDER BY user_id, ip LIMIT ?`
      )
      .all(sinceMs, clampGeoLimit(limit)) as unknown as Array<{ user_id: string; ip: string }>;
    return rows.map((r) => ({ userId: r.user_id, ip: r.ip }));
  }

  async successfulLoginUserAgents(sinceMs: number, limit: number): Promise<readonly LoginUserAgent[]> {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT user_id, user_agent FROM login_attempts
           WHERE success = 1 AND user_id IS NOT NULL AND created_at >= ?
           ORDER BY user_id, user_agent LIMIT ?`
      )
      .all(sinceMs, clampGeoLimit(limit)) as unknown as Array<{
      user_id: string;
      user_agent: string | null;
    }>;
    return rows.map((r) => ({ userId: r.user_id, userAgent: r.user_agent ?? undefined }));
  }

  // --- Eksports (Fāze 4B.2; pilns, bez limita) ---

  async exportUserLedger(userId: string): Promise<readonly LedgerEntryView[]> {
    const rows = this.db
      .prepare(
        `SELECT id, delta, reason, ref, created_at FROM coin_ledger
           WHERE user_id = ? ORDER BY created_at DESC`
      )
      .all(userId) as Array<{
      readonly id: string;
      readonly delta: number | bigint;
      readonly reason: string;
      readonly ref: string;
      readonly created_at: number | bigint;
    }>;
    return rows.map((r) => ({
      id: r.id,
      delta: Number(r.delta),
      reason: r.reason,
      ref: r.ref,
      createdAt: Number(r.created_at)
    }));
  }

  async exportUserLoginHistory(userId: string): Promise<readonly LoginAttemptView[]> {
    const rows = this.db
      .prepare(
        `SELECT id, ip, user_agent, source, success, created_at FROM login_attempts
           WHERE user_id = ? ORDER BY created_at DESC`
      )
      .all(userId) as unknown as LoginAttemptRow[];
    return rows.map(rowToLoginAttempt);
  }

  async exportUserBans(userId: string): Promise<readonly BanRecord[]> {
    const rows = this.db
      .prepare(`${BAN_SELECT} WHERE user_id = ? ORDER BY created_at DESC`)
      .all(userId) as unknown as BanRow[];
    return rows.map(rowToBan);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

interface MatchRow {
  readonly match_id: string;
  readonly seed: string;
  readonly number_of_rounds: number;
  readonly players_json: string;
  readonly started_at: number;
  readonly lightning_seats?: string | null;
  readonly eye_teams?: string | null;
}

interface MatchSummaryRow extends MatchRow {
  readonly finished_at: number | null;
  readonly winner_player_id: string | null;
  readonly event_count: number;
}

interface EventRow {
  readonly seq: number;
  readonly event_json: string;
}

interface PlayerStatsRow {
  readonly player_id: string;
  readonly games_played: number;
  readonly games_won: number;
  readonly updated_at: number;
}

interface ChatRow {
  readonly id: string;
  readonly author_display_id: string;
  readonly text: string;
  readonly server_now: number;
}

function rowToMatchStarted(row: MatchRow): MatchStartedRecord {
  return {
    matchId: row.match_id,
    seed: row.seed,
    numberOfRounds: Number(row.number_of_rounds),
    players: JSON.parse(row.players_json) as MatchStartedRecord["players"],
    startedAt: Number(row.started_at),
    ...(row.lightning_seats ? { lightningSeats: JSON.parse(row.lightning_seats) as MatchStartedRecord["lightningSeats"] } : {}),
    ...(row.eye_teams ? { eyeTeams: JSON.parse(row.eye_teams) as MatchStartedRecord["eyeTeams"] } : {})
  };
}

/** Drošs LIMIT: vesels skaitlis 1..1000 (sargā pret nederīgu ievadi). */
function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.max(1, Math.min(1000, Math.floor(limit)));
}

/** Drošs LIMIT distinct-pāru geo segmentiem (lielāki griesti nekā saraksta `clampLimit`; D4). */
function clampGeoLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.max(1, Math.min(200_000, Math.floor(limit)));
}

const USER_SELECT = `SELECT id, username, username_norm, email, email_norm, password_hash, avatar, created_at, updated_at, public_key FROM users`;
/** One statement for both kinds of address: see `AuthStore.findAvatarPicture`. */
const AVATAR_PICTURE_SQL = `SELECT a.content_type, a.bytes FROM users u JOIN user_avatars a ON a.user_id = u.id WHERE u.id = ? OR u.public_key = ?`;
/** The small copy where it is of the picture there now, else that picture. One statement for both kinds of address, as above. */
const smallAvatarSql = (size: SmallAvatarSize): string => `SELECT a.user_id, a.content_type, a.updated_at, a.small_of = a.updated_at AS kept,
  CASE WHEN a.small_of = a.updated_at THEN a.bytes_${size} ELSE a.bytes END AS bytes
  FROM users u JOIN user_avatars a ON a.user_id = u.id WHERE u.id = ? OR u.public_key = ?`;

interface SmallAvatarRow {
  readonly user_id: string;
  readonly content_type: string;
  readonly updated_at: number;
  readonly kept: number | null;
  readonly bytes: Uint8Array;
}

interface UserRow {
  readonly id: string;
  readonly username: string;
  readonly username_norm: string;
  readonly email: string | null;
  readonly email_norm: string | null;
  readonly password_hash: string;
  readonly avatar: string;
  readonly created_at: number;
  readonly updated_at: number;
  readonly public_key: string | null;
}

interface AuthTokenRow {
  readonly token_hash: string;
  readonly user_id: string;
  readonly created_at: number;
  readonly last_used_at: number;
  readonly expires_at: number;
}

interface UserStatsRow {
  readonly user_id: string;
  readonly games_played: number;
  readonly wins: number;
  readonly losses: number;
  readonly updated_at: number;
}

/** Agregāta rinda no `player_game_results` GROUP BY (skaitļi var nākt kā bigint). */
interface GameResultsAggRow {
  readonly mode: string;
  readonly difficulty: string | null;
  readonly placement: number | bigint;
  readonly rated: number | bigint;
  readonly games: number | bigint;
  readonly bid_met: number | bigint;
  readonly bid_exceeded: number | bigint;
  readonly bid_missed: number | bigint;
}

/**
 * Leaderboard ranžēšanas kārtība (tie-break): win rate DESC, tad wins, games,
 * username, un kā pēdējais — STABILAIS `user_id` (deterministiska secība pie
 * pilnīga neizšķirta). Lietota gan `ROW_NUMBER` logā, gan visos 3 vaicājumos.
 */
const LEADERBOARD_ORDER =
  "win_rate DESC, wins DESC, games_played DESC, username ASC, user_id ASC";
const LEADERBOARD_RANK_EXPR = `ROW_NUMBER() OVER (ORDER BY ${LEADERBOARD_ORDER})`;
const LEADERBOARD_COLUMNS =
  "user_id, public_key, username, avatar, avatar_version, wins, losses, games_played, win_rate, language, updated_at";
/** `eligible` CTE (SQLite): win_rate kā REAL; tikai games_played >= ? (param 1). */
const SQLITE_LEADERBOARD_CTE = `WITH eligible AS (
  SELECT u.id AS user_id, u.public_key, u.username, u.avatar, u.updated_at AS avatar_version,
         us.wins, us.losses, us.games_played,
         (CAST(us.wins AS REAL) / us.games_played) AS win_rate,
         COALESCE(p.language, 'en') AS language,
         us.updated_at
  FROM user_stats us
  JOIN users u ON u.id = us.user_id
  LEFT JOIN user_preferences p ON p.user_id = u.id
  WHERE us.games_played >= ?
)`;

interface LeaderboardRow {
  readonly leaderboard_rank: number | bigint;
  readonly user_id: string;
  readonly public_key: string | null;
  readonly username: string;
  readonly avatar: string;
  readonly avatar_version: number | bigint;
  readonly wins: number;
  readonly losses: number;
  readonly games_played: number;
  readonly win_rate: number;
  readonly language: AccountLanguage;
  readonly updated_at: number | bigint;
}

function rowToLeaderboardEntry(row: LeaderboardRow, publicKey: PublicKey): LeaderboardEntryRecord {
  return {
    rank: Number(row.leaderboard_rank),
    userId: row.user_id,
    publicKey,
    username: row.username,
    avatar: publicAvatarKey(publicKey, row.avatar, Number(row.avatar_version)),
    wins: Number(row.wins),
    losses: Number(row.losses),
    gamesPlayed: Number(row.games_played),
    winRate: Number(row.win_rate),
    language: row.language,
    updatedAt: Number(row.updated_at)
  };
}

function rowToUser(row: UserRow, publicKey: PublicKey): StoredUser {
  return {
    id: row.id,
    publicKey,
    username: row.username,
    usernameNorm: row.username_norm,
    email: row.email ?? undefined,
    emailNorm: row.email_norm ?? undefined,
    passwordHash: row.password_hash,
    avatar: row.avatar,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  };
}

/** node:sqlite met UNIQUE pārkāpumu kā Error ar ziņu "UNIQUE constraint failed". */
function isSqliteUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/iu.test(error.message)
  );
}

interface AdminSessionRow {
  readonly token_hash: string;
  readonly created_at: number | bigint;
  readonly last_used_at: number | bigint;
  readonly expires_at: number | bigint;
  readonly revoked_at: number | bigint | null;
  readonly ip: string | null;
  readonly user_agent: string | null;
}

function rowToAdminSession(row: AdminSessionRow): AdminSessionRecord {
  return {
    tokenHash: row.token_hash,
    createdAt: Number(row.created_at),
    lastUsedAt: Number(row.last_used_at),
    expiresAt: Number(row.expires_at),
    revokedAt: row.revoked_at === null ? undefined : Number(row.revoked_at),
    ip: row.ip ?? undefined,
    userAgent: row.user_agent ?? undefined
  };
}

interface AdminAuditRow {
  readonly id: string;
  readonly action: string;
  readonly target_type: string | null;
  readonly target_id: string | null;
  readonly target_name: string | null;
  readonly summary: string;
  readonly diff_json: string | null;
  readonly ip: string | null;
  readonly created_at: number | bigint;
}

function rowToAdminAudit(row: AdminAuditRow): AdminAuditListEntry {
  return {
    id: row.id,
    action: row.action,
    targetType: row.target_type ?? undefined,
    targetId: row.target_id ?? undefined,
    targetName: row.target_name ?? undefined,
    summary: row.summary,
    diff: row.diff_json === null ? undefined : (JSON.parse(row.diff_json) as unknown),
    ip: row.ip ?? undefined,
    createdAt: Number(row.created_at)
  };
}

/** Bana kolonnu saraksts + aktīvuma klauzula (`?` = `now`). */
const BAN_SELECT = `SELECT id, user_id, ip, reason, kind, duration_label, expires_at,
  created_at, revoked_at, created_by FROM bans`;
const BAN_ACTIVE_CLAUSE = isActiveBan("?");

interface BanRow {
  readonly id: string;
  readonly user_id: string | null;
  /** Only in the list. */
  readonly username?: string | null;
  readonly ip: string | null;
  readonly reason: string;
  readonly kind: string;
  readonly duration_label: string;
  readonly expires_at: number | bigint | null;
  readonly created_at: number | bigint;
  readonly revoked_at: number | bigint | null;
  readonly created_by: string;
}

function rowToBan(row: BanRow): BanListEntry {
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    username: row.username ?? undefined,
    // Earlier releases kept it as it was typed.
    ip: row.ip === null ? undefined : inOneSpelling(row.ip),
    reason: row.reason,
    kind: row.kind as BanRecord["kind"],
    durationLabel: row.duration_label,
    expiresAt: row.expires_at === null ? undefined : Number(row.expires_at),
    createdAt: Number(row.created_at),
    revokedAt: row.revoked_at === null ? undefined : Number(row.revoked_at),
    createdBy: row.created_by
  };
}

interface AdminPlayerSearchRow extends LastLoginRow {
  readonly id: string;
  readonly username: string;
  readonly email: string | null;
  readonly avatar: string;
  readonly created_at: number | bigint;
}

function rowToAdminPlayer(row: AdminPlayerSearchRow): AdminPlayerRow {
  return {
    id: row.id,
    username: row.username,
    email: row.email ?? undefined,
    avatar: row.avatar,
    createdAt: Number(row.created_at),
    lastLoginAt: lastLoginOf(row)
  };
}

interface LoginAttemptRow {
  readonly id: string;
  readonly ip: string | null;
  readonly user_agent: string | null;
  readonly source: string;
  readonly success: number | bigint;
  readonly created_at: number | bigint;
}

function rowToLoginAttempt(row: LoginAttemptRow): LoginAttemptView {
  return {
    id: row.id,
    ip: row.ip ?? undefined,
    userAgent: row.user_agent ?? undefined,
    source: row.source,
    success: Number(row.success) !== 0,
    createdAt: Number(row.created_at)
  };
}

interface CoinFlowRow {
  readonly reason: string;
  readonly inflow: number | bigint;
  readonly outflow: number | bigint;
  readonly players: number | bigint;
}

function rowToCoinFlow(row: CoinFlowRow): CoinFlow {
  return {
    reason: row.reason,
    inflow: Number(row.inflow),
    outflow: Number(row.outflow),
    players: Number(row.players)
  };
}

interface SegmentPlayerRow {
  readonly id: string;
  readonly username: string;
  readonly created_at: number | bigint;
}

function rowToSegmentPlayer(row: SegmentPlayerRow): SegmentPlayer {
  return { id: row.id, username: row.username, createdAt: Number(row.created_at) };
}

/** Aizsargā LIKE meklēšanas burtus (`\` `%` `_`) ar `\` (lieto ar `ESCAPE '\'`). */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/gu, (ch) => `\\${ch}`);
}

/**
 * Konstanta laika hex virkņu salīdzinājums (OTP hash). Atgriež `false` pie atšķirīga
 * garuma (timingSafeEqual prasa vienādu garumu); abi ir sha256 hex (64 rakstzīmes).
 */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

interface SpTokenRow {
  readonly token: string;
  readonly user_id: string;
  readonly difficulty: string;
  readonly round_count: number;
  readonly variant: string | null;
  readonly issued_at: number;
}

/** Rinda → ieraksts. `difficulty`/`variant` rakstām tikai mēs paši, tāpēc tipam uzticamies. */
function toSpTokenRecord(row: SpTokenRow): SpTokenRecord {
  return {
    token: row.token,
    userId: row.user_id,
    difficulty: row.difficulty as SpTokenRecord["difficulty"],
    roundCount: row.round_count,
    ...(row.variant === null ? {} : { variant: row.variant as NonNullable<SpTokenRecord["variant"]> }),
    issuedAt: row.issued_at
  };
}

interface EntryHoldRow {
  readonly entry_id: string;
  readonly user_id: string;
  readonly room_id: string;
  readonly fee: number;
  readonly created_at: number;
}

function toEntryHold(row: EntryHoldRow): EntryHold {
  return {
    entryId: row.entry_id,
    userId: row.user_id,
    roomId: row.room_id,
    fee: row.fee,
    createdAt: row.created_at
  };
}
