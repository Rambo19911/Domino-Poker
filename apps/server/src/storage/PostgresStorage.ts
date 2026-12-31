import { timingSafeEqual } from "node:crypto";

import type { QueryResult, QueryResultRow } from "pg";

import type { MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { publicAvatarKey, type BossTicketTier, type ChatMessage, type CrestSize, type KeptOpening, type LoadoutChoice, type ProfileChoice, type PublicKey, type ReviewSummary, type SmallAvatarSize, type SpVariant, type WheelSpin } from "@domino-poker/shared";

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
import { runMigrations } from "./migrations.js";
import { openPool } from "./pgPool.js";
import { isActiveBan } from "./schema.js";
import type { RoomLeaseRecord, RoomLeaseRequest, RoomLeaseStore } from "./RoomLeaseStore.js";
import type {
  DurableSessionRecord,
  DurableSessionStore,
  NewDurableSessionRecord
} from "../sessions/DurableSessionStore.js";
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
import { inOneSpelling } from "../net/ipAddress.js";
import type { CrestPictures, CrestStore, FoundCrest } from "../teams/crestImage.js";

/** Viena (rezervēta) pool klienta savienojuma apakškopa transakcijām (`pg` `PoolClient`). */
interface PgPoolClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[]
  ): Promise<QueryResult<T>>;
  release(): void;
}

interface PgPool {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[]
  ): Promise<QueryResult<T>>;
  /** Rezervē klientu transakcijai (BEGIN/COMMIT + FOR UPDATE); sk. `applyLedger`. */
  connect(): Promise<PgPoolClient>;
  end(): Promise<void>;
  // `pg` `Pool` atklāj šos kā sinhronus getterus; opcionāli, lai test-dubultnieki
  // tos var nesniegt (sk. `healthCheck`).
  readonly totalCount?: number;
  readonly idleCount?: number;
  readonly waitingCount?: number;
}

/** PostgreSQL pool limiti (caur no `config.pg`); tieši `pg` `PoolConfig` lauki. */
export interface PgPoolOptions {
  readonly max?: number;
  readonly idleTimeoutMillis?: number;
  readonly connectionTimeoutMillis?: number;
}

/** Savienojumu pool piesātinājums (trendiem `/metrics`). */
export interface PoolStats {
  readonly total: number;
  readonly idle: number;
  readonly waiting: number;
}

/** `/metrics` DB momentuzņēmums (tikai PG režīmā): veselība + backlog + izmēri. */
export interface DbHealthReport {
  /** `true`, ja `SELECT 1` izdevās; `false` signalizē DB nepieejamību monitoringam. */
  readonly ok: boolean;
  /** `SELECT 1` aprites laiks ms (arī pie `ok:false` — cik ilgi gaidīja līdz kļūdai). */
  readonly latencyMs: number;
  /** Storage pool piesātinājums: `waiting > 0` nozīmē pieprasījumus rindā. */
  readonly pool: PoolStats;
  /**
   * Fanout backlog: `server_event_fanout` rindu skaits un vecākā ieraksta vecums ms.
   * Augošs `rows`/`oldestAgeMs` nozīmē, ka prune neuztur līdzi (cleanup problēma).
   */
  readonly fanout: { readonly rows: number; readonly oldestAgeMs: number };
  /** Tabulu aptuvenais izmērs (rindas + baiti) augšanas uzraudzībai, pēc tabulas nosaukuma. */
  readonly tables: Record<string, { readonly rows: number; readonly bytes: number }>;
}

