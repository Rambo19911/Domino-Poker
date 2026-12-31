import { PostgresStorage, type PgPoolOptions } from "./PostgresStorage.js";
import { SqliteStorage } from "./SqliteStorage.js";

export type {
  MatchEventRecord,
  MatchFinishedRecord,
  MatchSeatRecord,
  MatchStartedRecord,
  MatchSummaryRecord,
  PlayerStatsIncrementRecord,
  PlayerStatsRecord,
  StoragePort,
  UnfinishedMatch
} from "./StoragePort.js";
export { PostgresStorage } from "./PostgresStorage.js";
export type { DbHealthReport, PgPoolOptions } from "./PostgresStorage.js";
export { isBossTicketStore } from "./BossTicketStore.js";
export { FriendStore } from "./FriendStore.js";
export type { AskAnswer, FriendDeed, FriendList, FriendNews, FriendPerson, ReplyAnswer } from "./FriendStore.js";
export { LetterStore } from "./LetterStore.js";
export type { Answered, Between, LettersFrom, NewLetter, NewReport, OtherSide, Page, ReadLetters, ReportCopy, TalkReader, Written } from "./LetterStore.js";
export { ReferralStore } from "./ReferralStore.js";
export type { AccountReferrals, Claim, InviteBonus, Referral } from "./ReferralStore.js";
export { TeamChatStore } from "./TeamChatStore.js";
export type { Message, OwnChat, Reader, ReadUpTo, RequestOutcome, Said } from "./TeamChatStore.js";
export { isGranted, lastSight, TeamStore } from "./TeamStore.js";
export type { Answer, Applications, CoinRequest, Decline, Deposit, Deposited, DepositRefusal, Done, Founded, FoundRefusal, Gift, GiftRefusal, Grant, Granted, GrantRefusal, HandOver, HandOverRefusal, Invested, InvestRefusal, JoinRefusal, Left, LeaveRefusal, ListedTeam, Movement, NewTeam, Presence, Removal, Removed, RemoveRefusal, Requested, RequestRefusal, WalletFull } from "./TeamStore.js";
export { SwitchStore } from "./SwitchStore.js";
export type { SwitchChange } from "./SwitchStore.js";
export { VerdictStore } from "./VerdictStore.js";
export type { SavedVerdict, UnjudgedGame, Verdict, WeekTotal } from "./VerdictStore.js";
export { isFinishedGamesStore } from "./finishedGames.js";
export type { FinishedGamesStore } from "./finishedGames.js";
export { isCoinStore } from "./CoinStore.js";
export type {
  ApplyLedgerResult,
  CoinStore,
  LedgerEntryInput,
  LedgerReason,
  LedgerWriteReason,
  Spend,
  SpendResult
} from "./CoinStore.js";
export { PuzzleStore } from "./PuzzleStore.js";
export { isPyramidStore } from "./PyramidStore.js";
export type { PyramidDayRecord, PyramidListEntry, PyramidRun, PyramidSettlement, PyramidStore, SettledPyramidRun } from "./PyramidStore.js";
export { isSoloGameStore } from "./SoloGameStore.js";
export type { NewSoloGame, SoloGame, SoloGameStore } from "./SoloGameStore.js";
export { isWheelStore } from "./WheelStore.js";
export type { DrawnWheelSpin, SettledWheelSpin, WheelStore } from "./WheelStore.js";
export { isSlotStore, slotSpinRowToRecord } from "./SlotStore.js";
export type {
  SlotSpinRecord,
  SlotSpinRow,
  SlotSpinSettleInput,
  SlotSpinSettleResult,
  SlotStore
} from "./SlotStore.js";
export { MIGRATIONS, runMigrations } from "./migrations.js";
export type { Migration, MigratablePool, RunMigrationsOptions } from "./migrations.js";
export { InMemoryRoomLeaseStore, toLeaseRecord } from "./RoomLeaseStore.js";
export type { RoomLeaseRecord, RoomLeaseRequest, RoomLeaseStore } from "./RoomLeaseStore.js";
export { SqliteStorage } from "./SqliteStorage.js";
export { MatchPersistence } from "./MatchPersistence.js";
export type { MatchPersistenceOptions } from "./MatchPersistence.js";
export type {
  DurableSessionRecord,
  DurableSessionStore,
  NewDurableSessionRecord
} from "../sessions/DurableSessionStore.js";

/**
 * Atver persistences slāni no atrisinātā `databaseUrl` (sk. `config.ts`):
 * SQLite ceļi paliek lokāli, bet PostgreSQL URL izmanto kopīgas DB adapteri.
 * The caller names what it needs of the two (`StoragePort`, `ScriptRunner`), and need not know which one it got.
 */
export function openSqliteStorage(databaseUrl: string): SqliteStorage {
  return new SqliteStorage({ filename: databaseUrl });
}

export async function openStorage(
  databaseUrl: string,
  pgPoolOptions: PgPoolOptions = {}
): Promise<PostgresStorage | SqliteStorage> {
  if (isPostgresDatabaseUrl(databaseUrl)) {
    return PostgresStorage.open(databaseUrl, pgPoolOptions);
  }
  return openSqliteStorage(databaseUrl);
}

export function isPostgresDatabaseUrl(databaseUrl: string): boolean {
  return /^postgres(ql)?:\/\//iu.test(databaseUrl);
}