export class PostgresStorage
  implements
    StoragePort,
    RoomLeaseStore,
    DurableSessionStore,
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
  private constructor(private readonly pool: PgPool) {}

  static async open(
    connectionString: string,
    poolOptions: PgPoolOptions = {}
  ): Promise<PostgresStorage> {
    const storage = new PostgresStorage(openPool({ connectionString, ...poolOptions }));
    await storage.migrate();
    return storage;
  }

  static async fromPool(pool: PgPool): Promise<PostgresStorage> {
    const storage = new PostgresStorage(pool);
    await storage.migrate();
    return storage;
  }

  private async migrate(): Promise<void> {
    await runMigrations(this.pool);
  }

  async saveMatchStarted(match: MatchStartedRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO matches (match_id, seed, number_of_rounds, players_json, started_at, lightning_seats, eye_teams)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7::jsonb)
       ON CONFLICT (match_id) DO NOTHING`,
      [
        match.matchId,
        match.seed,
        match.numberOfRounds,
        JSON.stringify(match.players),
        match.startedAt,
        match.lightningSeats === undefined ? null : JSON.stringify(match.lightningSeats),
        match.eyeTeams === undefined ? null : JSON.stringify(match.eyeTeams)
      ]
    );
  }

  async appendMatchEvent(matchId: string, event: MatchEventRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO match_events (match_id, seq, event_json)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (match_id, seq) DO NOTHING`,
      [matchId, event.seq, JSON.stringify(event.event)]
    );
  }

  async saveMatchEye(matchId: string, { round, by, target, tile, afterEvent }: KeptOpening): Promise<void> {
    await this.pool.query(
      `INSERT INTO match_eyes (match_id, round, seat, target_seat, side1, side2, event_seq)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (match_id, round, seat) DO NOTHING`,
      [matchId, round, by, target, tile.side1, tile.side2, afterEvent]
    );
  }

  async saveMatchFinished(result: MatchFinishedRecord): Promise<void> {
    await this.pool.query(
      `UPDATE matches
          SET finished_at = $1, winner_player_id = $2
        WHERE match_id = $3`,
      [result.finishedAt, result.winnerPlayerId ?? null, result.matchId]
    );
  }

  async loadUnfinishedMatch(matchId: string): Promise<UnfinishedMatch | undefined> {
    const matchResult = await this.pool.query<MatchRow>(
      `SELECT match_id, seed, number_of_rounds, players_json, started_at, lightning_seats, eye_teams
         FROM matches
        WHERE match_id = $1 AND finished_at IS NULL`,
      [matchId]
    );
    const row = matchResult.rows[0];
    if (!row) {
      return undefined;
    }

    const eventResult = await this.pool.query<EventRow>(
      `SELECT seq, event_json FROM match_events
        WHERE match_id = $1 ORDER BY seq ASC`,
      [matchId]
    );

    return {
      match: rowToMatchStarted(row),
      events: eventResult.rows.map((entry) => ({
        seq: Number(entry.seq),
        event: parseJsonValue<MultiplayerEvent>(entry.event_json)
      }))
    };
  }

  async listRecentMatches(limit: number): Promise<readonly MatchSummaryRecord[]> {
    const result = await this.pool.query<MatchSummaryRow>(
      `SELECT m.match_id, m.seed, m.number_of_rounds, m.started_at,
              m.finished_at, m.winner_player_id,
              (SELECT COUNT(*) FROM match_events e WHERE e.match_id = m.match_id) AS event_count
         FROM matches m
        ORDER BY m.started_at DESC
        LIMIT $1`,
      [clampLimit(limit)]
    );

    return result.rows.map((row) => ({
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
    // `userId` ir randomUUID → drošs `::text LIKE` bez wildcardiem. JSONB tiek auto-parsēts lasot.
    const candidates = await this.pool.query<{ match_id: string; players_json: unknown }>(
      `SELECT match_id, players_json FROM matches WHERE players_json::text LIKE '%' || $1 || '%'`,
      [userId]
    );
    let changed = 0;
    for (const row of candidates.rows) {
      const scrubbed = scrubSeats(row.players_json, userId);
      if (scrubbed !== undefined) {
        await this.pool.query(`UPDATE matches SET players_json = $1::jsonb WHERE match_id = $2`, [
          JSON.stringify(scrubbed),
          row.match_id
        ]);
        changed += 1;
      }
    }
    return changed;
  }

  async savePlayerStats(stats: PlayerStatsRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO player_stats (player_id, games_played, games_won, updated_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (player_id) DO UPDATE SET
         games_played = EXCLUDED.games_played,
         games_won    = EXCLUDED.games_won,
         updated_at   = EXCLUDED.updated_at`,
      [stats.playerId, stats.gamesPlayed, stats.gamesWon, stats.updatedAt]
    );
  }

  async incrementPlayerStats(stats: PlayerStatsIncrementRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO player_stats (player_id, games_played, games_won, updated_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (player_id) DO UPDATE SET
         games_played = player_stats.games_played + EXCLUDED.games_played,
         games_won    = player_stats.games_won + EXCLUDED.games_won,
         updated_at   = GREATEST(player_stats.updated_at, EXCLUDED.updated_at)`,
      [stats.playerId, stats.gamesPlayedDelta, stats.gamesWonDelta, stats.updatedAt]
    );
  }

  async getPlayerStats(playerId: string): Promise<PlayerStatsRecord | undefined> {
    const result = await this.pool.query<PlayerStatsRow>(
      `SELECT player_id, games_played, games_won, updated_at
         FROM player_stats WHERE player_id = $1`,
      [playerId]
    );
    const row = result.rows[0];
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
    await this.pool.query(
      `INSERT INTO chat_messages (id, author_display_id, text, server_now)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO NOTHING`,
      [message.id, message.authorDisplayId, message.text, message.serverNow]
    );
  }

  async loadRecentChatMessages(limit: number): Promise<readonly ChatMessage[]> {
    const result = await this.pool.query<ChatRow>(
      `SELECT id, author_display_id, text, server_now
         FROM (
           SELECT id, author_display_id, text, server_now
             FROM chat_messages
            ORDER BY server_now DESC, id DESC
            LIMIT $1
         ) recent
        ORDER BY server_now ASC, id ASC`,
      [clampLimit(limit)]
    );

    return result.rows.map((row) => ({
      id: row.id,
      authorDisplayId: row.author_display_id,
      text: row.text,
      serverNow: Number(row.server_now)
    }));
  }

  async getSession(playerId: string): Promise<DurableSessionRecord | undefined> {
    const result = await this.pool.query<PlayerSessionRow>(
      `SELECT player_id, reconnect_token, display_id, updated_at
         FROM player_sessions
        WHERE player_id = $1`,
      [playerId]
    );
    const row = result.rows[0];
    if (!row) {
      return undefined;
    }
    return {
      playerId: row.player_id,
      reconnectToken: row.reconnect_token,
      displayId: row.display_id,
      updatedAt: Number(row.updated_at)
    };
  }

  async createSessionIfAbsent(record: NewDurableSessionRecord): Promise<string | undefined> {
    const result = await this.pool.query<Pick<PlayerSessionRow, "display_id">>(
      `INSERT INTO player_sessions
         (player_id, reconnect_token, display_id, created_at, updated_at)
       SELECT $1, $2, number, $4::bigint, $5::bigint
         FROM unnest($3::text[]) WITH ORDINALITY AS asked (number, nth)
        WHERE NOT EXISTS (SELECT 1 FROM player_sessions WHERE display_id = number)
        ORDER BY nth
        LIMIT 1
       ON CONFLICT DO NOTHING
       RETURNING display_id`,
      [
        record.playerId,
        record.reconnectToken,
        record.displayIds,
        record.createdAt,
        record.updatedAt
      ]
    );
    return result.rows[0]?.display_id;
  }

  async deleteSession(playerId: string): Promise<void> {
    await this.pool.query(`DELETE FROM player_sessions WHERE player_id = $1`, [playerId]);
  }

  async noteSessionsUsed(playerIds: readonly string[], now: number): Promise<number> {
    const result = await this.pool.query(
      `UPDATE player_sessions SET updated_at = GREATEST(updated_at, $2) WHERE player_id = ANY($1::text[])`,
      [playerIds, now]
    );
    return result.rowCount ?? 0;
  }

  async deleteSessionsUnusedSince(lastUsed: number, limit: number): Promise<number> {
    // Locked first: one that is noted as used just now stays, and what another server is deleting is left to it.
    const result = await this.pool.query(
      `DELETE FROM player_sessions
        WHERE player_id = ANY (ARRAY(
          SELECT player_id FROM player_sessions WHERE updated_at <= $1 ORDER BY updated_at LIMIT $2 FOR UPDATE SKIP LOCKED
        ))`,
      [lastUsed, limit]
    );
    return result.rowCount ?? 0;
  }

  async acquireRoomLease(request: RoomLeaseRequest): Promise<RoomLeaseRecord | undefined> {
    const result = await this.pool.query<RoomLeaseRow>(
      `INSERT INTO room_leases (room_id, owner_instance_id, expires_at, updated_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (room_id) DO UPDATE SET
         owner_instance_id = EXCLUDED.owner_instance_id,
         expires_at        = EXCLUDED.expires_at,
         updated_at        = EXCLUDED.updated_at
       WHERE room_leases.expires_at <= $5
          OR room_leases.owner_instance_id = EXCLUDED.owner_instance_id
       RETURNING room_id, owner_instance_id, expires_at, updated_at`,
      [
        request.roomId,
        request.ownerInstanceId,
        request.now + normalizeLeaseTtl(request.ttlMs),
        request.now,
        request.now
      ]
    );
    return rowToRoomLease(result.rows[0]);
  }

  async renewRoomLease(request: RoomLeaseRequest): Promise<RoomLeaseRecord | undefined> {
    const result = await this.pool.query<RoomLeaseRow>(
      `UPDATE room_leases
          SET expires_at = $3, updated_at = $4
        WHERE room_id = $1
          AND owner_instance_id = $2
          AND expires_at > $5
        RETURNING room_id, owner_instance_id, expires_at, updated_at`,
      [
        request.roomId,
        request.ownerInstanceId,
        request.now + normalizeLeaseTtl(request.ttlMs),
        request.now,
        request.now
      ]
    );
    return rowToRoomLease(result.rows[0]);
  }

  async releaseRoomLease(roomId: string, ownerInstanceId: string): Promise<boolean> {
    const result = await this.pool.query<Pick<RoomLeaseRow, "room_id">>(
      `DELETE FROM room_leases
        WHERE room_id = $1 AND owner_instance_id = $2
        RETURNING room_id`,
      [roomId, ownerInstanceId]
    );
    return result.rows.length > 0;
  }

  async getRoomLease(roomId: string): Promise<RoomLeaseRecord | undefined> {
    const result = await this.pool.query<RoomLeaseRow>(
      `SELECT room_id, owner_instance_id, expires_at, updated_at
         FROM room_leases
        WHERE room_id = $1`,
      [roomId]
    );
    return rowToRoomLease(result.rows[0]);
  }

  /**
   * DB veselības pārbaude `/metrics` vajadzībām: izpilda `SELECT 1` un mēra
   * latency + pool piesātinājumu. Kļūda NETIEK mesta — tā tiek atspoguļota kā
   * `ok:false`, jo veselības zonde nedrīkst nogāzt `/metrics` endpointu; lejupejošā
   * stāvokļa signāls ir pati `ok:false` vērtība (to redz monitorings). Per-scrape
   * netiek logots, lai pie ilgstošas DB nepieejamības neapplūdinātu žurnālus.
   */
  async healthCheck(now: () => number = Date.now): Promise<DbHealthReport> {
    const start = now();
    try {
      await this.pool.query("SELECT 1");
    } catch {
      // DB nepieejama: atgriežam ok:false + tukšus rādītājus (neapgrūtinām endpointu
      // ar tālākiem izsaukumiem). `ok:false` ir lejupejošā stāvokļa signāls monitoringam.
      return {
        ok: false,
        latencyMs: now() - start,
        pool: this.poolStats(),
        fanout: { rows: 0, oldestAgeMs: 0 },
        tables: {}
      };
    }
    const latencyMs = now() - start;
    // SELECT 1 izdevās → savācam backlog + izmērus. Ja šie pēc veiksmīga SELECT 1
    // tomēr neizdotos (anomālija), kļūda propagējas uz /metrics 500 (netiek slēpta).
    const fanout = await this.fanoutBacklog(now());
    const tables = await this.tableSizes();
    return { ok: true, latencyMs, pool: this.poolStats(), fanout, tables };
  }

  private poolStats(): PoolStats {
    return {
      total: this.pool.totalCount ?? 0,
      idle: this.pool.idleCount ?? 0,
      waiting: this.pool.waitingCount ?? 0
    };
  }

  private async fanoutBacklog(nowMs: number): Promise<{ rows: number; oldestAgeMs: number }> {
    const result = await this.pool.query<FanoutBacklogRow>(
      `SELECT count(*)::bigint AS rows, COALESCE(min(created_at), 0) AS oldest_created_at
         FROM server_event_fanout`
    );
    const row = result.rows[0];
    const rows = row ? Number(row.rows) : 0;
    const oldest = row ? Number(row.oldest_created_at) : 0;
    return { rows, oldestAgeMs: rows > 0 ? Math.max(0, nowMs - oldest) : 0 };
  }

  private async tableSizes(): Promise<Record<string, { rows: number; bytes: number }>> {
    const result = await this.pool.query<TableSizeRow>(
      `SELECT relname AS name, n_live_tup AS rows, pg_total_relation_size(relid) AS bytes
         FROM pg_stat_user_tables
        WHERE schemaname = current_schema()`
    );
    const tables: Record<string, { rows: number; bytes: number }> = {};
    for (const row of result.rows) {
      tables[row.name] = { rows: Number(row.rows), bytes: Number(row.bytes) };
    }
    return tables;
  }

  async createUser(record: UserRecord): Promise<CreateUserResult> {
    try {
      await this.pool.query(
        `INSERT INTO users
           (id, username, username_norm, email, email_norm, password_hash, avatar, created_at, updated_at, public_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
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
        ]
      );
      return "created";
    } catch (error) {
      if (isUniqueViolation(error)) {
        return "conflict";
      }
      throw error;
    }
  }

  async getUserById(id: string): Promise<StoredUser | undefined> {
    const result = await this.pool.query<UserRow>(`${USER_SELECT} WHERE id = $1`, [id]);
    return this.toUser(result.rows[0]);
  }

  async getUserByUsernameNorm(usernameNorm: string): Promise<StoredUser | undefined> {
    const result = await this.pool.query<UserRow>(`${USER_SELECT} WHERE username_norm = $1`, [
      usernameNorm
    ]);
    return this.toUser(result.rows[0]);
  }

  async getUserByEmailNorm(emailNorm: string): Promise<StoredUser | undefined> {
    const result = await this.pool.query<UserRow>(`${USER_SELECT} WHERE email_norm = $1`, [
      emailNorm
    ]);
    return this.toUser(result.rows[0]);
  }

  private async toUser(row: UserRow | undefined): Promise<StoredUser | undefined> {
    const publicKey = row && (await this.publicKeyOf(row.id, row.public_key));
    return row && publicKey && rowToUser(row, publicKey);
  }

  private async toLeaderboardEntry(row: LeaderboardRow | undefined): Promise<LeaderboardEntryRecord | undefined> {
    const publicKey = row && (await this.publicKeyOf(row.user_id, row.public_key));
    return row && publicKey && rowToLeaderboardEntry(row, publicKey);
  }

  /**
   * The account's public key, made now where the release before this one left none.
   * `undefined`: the account was deleted meanwhile. One statement, so of two reads at once
   * the second is told the key of the first.
   */
  private async publicKeyOf(userId: string, stored: string | null): Promise<PublicKey | undefined> {
    if (stored !== null) return storedPublicKey(stored);
    const given = await this.pool.query<{ readonly public_key: string }>(
      `UPDATE users SET public_key = COALESCE(public_key, $2) WHERE id = $1 RETURNING public_key`,
      [userId, newPublicKey()]
    );
    return given.rows[0] && storedPublicKey(given.rows[0].public_key);
  }

  async seen(userId: string, at: number): Promise<void> {
    await this.pool.query(seenSql("$"), [at, userId]);
  }

  async updateUserProfile(id: string, update: ProfileUpdate): Promise<UpdateProfileResult> {
    try {
      // Atomiski (CTE): `'custom'` NEMAINA avatar (CASE) — to pārvalda tikai
      // setAvatarUpload; preset maina avatar + dzēš blob tajā pašā statement.
      // Novērš race + custom-bez-blob stāvokli bez TOC/TOU pārbaudes.
      const result = await this.pool.query(
        `WITH upd AS (
           UPDATE users
              SET username = $1, username_norm = $2,
                  avatar = CASE WHEN $3 = 'custom' THEN avatar ELSE $3 END,
                  updated_at = $4
            WHERE id = $5
            RETURNING id
         ),
         del AS (
           DELETE FROM user_avatars
            WHERE user_id IN (SELECT id FROM upd) AND $3 <> 'custom'
         )
         SELECT id FROM upd`,
        [update.username, update.usernameNorm, update.avatar, update.updatedAt, id]
      );
      return (result.rowCount ?? 0) > 0 ? "updated" : "not_found";
    } catch (error) {
      if (isUniqueViolation(error)) {
        return "username_taken";
      }
      throw error;
    }
  }

  async adminUpdateAccount(
    id: string,
    update: AdminAccountUpdate
  ): Promise<AdminUpdateAccountResult> {
    try {
      // CTE = atomiski: pārslēdzoties uz preset (NE 'custom'), dzēš orphan custom blob (kā
      // player-side `updateUserProfile`), citādi eksports rādītu `hasCustomAvatar:true` (Codex).
      const result = await this.pool.query(
        `WITH upd AS (
           UPDATE users
              SET username = $1, username_norm = $2, email = $3, email_norm = $4,
                  avatar = $5, updated_at = $6
            WHERE id = $7
          RETURNING id
         ), del AS (
           DELETE FROM user_avatars
            WHERE user_id IN (SELECT id FROM upd) AND $5 <> 'custom'
         )
         SELECT id FROM upd`,
        [
          update.username,
          update.usernameNorm,
          update.email ?? null,
          update.emailNorm ?? null,
          update.avatar,
          update.updatedAt,
          id
        ]
      );
      return (result.rowCount ?? 0) > 0 ? "updated" : "not_found";
    } catch (error) {
      if (isUniqueViolation(error)) {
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
    await this.pool.query(
      `INSERT INTO user_stats (user_id, games_played, wins, losses, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT(user_id) DO UPDATE SET
         games_played = excluded.games_played,
         wins         = excluded.wins,
         losses       = excluded.losses,
         updated_at   = excluded.updated_at`,
      [userId, stats.gamesPlayed, stats.wins, stats.losses, updatedAt]
    );
  }

  async adminInvalidateCredentials(
    userId: string,
    newPasswordHash: string,
    now: number
  ): Promise<void> {
    // Atomiski VIENĀ statement (CTE): nomaina paroli UN dzēš visus auth tokenus
    // (piespiedu izlogošana visur). Implicītā transakcija = abas vai neviena.
    await this.pool.query(
      `WITH pw AS (
         UPDATE users SET password_hash = $2, updated_at = $3 WHERE id = $1 RETURNING id
       )
       DELETE FROM auth_tokens WHERE user_id IN (SELECT id FROM pw)`,
      [userId, newPasswordHash, now]
    );
  }

  async createAuthToken(record: AuthTokenRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [record.tokenHash, record.userId, record.createdAt, record.lastUsedAt, record.expiresAt]
    );
  }

  async getAuthToken(tokenHash: string): Promise<AuthTokenRecord | undefined> {
    const result = await this.pool.query<AuthTokenRow>(
      `SELECT token_hash, user_id, created_at, last_used_at, expires_at
         FROM auth_tokens WHERE token_hash = $1`,
      [tokenHash]
    );
    const row = result.rows[0];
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
    await this.pool.query(
      `UPDATE auth_tokens SET last_used_at = $1, expires_at = $2 WHERE token_hash = $3`,
      [lastUsedAt, expiresAt, tokenHash]
    );
  }

  async deleteAuthToken(tokenHash: string): Promise<void> {
    await this.pool.query(`DELETE FROM auth_tokens WHERE token_hash = $1`, [tokenHash]);
  }

  async deleteUserAuthTokens(userId: string): Promise<void> {
    await this.pool.query(`DELETE FROM auth_tokens WHERE user_id = $1`, [userId]);
  }

  async hardDeleteUser(userId: string, farewell: Farewell = silentFarewell()): Promise<HardDeleteOutcome> {
    return deleteBy(() => this.inTransaction((client) => deleteIn(client, userId, farewell), isDeletion), farewell);
  }

  async accountInCup(userId: string): Promise<boolean> {
    const cups = await this.pool.query<{ state: string }>(accountCupsSql("$1"), [userId]);
    return holdsAccount(cups.rows.map((row) => row.state)) || ((await this.pool.query(accountDonationsSql("$1"), [userId])).rowCount ?? 0) > 0;
  }

  async deleteExpiredAuthTokens(now: number): Promise<void> {
    await this.pool.query(`DELETE FROM auth_tokens WHERE expires_at <= $1`, [now]);
  }

  async createPasswordResetToken(record: PasswordResetTokenRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO password_reset_tokens (token_hash, user_id, created_at, expires_at, used_at)
       VALUES ($1, $2, $3, $4, NULL)`,
      [record.tokenHash, record.userId, record.createdAt, record.expiresAt]
    );
  }

  async deleteUnusedPasswordResetTokens(userId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL`,
      [userId]
    );
  }

  async resetPasswordWithToken(
    tokenHash: string,
    newPasswordHash: string,
    now: number
  ): Promise<string | undefined> {
    // Atomiski VIENĀ statement (kā recordUserMatchOutcome): claim tokenu (tikai ja
    // neizmantots UN nav beidzies), nomaina paroli, atsauc visus auth tokenus un
    // pārējos reset tokenus. Visi CTE statements darbojas uz vienu snapshot, tāpēc
    // pārējos reset dzēš ar `token_hash <> $1` (izvairās no UPDATE/DELETE konflikta).
    const result = await this.pool.query<{ user_id: string }>(
      `WITH claimed AS (
         UPDATE password_reset_tokens SET used_at = $3
           WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $3
           RETURNING user_id
       ),
       pw AS (
         UPDATE users SET password_hash = $2, updated_at = $3
           WHERE id IN (SELECT user_id FROM claimed)
           RETURNING id
       ),
       del_auth AS (
         DELETE FROM auth_tokens WHERE user_id IN (SELECT user_id FROM claimed)
       ),
       del_reset AS (
         DELETE FROM password_reset_tokens
           WHERE user_id IN (SELECT user_id FROM claimed) AND token_hash <> $1
       )
       SELECT user_id FROM claimed`,
      [tokenHash, newPasswordHash, now]
    );
    return result.rows[0]?.user_id;
  }

  async deleteExpiredPasswordResetTokens(now: number): Promise<void> {
    await this.pool.query(`DELETE FROM password_reset_tokens WHERE expires_at <= $1`, [now]);
  }

  async setUserAvatar(record: CustomAvatarRecord): Promise<void> {
    // Atomiski (CTE): UPDATE users PIRMAIS (lock users rindu) → INSERT blob ATKARĪGS
    // no tā (SELECT FROM upd). Konsekventa lock secība (users→user_avatars) ar
    // updateUserProfile novērš deadlock + race ar paralēlu preset-save.
    await this.pool.query(
      `WITH upd AS (
         UPDATE users SET avatar = 'custom', updated_at = $4 WHERE id = $1
         RETURNING id
       )
       INSERT INTO user_avatars (user_id, content_type, bytes, updated_at)
       SELECT id, $2, $3, $4 FROM upd
       ON CONFLICT (user_id) DO UPDATE SET
         content_type = EXCLUDED.content_type,
         bytes        = EXCLUDED.bytes,
         updated_at   = EXCLUDED.updated_at`,
      [record.userId, record.contentType, Buffer.from(record.bytes), record.updatedAt]
    );
  }

  async findAvatarPicture(address: string): Promise<AvatarPicture | undefined> {
    const result = await this.pool.query<{ content_type: string; bytes: Buffer }>(AVATAR_PICTURE_SQL, [address]);
    const row = result.rows[0];
    return row && { contentType: row.content_type, bytes: new Uint8Array(row.bytes) };
  }

  async findSmallAvatar(address: string, size: SmallAvatarSize): Promise<SmallAvatarLookup | undefined> {
    const result = await this.pool.query<SmallAvatarRow>(smallAvatarSql(size), [address]);
    const row = result.rows[0];
    if (row === undefined) return undefined;
    const bytes = new Uint8Array(row.bytes);
    if (row.kept) return { kind: "kept", bytes };
    return { kind: "missing", source: { userId: row.user_id, contentType: row.content_type, bytes, updatedAt: Number(row.updated_at) } };
  }

  async keepSmallAvatars({ userId, updatedAt }: Pick<CustomAvatarRecord, "userId" | "updatedAt">, copies: SmallAvatars): Promise<void> {
    await this.pool.query(
      `UPDATE user_avatars SET bytes_48 = $3, bytes_96 = $4, small_of = updated_at WHERE user_id = $1 AND updated_at = $2`,
      [userId, updatedAt, Buffer.from(copies[48]), Buffer.from(copies[96])]
    );
  }

  async findTeamCrest(code: string, size: CrestSize, standsFor = code): Promise<FoundCrest> {
    const { rows } = await this.pool.query<{ bytes: Buffer | null; is_worn: boolean }>(
      `SELECT (SELECT bytes_${size} FROM team_crests WHERE code = $1) AS bytes, EXISTS (SELECT 1 FROM teams WHERE crest IN ($1, $2)) AS is_worn`,
      [code, standsFor]
    );
    const { bytes, is_worn: isWorn } = rows[0]!;
    return { bytes: bytes && new Uint8Array(bytes), isWorn };
  }

  async keepTeamCrest(code: string, pictures: CrestPictures, now: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO team_crests (code, bytes_96, bytes_256, bytes_1024, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (code) DO NOTHING`,
      [code, Buffer.from(pictures[96]), Buffer.from(pictures[256]), Buffer.from(pictures[1024]), now]
    );
  }

  async getUserAvatar(userId: string): Promise<CustomAvatarRecord | undefined> {
    const result = await this.pool.query<{ content_type: string; bytes: Buffer; updated_at: number | string }>(
      `SELECT content_type, bytes, updated_at FROM user_avatars WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
    if (!row) {
      return undefined;
    }
    return {
      userId,
      contentType: row.content_type,
      bytes: new Uint8Array(row.bytes),
      updatedAt: Number(row.updated_at)
    };
  }

  async deleteUserAvatar(userId: string): Promise<void> {
    await this.pool.query(`DELETE FROM user_avatars WHERE user_id = $1`, [userId]);
  }

  async recordUserMatchOutcome(
    matchId: string,
    userId: string,
    outcome: MatchOutcome,
    now: number
  ): Promise<boolean> {
    // Atomiski VIENĀ statement: ledger insert (ON CONFLICT DO NOTHING) → ja jauns,
    // inkrementē user_stats. `rowCount > 0` nozīmē, ka iznākums tika tikko ierakstīts.
    const winInc = outcome === "win" ? 1 : 0;
    const loseInc = outcome === "lose" ? 1 : 0;
    const result = await this.pool.query(
      `WITH ins AS (
         INSERT INTO match_user_outcomes (match_id, user_id, outcome, recorded_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (match_id, user_id) DO NOTHING
         RETURNING user_id
       )
       INSERT INTO user_stats (user_id, games_played, wins, losses, updated_at)
       SELECT $2, 1, $5, $6, $4 FROM ins
       ON CONFLICT (user_id) DO UPDATE SET
         games_played = user_stats.games_played + 1,
         wins         = user_stats.wins + $5,
         losses       = user_stats.losses + $6,
         updated_at   = $4`,
      [matchId, userId, outcome, now, winInc, loseInc]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async getBalance(userId: string): Promise<number> {
    const result = await this.pool.query<{ balance: number }>(
      `SELECT balance FROM coin_balances WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
    return row ? Number(row.balance) : 0;
  }

  async applyLedger(entry: LedgerEntryInput): Promise<ApplyLedgerResult> {
    return this.inTransaction((client) => applyLedgerIn(client, entry), (result) => result.ok);
  }

  async applyLedgers(userId: string, entries: readonly LedgerPart[]): Promise<ApplyLedgersResult> {
    return this.inTransaction(
      async (client) => {
        const results: ApplyLedgerResult[] = [];
        // The first holds the wallet to the end: nothing else of this account is written between them.
        for (const entry of entries) results.push(await applyLedgerIn(client, { ...entry, userId }));
        return allOrNone(results);
      },
      (result) => result.ok
    );
  }

  async spend(input: SpendInput): Promise<SpendResult> {
    return this.inTransaction((client) => spendIn(client, input), ({ status }) => status !== "insufficient_coins");
  }

  async buyBossTicket(purchase: BossTicketPurchase): Promise<BuyBossTicketResult> {
    const { userId, uuid, item: tier, now } = purchase;
    return this.inTransaction<BuyBossTicketResult>(
      async (client) => {
        // The wallet first, as in every purchase: of two at once the second reads the ticket the first made.
        const balance = await holdWallet(client, userId, now);
        const known = await client.query<BossTicketRow>(`SELECT ${BOSS_TICKET_COLUMNS} FROM boss_tickets WHERE user_id = $1 AND id = $2`, [userId, uuid]);
        // Then the open ticket: a finish at the same moment is over before this looks, or finds the ticket closed.
        const open = await client.query<BossTicketRow>(`SELECT ${BOSS_TICKET_COLUMNS} FROM boss_tickets WHERE user_id = $1 AND status = 'open' FOR UPDATE`, [userId]);
        const ruling = rulePurchase({ known: known.rows[0] && rowToBossTicket(known.rows[0]), open: rowToOpenTicket(open.rows[0]), tier, now });
        if (ruling.ruling === "already") {
          return { status: "already", ticket: ruling.ticket, balance };
        }
        if (ruling.ruling !== "sell") {
          return { status: ruling.ruling };
        }
        const spent = await spendIn(client, purchase);
        // `already` without a ticket: the uuid paid for something that was no ticket.
        if (spent.status !== "paid") {
          return { status: spent.status === "already" ? "mismatch" : spent.status };
        }
        if (ruling.usedUp !== undefined) {
          await saveBossTicket(client, userId, ruling.usedUp);
        }
        await client.query(`INSERT INTO boss_tickets (user_id, id, tier, status, starts, created_at) VALUES ($1, $2, $3, 'open', 0, $4)`, [userId, uuid, tier, now]);
        return { status: "paid", ticket: { id: uuid, tier, status: "open", starts: 0 }, balance: spent.balance };
      },
      ({ status }) => status === "paid"
    );
  }

  async changeBossTicket<Answer>(userId: string, id: string, change: (ticket: BossTicket) => BossTicketChange<Answer>): Promise<Answer | undefined> {
    return this.inTransaction(async (client) => {
      const held = await client.query<BossTicketRow>(`SELECT ${BOSS_TICKET_COLUMNS} FROM boss_tickets WHERE user_id = $1 AND id = $2 FOR UPDATE`, [userId, id]);
      if (held.rows[0] === undefined) return undefined;
      const before = rowToBossTicket(held.rows[0]);
      const { ticket, answer } = change(before);
      if (ticket !== before) await saveBossTicket(client, userId, ticket);
      return answer;
    });
  }

  async openBossTicket(userId: string): Promise<OpenBossTicket | undefined> {
    const open = await this.pool.query<BossTicketRow>(`SELECT ${BOSS_TICKET_COLUMNS} FROM boss_tickets WHERE user_id = $1 AND status = 'open'`, [userId]);
    return rowToOpenTicket(open.rows[0]);
  }

  async wonBossTickets(userId: string): Promise<Readonly<Record<BossTicketTier, number>>> {
    const result = await this.pool.query<{ tier: BossTicketTier; won: string }>(
      `SELECT tier, COUNT(*) AS won FROM boss_tickets WHERE user_id = $1 AND status = 'won' GROUP BY tier`,
      [userId]
    );
    return countByTier(result.rows);
  }

  async takeEntryFee(debit: LedgerEntryInput, roomId: string): Promise<ApplyLedgerResult> {
    return this.inTransaction(
      async (client) => {
        const taken = await applyLedgerIn(client, debit);
        if (taken.ok && taken.applied) {
          await client.query(`INSERT INTO mp_entry_holds (entry_id, user_id, room_id, fee, created_at) VALUES ($1, $2, $3, $4, $5)`, [
            debit.ref,
            debit.userId,
            roomId,
            -debit.delta,
            debit.now
          ]);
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
    return this.inTransaction(async (client) => {
      // The purse before the hold, as `settleRoom` and the deletion of an account take them: else each could wait for the other.
      await client.query(`SELECT 1 FROM coin_balances WHERE user_id = $1 FOR UPDATE`, [refund.userId]);
      const held = await client.query(`DELETE FROM mp_entry_holds WHERE entry_id = $1`, [refund.ref]);
      if (held.rowCount === 0) return undefined;
      const refunded = await applyLedgerIn(client, refund);
      return refunded.ok ? refunded.balance : undefined;
    });
  }

  async runScript<T>(script: Script<T>, keep: (answer: T) => boolean): Promise<T> {
    return this.inTransaction((client) => runSteps(client, checked(script, keep)), keep);
  }

  private inTransaction<T>(run: (client: PgPoolClient) => Promise<T>, keep?: (result: T) => boolean): Promise<T> {
    return inTransaction(this.pool, run, keep);
  }

  async getSlotSpin(userId: string, spinId: string): Promise<SlotSpinRecord | undefined> {
    const result = await this.pool.query<SlotSpinRow>(
      `SELECT spin_id, line_bet, total_bet, payout, grid_json, wins_json, math_version, created_at
         FROM slot_spins WHERE user_id = $1 AND spin_id = $2`,
      [userId, spinId]
    );
    const row = result.rows[0];
    return row ? slotSpinRowToRecord(row) : undefined;
  }

  async settleSlotSpin(input: SlotSpinSettleInput): Promise<SlotSpinSettleResult> {
    // Viena transakcija ar FOR UPDATE (tā pati stratēģija kā `applyLedger`): grieziens
    // ir DIVAS naudas kustības, un abām kopā ar audita rindu jābūt vienā tx, citādi
    // avārija starp tām paņemtu likmi bez izmaksas. `INSERT ON CONFLICT DO NOTHING`
    // vispirms NODROŠINA bilances rindu, lai `SELECT ... FOR UPDATE` vienmēr to bloķē →
    // serializē vienlaicīgus tā paša lietotāja griezienus arī starp instancēm.
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, 0, $2)
         ON CONFLICT (user_id) DO NOTHING`,
        [input.userId, input.now]
      );
      const locked = await client.query<{ balance: number }>(
        `SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`,
        [input.userId]
      );
      const current = locked.rows[0] ? Number(locked.rows[0].balance) : 0;

      // Idempotence: jau norēķināts grieziens atgriež IERAKSTĪTO iznākumu. Tikko
      // ģenerētais režģis tiek izmests — atkārtojums nav kauliņu pārmešana.
      const existing = await client.query<SlotSpinRow>(
        `SELECT spin_id, line_bet, total_bet, payout, grid_json, wins_json, math_version, created_at
           FROM slot_spins WHERE user_id = $1 AND spin_id = $2`,
        [input.userId, input.spinId]
      );
      const existingRow = existing.rows[0];
      if (existingRow) {
        await client.query("COMMIT");
        return {
          ok: true,
          applied: false,
          balance: current,
          spin: slotSpinRowToRecord(existingRow)
        };
      }

      const afterBet = current - input.totalBet;
      if (afterBet < 0) {
        // Nepietiek likmei — atritina arī ensure-row.
        await client.query("ROLLBACK");
        return { ok: false, reason: "insufficient", balance: current };
      }
      const next = afterBet + input.payout;

      await client.query(
        `INSERT INTO slot_spins
           (user_id, spin_id, line_bet, total_bet, payout, grid_json, wins_json, math_version, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          input.userId,
          input.spinId,
          input.lineBet,
          input.totalBet,
          input.payout,
          input.gridJson,
          input.winsJson,
          input.mathVersion,
          input.now
        ]
      );
      await client.query(
        `INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at)
         VALUES ($1, $2, $3, 'slot_bet', $4, $5)`,
        [input.betLedgerId, input.userId, -input.totalBet, input.spinId, input.now]
      );
      if (input.payout > 0) {
        // delta <> 0 CHECK: nulles izmaksai rindu neveido; grieziena ieraksts jau ir.
        await client.query(
          `INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at)
           VALUES ($1, $2, $3, 'slot_payout', $4, $5)`,
          [input.payoutLedgerId, input.userId, input.payout, input.spinId, input.now]
        );
      }
      await client.query(
        `UPDATE coin_balances SET balance = $2, updated_at = $3 WHERE user_id = $1`,
        [input.userId, next, input.now]
      );

      await client.query("COMMIT");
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
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async sumLedgerSince(userId: string, reason: string, sinceMs: number): Promise<number> {
    const result = await this.pool.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(delta), 0) AS total
         FROM coin_ledger WHERE user_id = $1 AND reason = $2 AND created_at >= $3`,
      [userId, reason, sinceMs]
    );
    const row = result.rows[0];
    return row ? Number(row.total) : 0;
  }

  async listLedgerRefs(userId: string, reason: string): Promise<readonly string[]> {
    const result = await this.pool.query<{ ref: string }>(
      `SELECT ref FROM coin_ledger WHERE user_id = $1 AND reason = $2`,
      [userId, reason]
    );
    return result.rows.map((row) => row.ref);
  }

  async listLedgerRows(userId: string, reason: LedgerReason): Promise<readonly LedgerRowView[]> {
    const { rows } = await this.pool.query<StoredLedgerRow>(listLedgerRowsSql("$"), [userId, reason]);
    return rows.map(toLedgerRowView);
  }

  async putSpToken(record: SpTokenRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO sp_reward_tokens (token, user_id, difficulty, round_count, variant, issued_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        record.token,
        record.userId,
        record.difficulty,
        record.roundCount,
        record.variant ?? null,
        record.issuedAt
      ]
    );
  }

  async findSpToken(token: string): Promise<SpTokenRecord | undefined> {
    const result = await this.pool.query<SpTokenRow>(
      `SELECT token, user_id, difficulty, round_count, variant, issued_at FROM sp_reward_tokens WHERE token = $1`,
      [token]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : toSpTokenRecord(row);
  }

  async takeSpToken(token: string, userId: string): Promise<SpTokenRecord | undefined> {
    const result = await this.pool.query<SpTokenRow>(
      `DELETE FROM sp_reward_tokens WHERE token = $1 AND user_id = $2
       RETURNING token, user_id, difficulty, round_count, variant, issued_at`,
      [token, userId]
    );
    const row = result.rows[0];
    return row === undefined ? undefined : toSpTokenRecord(row);
  }

  async listSpTokens(userId: string): Promise<readonly SpTokenRecord[]> {
    const result = await this.pool.query<SpTokenRow>(
      `SELECT token, user_id, difficulty, round_count, variant, issued_at FROM sp_reward_tokens
        WHERE user_id = $1 ORDER BY issued_at, token`,
      [userId]
    );
    return result.rows.map(toSpTokenRecord);
  }

  async deleteSpTokensIssuedUpTo(cutoff: number): Promise<void> {
    await this.pool.query(`DELETE FROM sp_reward_tokens WHERE issued_at <= $1`, [cutoff]);
  }

  async listAppliedReleases(): Promise<readonly AppliedRelease[]> {
    const result = await this.pool.query<{
      readonly version: string;
      readonly applied_at: number | string;
      readonly applied_with: string | null;
    }>(`SELECT version, applied_at, applied_with FROM applied_releases`);
    return result.rows.map((row) => ({ version: row.version, appliedAt: Number(row.applied_at), appliedWith: row.applied_with }));
  }

  async recordAppliedReleases(releases: readonly AppliedRelease[]): Promise<void> {
    // One statement for all, so all or none.
    await this.pool.query(
      `INSERT INTO applied_releases (version, applied_at, applied_with)
       SELECT * FROM unnest($1::text[], $2::bigint[], $3::text[])
       ON CONFLICT (version) DO NOTHING`,
      [
        releases.map((release) => release.version),
        releases.map((release) => release.appliedAt),
        releases.map((release) => release.appliedWith)
      ]
    );
  }

  async getReleaseNoteTranslations(lang: string, versions: readonly string[]): Promise<readonly ReleaseNoteTranslation[]> {
    const result = await this.pool.query<{
      readonly version: string;
      readonly lang: string;
      readonly source_hash: string;
      readonly sections: ReleaseNoteTranslation["sections"];
    }>(
      `SELECT version, lang, source_hash, sections FROM release_note_translations
        WHERE lang = $1 AND version = ANY($2::text[])`,
      [lang, versions]
    );
    return result.rows.map((row) => ({
      version: row.version,
      lang: row.lang,
      sourceHash: row.source_hash,
      sections: row.sections
    }));
  }

  async putReleaseNoteTranslation(translation: ReleaseNoteTranslation): Promise<void> {
    await this.pool.query(
      `INSERT INTO release_note_translations (version, lang, source_hash, sections)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (version, lang) DO UPDATE SET
         source_hash = EXCLUDED.source_hash,
         sections    = EXCLUDED.sections`,
      [translation.version, translation.lang, translation.sourceHash, JSON.stringify(translation.sections)]
    );
  }

  async getLastSeenRelease(userId: string): Promise<string | null> {
    const result = await this.pool.query<{ readonly last_seen_release: string | null }>(
      `SELECT last_seen_release FROM users WHERE id = $1`,
      [userId]
    );
    return result.rows[0]?.last_seen_release ?? null;
  }

  async raiseLastSeenRelease(userId: string, version: string): Promise<void> {
    // The order of `update.compareVersions`, in the statement itself: two devices at once cannot lower it.
    await this.pool.query(
      `UPDATE users SET last_seen_release = $2
        WHERE id = $1
          AND (last_seen_release IS NULL
               OR string_to_array(last_seen_release, '.')::int[] < string_to_array($2, '.')::int[])`,
      [userId, version]
    );
  }

  async getLoadout(userId: string): Promise<unknown> {
    const result = await this.pool.query<{ readonly loadout: string }>(
      `SELECT loadout FROM user_loadout WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
    return row && JSON.parse(row.loadout);
  }

  async putLoadout(userId: string, loadout: LoadoutChoice, now: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO user_loadout (user_id, loadout, updated_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET loadout = EXCLUDED.loadout, updated_at = EXCLUDED.updated_at`,
      [userId, JSON.stringify(loadout), now]
    );
  }

  async getProfileByKey(key: PublicKey): Promise<ProfileRecord | undefined> {
    return this.readProfile("public_key", key);
  }

  async getProfileOf(userId: string): Promise<ProfileRecord | undefined> {
    return this.readProfile("id", userId);
  }

  private async readProfile(column: "id" | "public_key", value: string): Promise<ProfileRecord | undefined> {
    const row = (await this.pool.query<ProfileRow>(profileSql(column, "$1"), [value])).rows[0];
    return row && rowToProfile(row);
  }

  async isClubPatron(userId: string): Promise<boolean> {
    const result = await this.pool.query<ClubPatronRow>(clubPatronSql("$1"), [userId]);
    return Boolean(result.rows[0]?.patron);
  }

  async putProfileChoice(userId: string, choice: ProfileChoice): Promise<void> {
    await this.pool.query(
      `INSERT INTO user_profile (user_id, public_stats, showcase) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET public_stats = EXCLUDED.public_stats, showcase = EXCLUDED.showcase`,
      [userId, choice.publicStats, choice.showcase && JSON.stringify(choice.showcase)]
    );
  }

  async getReviewMatch(matchId: string): Promise<ReviewMatchRecord | undefined> {
    const row = (await this.pool.query<ReviewMatchRow>(reviewMatchSql("$1"), [matchId])).rows[0];
    return row && rowToReviewMatch(row);
  }

  async getReviewEvents(matchId: string): Promise<readonly unknown[]> {
    return (await this.pool.query<ReviewEventRow>(reviewEventsSql("$1"), [matchId])).rows.map((row) => row.event_json);
  }

  async getReviewEyes(matchId: string): Promise<readonly KeptOpening[]> {
    return (await this.pool.query<ReviewEyeRow>(reviewEyesSql("$1"), [matchId])).rows.map(rowToOpening);
  }

  async listRecentReviews(userId: string, limit: number): Promise<readonly ReviewSummary[]> {
    return (await this.pool.query<RecentReviewRow>(recentReviewsSql("$1", "$2"), [userId, limit])).rows.map(rowToReviewSummary);
  }

  async releaseEntryHold(entryId: string): Promise<void> {
    await this.pool.query(`DELETE FROM mp_entry_holds WHERE entry_id = $1`, [entryId]);
  }

  async releaseRoomEntryHolds(roomId: string): Promise<void> {
    await this.pool.query(`DELETE FROM mp_entry_holds WHERE room_id = $1`, [roomId]);
  }

  async listEntryHolds(): Promise<readonly EntryHold[]> {
    const result = await this.pool.query<EntryHoldRow>(
      `SELECT entry_id, user_id, room_id, fee, created_at
         FROM mp_entry_holds ORDER BY created_at, entry_id`
    );
    return result.rows.map((row) => ({
      entryId: row.entry_id,
      userId: row.user_id,
      roomId: row.room_id,
      fee: Number(row.fee),
      // PG BIGINT atnāk kā virkne.
      createdAt: Number(row.created_at)
    }));
  }

  async getUserStats(userId: string): Promise<UserStatsRecord | undefined> {
    const result = await this.pool.query<UserStatsRow>(
      `SELECT user_id, games_played, wins, losses, updated_at
         FROM user_stats WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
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
    return this.inTransaction(async (client) => {
      const isNew = await this.insertGameResult(client, record);
      if (isNew) await this.addBids(client, record);
      return isNew;
    });
  }

  private async addBids(client: PgPoolClient, record: GameResultRecord): Promise<void> {
    for (const { bid, played, made } of countBids(record.rounds ?? [])) {
      await client.query(
        `INSERT INTO player_bid_stats (user_id, mode, bid, played, made, rated_played, rated_made) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id, mode, bid) DO UPDATE SET
           played       = player_bid_stats.played + excluded.played,
           made         = player_bid_stats.made + excluded.made,
           rated_played = player_bid_stats.rated_played + excluded.rated_played,
           rated_made   = player_bid_stats.rated_made + excluded.rated_made`,
        [record.userId, record.mode, bid, played, made, record.rated ? played : 0, record.rated ? made : 0]
      );
    }
  }

  /** `false`: the game is already recorded. */
  private async insertGameResult(client: PgPoolClient, record: GameResultRecord): Promise<boolean> {
    const result = await client.query(
      `INSERT INTO player_game_results
         (id, user_id, mode, difficulty, placement, round_count,
          bid_met, bid_exceeded, bid_missed, completed_at, duration_ms, variant, away)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO NOTHING`,
      [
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
      ]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async countSpWinsSince(
    userId: string,
    difficulty: GameDifficulty,
    sinceMs: number,
    untilMs: number,
    minDurationMs: number,
    minRounds: number
  ): Promise<number> {
    const result = await this.pool.query<{ wins: number }>(
      `SELECT COUNT(*)::int AS wins
         FROM player_game_results
        WHERE user_id = $1 AND mode = 'sp' AND difficulty = $2 AND placement <= 2
          AND completed_at >= $3 AND completed_at < $4
          AND duration_ms IS NOT NULL AND duration_ms >= $5
          AND round_count >= $6`,
      [userId, difficulty, sinceMs, untilMs, minDurationMs, minRounds]
    );
    return Number(result.rows[0]?.wins ?? 0);
  }

  async countMpFinishedSince(userId: string, sinceMs: number, untilMs: number): Promise<number> {
    const result = await this.pool.query<{ games: number }>(
      `SELECT COUNT(*)::int AS games
         FROM player_game_results
        WHERE user_id = $1 AND mode = 'mp'
          AND completed_at >= $2 AND completed_at < $3`,
      [userId, sinceMs, untilMs]
    );
    return Number(result.rows[0]?.games ?? 0);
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
    // `variant IS NULL` (standard) vs `variant = $8` (speciālā) — NULL nav salīdzināms ar `=`.
    const variantClause = variant === null ? "variant IS NULL" : "variant = $8";
    const params =
      variant === null
        ? [userId, difficulty, placementMax, exactRounds, sinceMs, untilMs, minDurationMs]
        : [userId, difficulty, placementMax, exactRounds, sinceMs, untilMs, minDurationMs, variant];
    const result = await this.pool.query<{ wins: number }>(
      `SELECT COUNT(*)::int AS wins
         FROM player_game_results
        WHERE user_id = $1 AND mode = 'sp' AND difficulty = $2 AND placement <= $3
          AND round_count = $4
          AND completed_at >= $5 AND completed_at < $6
          AND duration_ms IS NOT NULL AND duration_ms >= $7
          AND ${variantClause}`,
      params
    );
    return Number(result.rows[0]?.wins ?? 0);
  }

  async getPlayerGameStats(userId: string): Promise<readonly GameStatsAggregateRow[]> {
    const result = await this.pool.query<GameResultsAggRow>(
      `SELECT mode, difficulty, placement,
              id IN (${ratedGamesSql("$1")}) AS rated,
              COUNT(*)::int          AS games,
              SUM(bid_met)::int      AS bid_met,
              SUM(bid_exceeded)::int AS bid_exceeded,
              SUM(bid_missed)::int   AS bid_missed
         FROM player_game_results
        WHERE user_id = $1
        GROUP BY mode, difficulty, placement, rated`,
      [userId]
    );
    return result.rows.map((row) => ({
      mode: row.mode as GameStatsAggregateRow["mode"],
      difficulty: (row.difficulty ?? null) as GameStatsAggregateRow["difficulty"],
      placement: Number(row.placement),
      rated: row.rated,
      games: Number(row.games),
      bidMet: Number(row.bid_met),
      bidExceeded: Number(row.bid_exceeded),
      bidMissed: Number(row.bid_missed)
    }));
  }

  async getResultsByWeek(userId: string, firstWeek: number): Promise<readonly WeekResultsRow[]> {
    const result = await this.pool.query<WeekResultsDbRow>(resultsByWeekSql("$"), [userId, firstWeek]);
    return result.rows.map(rowToWeekResults);
  }

  async getBidStats(userId: string): Promise<readonly BidStatsRow[]> {
    const result = await this.pool.query<BidStatsRow>(bidStatsSql("$1"), [userId]);
    return result.rows;
  }

  async getGameResultOwner(id: string): Promise<string | undefined> {
    const result = await this.pool.query<{ user_id: string }>(
      `SELECT user_id FROM player_game_results WHERE id = $1`,
      [id]
    );
    return result.rows[0]?.user_id;
  }

  async countFinishedGames(userId: string, from: number, to: number): Promise<number> {
    const result = await this.pool.query<{ games: string }>(countFinishedGamesSql("$"), [userId, from, to]);
    return Number(result.rows[0]!.games);
  }

  async listPlayedDays(userId: string, from: number): Promise<readonly string[]> {
    const result = await this.pool.query<{ day: string }>(playedDaysSql("$"), [userId, from]);
    return result.rows.map(rowToPlayedDay);
  }

  async countServerGames(userId: string): Promise<number> {
    const result = await this.pool.query<{ games: string }>(countServerGamesSql("$"), [userId]);
    return Number(result.rows[0]!.games);
  }

  async startSoloGame(game: NewSoloGame, now: number): Promise<void> {
    await this.inTransaction(async (client) => {
      // One start of an account at a time: two at once would each leave two open games and add their own.
      await client.query(`SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, [game.userId]);
      await client.query(removeOpenSoloGamesSql("$"), removalOf(game, now));
      await client.query(addSoloGameSql("$"), columnsOf(game, now));
    });
  }

  async findSoloGame(userId: string, id: string): Promise<SoloGame | undefined> {
    const found = await this.pool.query<SoloGameRow>(findSoloGameSql("$"), [userId, id]);
    return found.rows[0] && rowToSoloGame(found.rows[0]);
  }

  async finishSoloGame(userId: string, id: string, place: number, now: number): Promise<SoloGame | undefined> {
    await this.pool.query(finishSoloGameSql("$"), [userId, id, place, now]);
    return this.findSoloGame(userId, id);
  }

  async ensurePyramidDay(day: PyramidDayRecord): Promise<PyramidDayRecord> {
    await this.pool.query(addPyramidDaySql("$"), dayColumns(day));
    return (await this.findPyramidDay(day.day))!;
  }

  async findPyramidDay(day: string): Promise<PyramidDayRecord | undefined> {
    const found = await this.pool.query<PyramidDayRow>(findPyramidDaySql("$"), [day]);
    return found.rows[0] && rowToPyramidDay(found.rows[0]);
  }

  async openPyramidRun(userId: string, day: string, now: number): Promise<PyramidRun> {
    const opened = await this.pool.query<PyramidRunRow>(openPyramidRunSql("$"), [userId, day, now]);
    return rowToPyramidRun(opened.rows[0]!);
  }

  async findPyramidRun(userId: string, day: string): Promise<PyramidRun | undefined> {
    const found = await this.pool.query<PyramidRunRow>(findPyramidRunSql("$"), [userId, day]);
    return found.rows[0] && rowToPyramidRun(found.rows[0]);
  }

  async settlePyramidRun(settlement: PyramidSettlement): Promise<SettledPyramidRun | undefined> {
    return this.inTransaction(
      async (client) => {
        // The coins first: that holds the wallet, so of two at once the second finds the day paid and the first's result.
        const paid = await applyLedgerIn(client, clearingEntry(settlement));
        await client.query(clearPyramidRunSql("$"), resultColumns(settlement));
        const found = await client.query<PyramidRunRow>(findPyramidRunSql("$"), [settlement.userId, settlement.day]);
        return settledRun(found.rows[0] && rowToPyramidRun(found.rows[0]), paid);
      },
      (settled) => settled !== undefined
    );
  }

  async listPyramidTop(day: string, limit: number): Promise<readonly PyramidListEntry[]> {
    const { rows } = await this.pool.query<PyramidPlaceRow>(pyramidTopSql("$"), [day, limit]);
    const keys = await Promise.all(rows.map((row) => this.publicKeyOf(row.user_id, row.public_key)));
    return rows.flatMap((row, n) => (keys[n] === undefined ? [] : [rowToPyramidEntry(row, keys[n])]));
  }

  async pyramidPlace(userId: string, day: string): Promise<number | undefined> {
    const found = await this.pool.query<Pick<PyramidPlaceRow, "place">>(pyramidPlaceSql("$"), [day, userId]);
    return found.rows[0] && Number(found.rows[0].place);
  }

  async settleWheelSpin(spin: DrawnWheelSpin, now: number): Promise<SettledWheelSpin> {
    return this.inTransaction(async (client) => {
      // The wallet first, as for every movement of coins: of two at once the second waits here, and is given the first's spin.
      await holdWallet(client, spin.userId, now);
      const kept = await client.query<WheelSpinRow>(keepWheelSpinSql("$"), spinColumns(spin, now));
      const stored = rowToWheelSpin(kept.rows[0]!);
      return settledSpin(stored, await applyLedgerIn(client, prizeEntry(spin, stored, now)));
    });
  }

  async findWheelSpin(userId: string, ref: string): Promise<WheelSpin | undefined> {
    const found = await this.pool.query<WheelSpinRow>(findWheelSpinSql("$"), [userId, ref]);
    return found.rows[0] && rowToWheelSpin(found.rows[0]);
  }

  async listWheelSpins(userId: string, day: string): Promise<readonly WheelSpin[]> {
    const { rows } = await this.pool.query<WheelSpinRow>(listWheelSpinsSql("$"), [userId, day]);
    return rows.map(rowToWheelSpin);
  }

  async wheelDays(userId: string): Promise<number> {
    return this.countOfWheel(wheelDaysSql("$"), userId);
  }

  async goldenSpinsUsed(userId: string): Promise<number> {
    return this.countOfWheel(goldenSpinsUsedSql("$"), userId);
  }

  private async countOfWheel(sql: string, userId: string): Promise<number> {
    const { rows } = await this.pool.query<WheelCountRow>(sql, [userId]);
    return Number(rows[0]!.total);
  }

  async getLeaderboard(limit: number, minGames: number): Promise<readonly LeaderboardEntryRecord[]> {
    // CTE: win_rate kā double precision PIRMS ranžēšanas (nedrīkst aliasu ORDER BY
    // iekšā ROW_NUMBER). LEFT JOIN preferences + COALESCE → bez backfill veciem kontiem.
    const result = await this.pool.query<LeaderboardRow>(
      `${PG_LEADERBOARD_CTE}
       SELECT ${LEADERBOARD_RANK_EXPR} AS leaderboard_rank, ${LEADERBOARD_COLUMNS}
       FROM eligible
       ORDER BY leaderboard_rank
       LIMIT $2`,
      [minGames, limit]
    );
    const entries = await Promise.all(result.rows.map((row) => this.toLeaderboardEntry(row)));
    return entries.filter((entry) => entry !== undefined);
  }

  async getUserRank(userId: string, minGames: number): Promise<LeaderboardEntryRecord | null> {
    // Ranžē VISU kvalificēto kopu (globālā vieta), tikai pēc tam filtrē lietotāju.
    const result = await this.pool.query<LeaderboardRow>(
      `${PG_LEADERBOARD_CTE},
       ranked AS (
         SELECT ${LEADERBOARD_RANK_EXPR} AS leaderboard_rank, ${LEADERBOARD_COLUMNS}
         FROM eligible
       )
       SELECT * FROM ranked WHERE user_id = $2`,
      [minGames, userId]
    );
    return (await this.toLeaderboardEntry(result.rows[0])) ?? null;
  }

  async getRankedSnapshot(minGames: number): Promise<readonly RankSnapshotRecord[]> {
    const result = await this.pool.query<{ leaderboard_rank: string; user_id: string }>(
      `${PG_LEADERBOARD_CTE}
       SELECT ${LEADERBOARD_RANK_EXPR} AS leaderboard_rank, user_id
       FROM eligible
       ORDER BY leaderboard_rank`,
      [minGames]
    );
    return result.rows.map((row) => ({ userId: row.user_id, rank: Number(row.leaderboard_rank) }));
  }

  async setUserLanguage(
    userId: string,
    language: AccountLanguage,
    updatedAt: number
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO user_preferences (user_id, language, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET
         language   = EXCLUDED.language,
         updated_at = EXCLUDED.updated_at`,
      [userId, language, updatedAt]
    );
  }

  async getUserLanguage(userId: string): Promise<AccountLanguage | undefined> {
    const result = await this.pool.query<{ language: AccountLanguage }>(
      `SELECT language FROM user_preferences WHERE user_id = $1`,
      [userId]
    );
    return result.rows[0]?.language;
  }

  // --- AdminStore: spēlētāju lasīšana (Fāze 1) ---

  async searchPlayers(
    query: string | undefined,
    limit: number,
    offset: number
  ): Promise<readonly AdminPlayerRow[]> {
    const lim = clampLimit(limit);
    const off = Math.max(0, Math.trunc(offset));
    const base =
      `SELECT u.id, u.username, u.email, u.avatar, u.created_at,
              (${lastLoginSql("u.id")}) AS last_login_at
         FROM users u`;
    // Output alias kā ATSEVIŠĶS ORDER BY termins ar `DESC NULLS LAST` — validi SQLite+PG.
    const order = `ORDER BY last_login_at DESC NULLS LAST, u.created_at DESC`;
    const trimmed = query?.trim();
    let result: QueryResult<AdminPlayerSearchRow>;
    if (trimmed === undefined || trimmed === "") {
      result = await this.pool.query<AdminPlayerSearchRow>(`${base} ${order} LIMIT $1 OFFSET $2`, [lim, off]);
    } else {
      const like = `%${escapeLike(trimmed.toLowerCase())}%`;
      result = await this.pool.query<AdminPlayerSearchRow>(
        `${base}
          WHERE u.id = $1
             OR u.username_norm LIKE $2 ESCAPE '\\'
             OR (u.email_norm IS NOT NULL AND u.email_norm LIKE $2 ESCAPE '\\')
          ${order} LIMIT $3 OFFSET $4`,
        [trimmed, like, lim, off]
      );
    }
    return result.rows.map(rowToAdminPlayer);
  }

  async getPlayerLastLogin(userId: string): Promise<number | undefined> {
    const result = await this.pool.query<LastLoginRow>(lastLoginSql("$1"), [userId]);
    return lastLoginOf(result.rows[0]!);
  }

  async getPlayerLoginHistory(
    userId: string,
    limit: number,
    offset: number
  ): Promise<readonly LoginAttemptView[]> {
    const result = await this.pool.query<LoginAttemptRow>(
      `SELECT id, ip, user_agent, source, success, created_at
         FROM login_attempts WHERE user_id = $1
        ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [userId, clampLimit(limit), Math.max(0, Math.trunc(offset))]
    );
    return result.rows.map(rowToLoginAttempt);
  }

  async countPlayerLoginAttempts(userId: string): Promise<LoginAttemptCounts> {
    const result = await this.pool.query<{ total: string | number; failed: string | number | null }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed
         FROM login_attempts WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
    return { total: Number(row?.total ?? 0), failed: Number(row?.failed ?? 0) };
  }

  // --- AdminStore (admin-panel-plan.md, Fāze 0) ---

  async createAdminSession(record: AdminSessionRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO admin_sessions
         (token_hash, created_at, last_used_at, expires_at, revoked_at, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (token_hash) DO NOTHING`,
      [
        record.tokenHash,
        record.createdAt,
        record.lastUsedAt,
        record.expiresAt,
        record.revokedAt ?? null,
        record.ip ?? null,
        record.userAgent ?? null
      ]
    );
  }

  async getAdminSession(tokenHash: string): Promise<AdminSessionRecord | undefined> {
    const result = await this.pool.query<AdminSessionRow>(
      `SELECT token_hash, created_at, last_used_at, expires_at, revoked_at, ip, user_agent
         FROM admin_sessions WHERE token_hash = $1`,
      [tokenHash]
    );
    const row = result.rows[0];
    return row ? rowToAdminSession(row) : undefined;
  }

  async touchAdminSession(tokenHash: string, lastUsedAt: number, expiresAt: number): Promise<boolean> {
    const touched = await this.pool.query(
      `UPDATE admin_sessions SET last_used_at = $2, expires_at = $3
        WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [tokenHash, lastUsedAt, expiresAt]
    );
    return touched.rowCount === 1;
  }

  async revokeAdminSession(tokenHash: string, revokedAt: number): Promise<void> {
    await this.pool.query(`UPDATE admin_sessions SET revoked_at = $2 WHERE token_hash = $1`, [
      tokenHash,
      revokedAt
    ]);
  }

  async deleteExpiredAdminSessions(now: number): Promise<void> {
    await this.pool.query(`DELETE FROM admin_sessions WHERE expires_at <= $1`, [now]);
  }

  async createAdminLoginCode(record: AdminLoginCodeRecord): Promise<void> {
    // Singleton rinda (viens aktīvs izaicinājums): atomisks upsert aizvieto iepriekšējo
    // kodu un atiestata attempts/consumed_at. Viena statement → nav race ar paralēlu login.
    await this.pool.query(
      `INSERT INTO admin_login_codes (id, code_hash, created_at, expires_at, attempts, consumed_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         code_hash   = EXCLUDED.code_hash,
         created_at  = EXCLUDED.created_at,
         expires_at  = EXCLUDED.expires_at,
         attempts    = EXCLUDED.attempts,
         consumed_at = EXCLUDED.consumed_at`,
      [
        ADMIN_LOGIN_CODE_ID,
        record.codeHash,
        record.createdAt,
        record.expiresAt,
        record.attempts,
        record.consumedAt ?? null
      ]
    );
  }

  async consumeAdminLoginCode(
    submittedCodeHash: string,
    now: number,
    maxAttempts: number
  ): Promise<AdminLoginCodeConsumeResult> {
    // Singleton rinda + FOR UPDATE serializē paralēlus consume (kā SQLite sinhronā tx).
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query<{ code_hash: string; expires_at: string; attempts: string }>(
        `SELECT code_hash, expires_at, attempts FROM admin_login_codes
          WHERE id = $1 AND consumed_at IS NULL
          FOR UPDATE`,
        [ADMIN_LOGIN_CODE_ID]
      );
      const row = locked.rows[0];
      if (!row) {
        await client.query("COMMIT");
        return { status: "no_code" };
      }
      const consume = async (): Promise<void> => {
        await client.query(`UPDATE admin_login_codes SET consumed_at = $2 WHERE id = $1`, [
          ADMIN_LOGIN_CODE_ID,
          now
        ]);
      };
      if (Number(row.expires_at) <= now) {
        await consume();
        await client.query("COMMIT");
        return { status: "expired" };
      }
      const attempts = Number(row.attempts) + 1;
      if (attempts > maxAttempts) {
        await consume();
        await client.query("COMMIT");
        return { status: "locked" };
      }
      if (timingSafeEqualHex(row.code_hash, submittedCodeHash)) {
        await consume();
        await client.query("COMMIT");
        return { status: "ok" };
      }
      await client.query(`UPDATE admin_login_codes SET attempts = $2 WHERE id = $1`, [
        ADMIN_LOGIN_CODE_ID,
        attempts
      ]);
      await client.query("COMMIT");
      return { status: "invalid" };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async deleteExpiredAdminLoginCodes(now: number): Promise<void> {
    await this.pool.query(`DELETE FROM admin_login_codes WHERE expires_at <= $1`, [now]);
  }

  async appendAdminAudit(entry: AdminAuditEntry): Promise<void> {
    await this.pool.query(
      `INSERT INTO admin_audit_log
         (id, action, target_type, target_id, summary, diff_json, ip, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        entry.id,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.summary,
        entry.diff === undefined ? null : JSON.stringify(entry.diff),
        entry.ip ?? null,
        entry.createdAt
      ]
    );
  }

  async listAdminAudit(limit: number, offset: number): Promise<readonly AdminAuditListEntry[]> {
    const result = await this.pool.query<AdminAuditRow>(
      `SELECT a.id, a.action, a.target_type, a.target_id, a.summary, a.diff_json, a.ip, a.created_at, u.username AS target_name
         FROM admin_audit_log a LEFT JOIN users u ON a.target_type = 'player' AND u.id = a.target_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $1 OFFSET $2`,
      [clampLimit(limit), Math.max(0, Math.trunc(offset))]
    );
    return result.rows.map(rowToAdminAudit);
  }

  async appendLoginAttempt(record: LoginAttemptRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO login_attempts
         (id, user_id, username_tried, ip, user_agent, source, success, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        record.id,
        record.userId ?? null,
        record.usernameTried,
        record.ip ?? null,
        record.userAgent ?? null,
        record.source,
        record.success ? 1 : 0,
        record.createdAt
      ]
    );
  }

  async createBan(record: BanRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO bans
         (id, user_id, ip, reason, kind, duration_label, expires_at, created_at, revoked_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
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
      ]
    );
  }

  async listBans(limit: number, offset: number): Promise<readonly BanListEntry[]> {
    const result = await this.pool.query<BanRow>(
      `SELECT b.*, u.username FROM (${BAN_SELECT}) b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC, b.id DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return result.rows.map(rowToBan);
  }

  async getBanById(id: string): Promise<BanRecord | undefined> {
    const result = await this.pool.query<BanRow>(`${BAN_SELECT} WHERE id = $1`, [id]);
    return result.rows[0] ? rowToBan(result.rows[0]) : undefined;
  }

  async revokeBan(id: string, now: number): Promise<boolean> {
    // Atsauc TIKAI aktīvu banu (nav atsaukts UN nav beidzies); jau-beidzies → `false` (not_active).
    const result = await this.pool.query(
      `UPDATE bans SET revoked_at = $1
         WHERE id = $2 AND revoked_at IS NULL AND (kind = 'permanent' OR expires_at > $1)`,
      [now, id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async findActiveUserBan(userId: string, now: number): Promise<BanRecord | undefined> {
    const result = await this.pool.query<BanRow>(
      `${BAN_SELECT} WHERE user_id = $1 AND ${isActiveBan("$2")} ORDER BY created_at DESC LIMIT 1`,
      [userId, now]
    );
    return result.rows[0] ? rowToBan(result.rows[0]) : undefined;
  }

  async findActiveIpBan(ip: string, now: number): Promise<BanRecord | undefined> {
    const result = await this.pool.query<BanRow>(
      `${BAN_SELECT} WHERE ip IS NOT NULL AND ${isActiveBan("$1")} ORDER BY created_at DESC`,
      [now]
    );
    return result.rows.map(rowToBan).find((ban) => ban.ip === ip);
  }

  async addBlockedWord(word: string, now: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO chat_blocked_words (word, created_at) VALUES ($1, $2)
       ON CONFLICT (word) DO NOTHING`,
      [word, now]
    );
  }

  async removeBlockedWord(word: string): Promise<void> {
    await this.pool.query(`DELETE FROM chat_blocked_words WHERE word = $1`, [word]);
  }

  async listBlockedWords(): Promise<readonly string[]> {
    const result = await this.pool.query<{ word: string }>(
      `SELECT word FROM chat_blocked_words ORDER BY word ASC`
    );
    return result.rows.map((r) => r.word);
  }

  // --- Analītika (Fāze 4A) ---

  private async scalar(sql: string, params: Array<string | number> = []): Promise<number> {
    const result = await this.pool.query<{ v: string | number }>(sql, params);
    return result.rows[0] ? Number(result.rows[0].v) : 0;
  }

  async countUsers(): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM users`);
  }

  async countNewUsers(sinceMs: number): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM users WHERE created_at >= $1`, [sinceMs]);
  }

  async countActiveUsers(sinceMs: number): Promise<number> {
    return this.scalar(
      `SELECT COUNT(DISTINCT user_id) AS v FROM login_attempts
         WHERE success = 1 AND user_id IS NOT NULL AND created_at >= $1`,
      [sinceMs]
    );
  }

  async countMatches(): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM matches`);
  }

  async sumCoins(): Promise<AllCoins> {
    return rowToAllCoins((await this.pool.query<Record<keyof AllCoins, string>>(allCoinsSql)).rows[0]!);
  }

  async countActiveBans(now: number): Promise<number> {
    return this.scalar(`SELECT COUNT(*) AS v FROM bans WHERE ${isActiveBan("$1")}`, [now]);
  }

  private async dailyCounts(sql: string, sinceMs: number): Promise<readonly DailyCount[]> {
    const result = await this.pool.query<{ day: string | number; c: string | number }>(sql, [sinceMs]);
    return result.rows.map((r) => ({ day: Number(r.day), count: Number(r.c) }));
  }

  async dailyRegistrations(sinceMs: number): Promise<readonly DailyCount[]> {
    return this.dailyCounts(
      `SELECT created_at / 86400000 AS day, COUNT(*) AS c FROM users
         WHERE created_at >= $1 GROUP BY day ORDER BY day ASC`,
      sinceMs
    );
  }

  async dailyLogins(sinceMs: number): Promise<readonly DailyCount[]> {
    return this.dailyCounts(dailyLoginsSql("$1"), sinceMs);
  }

  // --- Visits ---

  async countVisit(count: VisitCount): Promise<void> {
    await this.pool.query(countVisitSql("$"), visitColumns(count));
  }

  async visitsBy(dimension: VisitDimension, { sinceDay, without }: VisitWindow): Promise<readonly VisitGroup[]> {
    return (await this.pool.query<VisitGroupRow>(visitsBySql(dimension, "$"), [sinceDay, without])).rows.map(rowToVisitGroup);
  }

  async visitGames({ sinceDay, without }: VisitWindow): Promise<readonly GameCount[]> {
    return (await this.pool.query<GameCountRow>(visitGamesSql("$"), [sinceDay, without])).rows.map(rowToGameCount);
  }

  async coinFlows(sinceMs: number): Promise<readonly CoinFlow[]> {
    return (await this.pool.query<CoinFlowRow>(coinFlowsSql("$1"), [sinceMs])).rows.map(rowToCoinFlow);
  }

  // --- Segmenti (Fāze 4A.2) ---

  async listNewPlayers(sinceMs: number, limit: number): Promise<readonly SegmentPlayer[]> {
    const result = await this.pool.query<SegmentPlayerRow>(
      `SELECT id, username, created_at FROM users
         WHERE created_at >= $1 ORDER BY created_at DESC LIMIT $2`,
      [sinceMs, clampLimit(limit)]
    );
    return result.rows.map(rowToSegmentPlayer);
  }

  async listInactivePlayers(beforeMs: number, limit: number): Promise<readonly SegmentPlayer[]> {
    const result = await this.pool.query<SegmentPlayerRow>(
      `SELECT id, username, created_at FROM users u
         WHERE NOT EXISTS (
           SELECT 1 FROM login_attempts la
            WHERE la.user_id = u.id AND la.success = 1 AND la.created_at >= $1
         )
         ORDER BY created_at ASC LIMIT $2`,
      [beforeMs, clampLimit(limit)]
    );
    return result.rows.map(rowToSegmentPlayer);
  }

  async listSuspiciousPlayers(
    sinceMs: number,
    minFailed: number,
    limit: number
  ): Promise<readonly SuspiciousPlayer[]> {
    const result = await this.pool.query<{ id: string; username: string; failed: string | number }>(
      `SELECT u.id, u.username, COUNT(*) AS failed
         FROM login_attempts la JOIN users u ON u.id = la.user_id
        WHERE la.success = 0 AND la.created_at >= $1
        GROUP BY u.id, u.username HAVING COUNT(*) >= $2
        ORDER BY failed DESC LIMIT $3`,
      [sinceMs, minFailed, clampLimit(limit)]
    );
    return result.rows.map((r) => ({
      id: r.id,
      username: r.username,
      failedAttempts: Number(r.failed)
    }));
  }

  async successfulLoginUserIps(sinceMs: number, limit: number): Promise<readonly LoginUserIp[]> {
    const result = await this.pool.query<{ user_id: string; ip: string }>(
      `SELECT DISTINCT user_id, ip FROM login_attempts
         WHERE success = 1 AND user_id IS NOT NULL AND ip IS NOT NULL AND created_at >= $1
         ORDER BY user_id, ip LIMIT $2`,
      [sinceMs, clampGeoLimit(limit)]
    );
    return result.rows.map((r) => ({ userId: r.user_id, ip: r.ip }));
  }

  async successfulLoginUserAgents(sinceMs: number, limit: number): Promise<readonly LoginUserAgent[]> {
    const result = await this.pool.query<{ user_id: string; user_agent: string | null }>(
      `SELECT DISTINCT user_id, user_agent FROM login_attempts
         WHERE success = 1 AND user_id IS NOT NULL AND created_at >= $1
         ORDER BY user_id, user_agent LIMIT $2`,
      [sinceMs, clampGeoLimit(limit)]
    );
    return result.rows.map((r) => ({ userId: r.user_id, userAgent: r.user_agent ?? undefined }));
  }

  // --- Eksports (Fāze 4B.2; pilns, bez limita) ---

  async exportUserLedger(userId: string): Promise<readonly LedgerEntryView[]> {
    const result = await this.pool.query<{
      id: string;
      delta: string | number;
      reason: string;
      ref: string;
      created_at: string | number;
    }>(
      `SELECT id, delta, reason, ref, created_at FROM coin_ledger
         WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return result.rows.map((r) => ({
      id: r.id,
      delta: Number(r.delta),
      reason: r.reason,
      ref: r.ref,
      createdAt: Number(r.created_at)
    }));
  }

  async exportUserLoginHistory(userId: string): Promise<readonly LoginAttemptView[]> {
    const result = await this.pool.query<LoginAttemptRow>(
      `SELECT id, ip, user_agent, source, success, created_at FROM login_attempts
         WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return result.rows.map(rowToLoginAttempt);
  }

  async exportUserBans(userId: string): Promise<readonly BanRecord[]> {
    const result = await this.pool.query<BanRow>(
      `${BAN_SELECT} WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return result.rows.map(rowToBan);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

interface MatchRow {
  readonly match_id: string;
  readonly seed: string;
  readonly number_of_rounds: number | string;
  readonly players_json: unknown;
  readonly started_at: number | string;
  readonly lightning_seats?: unknown;
  readonly eye_teams?: unknown;
}

interface MatchSummaryRow extends MatchRow {
  readonly finished_at: number | string | null;
  readonly winner_player_id: string | null;
  readonly event_count: number | string;
}

interface EventRow {
  readonly seq: number | string;
  readonly event_json: unknown;
}

interface PlayerStatsRow {
  readonly player_id: string;
  readonly games_played: number | string;
  readonly games_won: number | string;
  readonly updated_at: number | string;
}

interface ChatRow {
  readonly id: string;
  readonly author_display_id: string;
  readonly text: string;
  readonly server_now: number | string;
}

interface PlayerSessionRow {
  readonly player_id: string;
  readonly reconnect_token: string;
  readonly display_id: string;
  readonly updated_at: number | string;
}

interface RoomLeaseRow {
  readonly room_id: string;
  readonly owner_instance_id: string;
  readonly expires_at: number | string;
  readonly updated_at: number | string;
}

interface FanoutBacklogRow {
  readonly rows: number | string;
  readonly oldest_created_at: number | string;
}

interface TableSizeRow {
  readonly name: string;
  readonly rows: number | string;
  readonly bytes: number | string;
}

function rowToMatchStarted(row: MatchRow): MatchStartedRecord {
  return {
    matchId: row.match_id,
    seed: row.seed,
    numberOfRounds: Number(row.number_of_rounds),
    players: parseJsonValue<MatchStartedRecord["players"]>(row.players_json),
    startedAt: Number(row.started_at),
    ...(row.lightning_seats ? { lightningSeats: parseJsonValue<MatchStartedRecord["lightningSeats"]>(row.lightning_seats) } : {}),
    ...(row.eye_teams ? { eyeTeams: parseJsonValue<MatchStartedRecord["eyeTeams"]>(row.eye_teams) } : {})
  };
}

function parseJsonValue<T>(value: unknown): T {
  if (typeof value === "string") {
    return JSON.parse(value) as T;
  }
  return value as T;
}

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

function rowToRoomLease(row: RoomLeaseRow | undefined): RoomLeaseRecord | undefined {
  if (!row) {
    return undefined;
  }
  return {
    roomId: row.room_id,
    ownerInstanceId: row.owner_instance_id,
    expiresAt: Number(row.expires_at),
    updatedAt: Number(row.updated_at)
  };
}

function normalizeLeaseTtl(ttlMs: number): number {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error("Room lease ttlMs must be a positive finite number.");
  }
  return Math.floor(ttlMs);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { readonly code?: unknown }).code === "23505"
  );
}

const USER_SELECT = `SELECT id, username, username_norm, email, email_norm, password_hash, avatar, created_at, updated_at, public_key FROM users`;
/** One statement for both kinds of address: see `AuthStore.findAvatarPicture`. */
const AVATAR_PICTURE_SQL = `SELECT a.content_type, a.bytes FROM users u JOIN user_avatars a ON a.user_id = u.id WHERE u.id = $1 OR u.public_key = $1`;
/** The small copy where it is of the picture there now, else that picture. One statement for both kinds of address, as above. */
const smallAvatarSql = (size: SmallAvatarSize): string => `SELECT a.user_id, a.content_type, a.updated_at, a.small_of = a.updated_at AS kept,
  CASE WHEN a.small_of = a.updated_at THEN a.bytes_${size} ELSE a.bytes END AS bytes
  FROM users u JOIN user_avatars a ON a.user_id = u.id WHERE u.id = $1 OR u.public_key = $1`;

interface SmallAvatarRow {
  readonly user_id: string;
  readonly content_type: string;
  readonly updated_at: number | string;
  readonly kept: boolean | null;
  readonly bytes: Buffer;
}

interface UserRow {
  readonly id: string;
  readonly username: string;
  readonly username_norm: string;
  readonly email: string | null;
  readonly email_norm: string | null;
  readonly password_hash: string;
  readonly avatar: string;
  readonly created_at: number | string;
  readonly updated_at: number | string;
  readonly public_key: string | null;
}

interface AuthTokenRow {
  readonly token_hash: string;
  readonly user_id: string;
  readonly created_at: number | string;
  readonly last_used_at: number | string;
  readonly expires_at: number | string;
}

interface UserStatsRow {
  readonly user_id: string;
  readonly games_played: number | string;
  readonly wins: number | string;
  readonly losses: number | string;
  readonly updated_at: number | string;
}

/** Agregāta rinda no `player_game_results` GROUP BY (pg var atgriezt skaitļus kā string). */
interface GameResultsAggRow {
  readonly mode: string;
  readonly difficulty: string | null;
  readonly placement: number | string;
  readonly rated: boolean;
  readonly games: number | string;
  readonly bid_met: number | string;
  readonly bid_exceeded: number | string;
  readonly bid_missed: number | string;
}

/**
 * Leaderboard ranžēšanas kārtība (tie-break): identiska SQLite pusei (paritāte) —
 * win rate DESC, tad wins, games, username, un kā pēdējais STABILAIS `user_id`.
 */
const LEADERBOARD_ORDER =
  "win_rate DESC, wins DESC, games_played DESC, username ASC, user_id ASC";
const LEADERBOARD_RANK_EXPR = `ROW_NUMBER() OVER (ORDER BY ${LEADERBOARD_ORDER})`;
const LEADERBOARD_COLUMNS =
  "user_id, public_key, username, avatar, avatar_version, wins, losses, games_played, win_rate, language, updated_at";
/** `eligible` CTE (PG): win_rate kā double precision; games_played >= $1. */
const PG_LEADERBOARD_CTE = `WITH eligible AS (
  SELECT u.id AS user_id, u.public_key, u.username, u.avatar, u.updated_at AS avatar_version,
         us.wins, us.losses, us.games_played,
         (us.wins::double precision / us.games_played) AS win_rate,
         COALESCE(p.language, 'en') AS language,
         us.updated_at
  FROM user_stats us
  JOIN users u ON u.id = us.user_id
  LEFT JOIN user_preferences p ON p.user_id = u.id
  WHERE us.games_played >= $1
)`;

interface LeaderboardRow {
  readonly leaderboard_rank: number | string;
  readonly user_id: string;
  readonly public_key: string | null;
  readonly username: string;
  readonly avatar: string;
  readonly avatar_version: number | string;
  readonly wins: number | string;
  readonly losses: number | string;
  readonly games_played: number | string;
  readonly win_rate: number | string;
  readonly language: AccountLanguage;
  readonly updated_at: number | string;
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

interface AdminSessionRow {
  readonly token_hash: string;
  readonly created_at: number | string;
  readonly last_used_at: number | string;
  readonly expires_at: number | string;
  readonly revoked_at: number | string | null;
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
  readonly diff_json: unknown;
  readonly ip: string | null;
  readonly created_at: number | string;
}

function rowToAdminAudit(row: AdminAuditRow): AdminAuditListEntry {
  return {
    id: row.id,
    action: row.action,
    targetType: row.target_type ?? undefined,
    targetId: row.target_id ?? undefined,
    targetName: row.target_name ?? undefined,
    summary: row.summary,
    diff: row.diff_json === null ? undefined : parseJsonValue<unknown>(row.diff_json),
    ip: row.ip ?? undefined,
    createdAt: Number(row.created_at)
  };
}

/** Bana kolonnu saraksts. */
const BAN_SELECT = `SELECT id, user_id, ip, reason, kind, duration_label, expires_at,
  created_at, revoked_at, created_by FROM bans`;

interface BanRow extends QueryResultRow {
  readonly id: string;
  readonly user_id: string | null;
  /** Only in the list. */
  readonly username?: string | null;
  readonly ip: string | null;
  readonly reason: string;
  readonly kind: string;
  readonly duration_label: string;
  readonly expires_at: string | number | null;
  readonly created_at: string | number;
  readonly revoked_at: string | number | null;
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
  readonly created_at: number | string;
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
  readonly success: number | string;
  readonly created_at: number | string;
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

interface CoinFlowRow extends QueryResultRow {
  readonly reason: string;
  readonly inflow: string | number;
  readonly outflow: string | number;
  readonly players: string | number;
}

function rowToCoinFlow(row: CoinFlowRow): CoinFlow {
  return {
    reason: row.reason,
    inflow: Number(row.inflow),
    outflow: Number(row.outflow),
    players: Number(row.players)
  };
}

interface SegmentPlayerRow extends QueryResultRow {
  readonly id: string;
  readonly username: string;
  readonly created_at: number | string;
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
 * garuma; abi ir sha256 hex (64 rakstzīmes).
 */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

interface SpTokenRow extends QueryResultRow {
  readonly token: string;
  readonly user_id: string;
  readonly difficulty: string;
  readonly round_count: number | string;
  readonly variant: string | null;
  readonly issued_at: number | string;
}

/** Rinda → ieraksts. `difficulty`/`variant` rakstām tikai mēs paši, tāpēc tipam uzticamies. */
function toSpTokenRecord(row: SpTokenRow): SpTokenRecord {
  return {
    token: row.token,
    userId: row.user_id,
    difficulty: row.difficulty as SpTokenRecord["difficulty"],
    roundCount: Number(row.round_count),
    ...(row.variant === null ? {} : { variant: row.variant as NonNullable<SpTokenRecord["variant"]> }),
    issuedAt: Number(row.issued_at)
  };
}

interface EntryHoldRow extends QueryResultRow {
  readonly entry_id: string;
  readonly user_id: string;
  readonly room_id: string;
  readonly fee: number | string;
  readonly created_at: number | string;
}

/** Holds the account's wallet to the end of the caller's transaction, making its row if there is none. Returns the balance. */
async function holdWallet(client: PgPoolClient, userId: string, now: number): Promise<number> {
  await client.query(
    `INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, 0, $2)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, now]
  );
  const held = await client.query<{ balance: number }>(`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`, [userId]);
  return held.rows[0] ? Number(held.rows[0].balance) : 0;
}

/** One step of a script in its transaction. */
async function runSteps<T>(client: PgPoolClient, steps: Script<T>): Promise<T> {
  let step = steps.next();
  while (!step.done) step = steps.next(await takeStep(client, step.value));
  return step.value;
}

/** `run` in one transaction. An error, or a result `keep` says no to, takes back all it did. */
export async function inTransaction<T>(pool: Pick<PgPool, "connect">, run: (client: PgPoolClient) => Promise<T>, keep: (result: T) => boolean = () => true): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query(keep(result) ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** The deletion of an account (`hardDeleteUser`). Whatever `isDeletion` says no to must be rolled back. */
async function deleteIn(client: PgPoolClient, userId: string, farewell: Farewell): Promise<Deletion> {
  // The account's cups are held to the end: a cup that starts now waits for this, or this for it, and then sees it running.
  const cups = await client.query<{ state: string }>(`${accountCupsSql("$1")} FOR SHARE OF c`, [userId]);
  if (holdsAccount(cups.rows.map((row) => row.state))) return deletion("in_cup");
  // Then its team, the wallet and the account, in the order the ledger takes the last two: a donation's coins under way are taken
  // before this looks, and none are taken after it. A donation being opened waits for the account too (`openDonation`).
  const changed = await runSteps(client, leaveForGood(userId, farewell));
  if (changed === "moved") return deletion("moved");
  if (((await client.query(accountDonationsSql("$1"), [userId])).rowCount ?? 0) > 0) return deletion("in_cup");
  // Two who blocked each other share these rows, and the deletion of an account takes its own ones first: two deleted
  // at once would each hold what the other needs. In one order the later one waits. Friends share one row, so they do anyway.
  await client.query(`SELECT 1 FROM user_blocks WHERE user_id = $1 OR blocked_id = $1 ORDER BY user_id, blocked_id FOR UPDATE`, [userId]);
  await client.query(`UPDATE cup_donations SET display_name = $2 WHERE user_id = $1`, [userId, FORMER_PLAYER]);
  // PIRMS dzēšanas anonimizē piesaistītās login_attempts rindas (FK SET NULL anulē tikai
  // user_id, bet username_tried/ip/user_agent saglabātu PII — Codex/D5). Tad DELETE users.
  await client.query(
    `UPDATE login_attempts SET username_tried = '[deleted]', ip = NULL, user_agent = NULL
       WHERE user_id = $1`,
    [userId]
  );
  const result = await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
  return deletion((result.rowCount ?? 0) > 0 ? "deleted" : "not_found", changed);
}

async function takeStep(client: PgPoolClient, step: Step): Promise<unknown> {
  if ("wallet" in step) return holdWallet(client, step.wallet, step.now);
  if ("ledger" in step) return applyLedgerIn(client, step.ledger);
  return (await client.query(statementSql(step, "$"), step.values)).rows;
}

/** One spend in the caller's transaction. `insufficient_coins` must be rolled back. */
async function spendIn(client: PgPoolClient, input: SpendRecord): Promise<SpendResult> {
  // The wallet is held first, as for every movement of coins: of two requests at once the second reads what the first wrote.
  const balance = await holdWallet(client, input.userId, input.now);
  const before = await client.query<SpendRow>(
    `SELECT kind, item, price, target, created_at FROM store_spends WHERE user_id = $1 AND uuid = $2`,
    [input.userId, input.uuid]
  );
  if (before.rows[0] !== undefined) {
    return repeatedSpend(before.rows[0], input, balance);
  }
  const debit = await applyLedgerIn(client, spendEntry(input));
  if (!debit.ok) {
    return { status: "insufficient_coins" };
  }
  assertDebited(debit.applied, input);
  await client.query(
    `INSERT INTO store_spends (user_id, uuid, kind, item, price, target, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [input.userId, input.uuid, input.kind, input.item, input.price, input.target, input.now]
  );
  return { status: "paid", balance: debit.balance, paidAt: input.now };
}

function rowToOpenTicket(row: BossTicketRow | undefined): OpenBossTicket | undefined {
  const ticket = row && rowToBossTicket(row);
  return ticket?.status === "open" ? ticket : undefined;
}

async function saveBossTicket(client: PgPoolClient, userId: string, ticket: BossTicket): Promise<void> {
  await client.query(`UPDATE boss_tickets SET status = $3, starts = $4, started_at = $5, settled_at = $6, finished_at = $7 WHERE user_id = $1 AND id = $2`, [
    userId,
    ticket.id,
    ...changingColumns(ticket)
  ]);
}

/**
 * Viena naudas kustība izsaucēja transakcijā (`FOR UPDATE`, kā SQLite). Viena-statement
 * CTE nevar vienlaikus korekti apvienot funds-rejection (kas NEDRĪKST ierakstīt ledger) UN
 * idempotenci zem konkurences: bez bloķēšanas rodas vai nu read-then-write race, vai
 * ledger/balance nekonsekvence. `INSERT ON CONFLICT DO NOTHING` vispirms NODROŠINA rindu,
 * lai `SELECT ... FOR UPDATE` vienmēr to bloķē → serializē vienlaicīgas tā paša lietotāja
 * darbības (daudzinstanču Postgres droši). ROLLBACK (`ok: false`) atritina arī ensure-row.
 */
async function applyLedgerIn(client: PgPoolClient, entry: LedgerRow): Promise<ApplyLedgerResult> {
  const current = await holdWallet(client, entry.userId, entry.now);
  const existing = await client.query(
    `SELECT 1 FROM coin_ledger WHERE user_id = $1 AND reason = $2 AND ref = $3`,
    [entry.userId, entry.reason, entry.ref]
  );
  if ((existing.rowCount ?? 0) > 0) {
    // Atslēga jau piemērota — idempotents no-op.
    return { ok: true, applied: false, balance: current };
  }
  const next = current + entry.delta;
  if (next < (entry.minBalance ?? 0)) {
    return { ok: false, reason: "insufficient" };
  }
  await client.query(
    `INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [entry.id, entry.userId, entry.delta, entry.reason, entry.ref, entry.now]
  );
  await client.query(`UPDATE coin_balances SET balance = $2, updated_at = $3 WHERE user_id = $1`, [
    entry.userId,
    next,
    entry.now
  ]);
  return { ok: true, applied: true, balance: next };
}
