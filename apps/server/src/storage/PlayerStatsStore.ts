/**
 * Padziļinātās spēlētāja statistikas glabātuves saskarne (sk.
 * `docs/TODO/player-stats-plan.md`). Atsevišķa "spēja" — kā `AuthStore`/`CoinStore` —
 * ko implementē GAN `SqliteStorage` (lokāli), GAN `PostgresStorage` (prod).
 *
 * Modelis: VIENA `player_game_results` tabula ar `mode` diskriminatoru un per-spēli
 * rindām. Idempotence pēc `id`:
 *   - SP = `sp:{gameToken}`   (viens tokens = viena spēle = viena rinda),
 *   - MP = `mp:{matchId}:{userId}`.
 * Agregātus aprēķina UZ LASĪŠANAS (GROUP BY); `PlayerStatsService` (ārpus storage)
 * tos komponē UI formā. Reģistrētiem lietotājiem; rezultāti nedzen ne balvas, ne
 * leaderboard — tāpēc SP klienta-ziņotie skaitļi ir pieņemami (sk. plānu).
 */

import { WEEKLY_TASK_PLACEMENT_MAX, type SpVariant } from "@domino-poker/shared";

/** Spēles režīms: single-player vai multiplayer. */
export type GameMode = "sp" | "mp";

/** SP botu grūtība (tikai SP; MP rindām `difficulty` ir `undefined`/NULL). */
export type GameDifficulty = "medium" | "hard" | "epic";

/** One round of a finished game: the bid, 0 to 7, and whether exactly that many tricks were taken. */
export interface PlayedRound {
  readonly bid: number;
  readonly made: boolean;
}

/** Viena pabeigta spēle, attiecināta uz reģistrētu lietotāju. */
export interface GameResultRecord {
  /** Idempotences atslēga: `sp:{gameToken}` vai `mp:{matchId}:{userId}`. */
  readonly id: string;
  readonly userId: string;
  readonly mode: GameMode;
  /** Tikai SP (medium|hard|epic); MP = `undefined`. */
  readonly difficulty?: GameDifficulty | undefined;
  /** Gala vieta 1..4. */
  readonly placement: number;
  /** Nospēlēto raundu skaits (> 0). */
  readonly roundCount: number;
  /** Raundi, kuros solījums izpildīts PRECĪZI (won == bid). */
  readonly bidMet: number;
  /** Raundi, kuros PĀRSNIEGTS (won > bid) → "nepasolīšana" (pārlieku piesardzīgs). */
  readonly bidExceeded: number;
  /** Raundi, kuros NEIZPILDĪTS (won < bid) → "pārsolīšana" (pārlieku agresīvs). */
  readonly bidMissed: number;
  /** Servera laiks (ms), kad spēle pabeigta. */
  readonly completedAt: number;
  /**
   * Spēles ilgums ms (`now - token.issuedAt`, tikai SP; MP = `undefined`/NULL). Lieto
   * dienas uzdevumu anti-abuse skaitīšanā (`countSpWinsSince` min-ilguma vārti). Vecām
   * rindām (pirms migrācijas `0014`) NULL. Idempotentā INSERT dublikātā NEatjaunina.
   */
  readonly durationMs?: number | undefined;
  /**
   * SP spēles variants (`weekly_bosses` = nedēļas speciālā istaba; `undefined`/NULL = parasta
   * standard istaba). Tikai SP; MP = `undefined`. Nāk no `/sp/start` tokena (servera-autoritatīvs).
   * Lieto nedēļas uzdevumu 3/4 skaitīšanā (`countSpTaskWins` variant vārti). Vecām rindām (pirms
   * migrācijas `0015`) NULL. Idempotentā INSERT dublikātā NEatjaunina.
   */
  readonly variant?: SpVariant | undefined;
  /** Multiplayer only: 1 when the game played the seat at the end instead of its person, who had left or was idle. Missing: the person played. */
  readonly away?: 1 | undefined;
  /** Each counted round, added to `player_bid_stats`. Missing when an older page reports the game. */
  readonly rounds?: readonly PlayedRound[] | undefined;
  /** Multiplayer only: the match is rated (`isRatedMatch`), and the statistics count its rounds. The game itself is known by its outcome (`ratedGamesSql`). */
  readonly rated?: true | undefined;
}

/**
 * Agregāta rinda: grupēta pēc `(mode, difficulty, placement, rated)`. `games` = spēļu skaits
 * grupā; `bid*` = solījumu-precizitātes raundu SUMMAS šajā grupā. `PlayerStatsService`
 * no šīm rindām būvē placement-sadali un bid-accuracy kopsummas.
 */
export interface GameStatsAggregateRow {
  readonly mode: GameMode;
  readonly difficulty: GameDifficulty | null;
  readonly placement: number;
  /** Multiplayer: whether the statistics count these games. `false` for every single player game. */
  readonly rated: boolean;
  readonly games: number;
  readonly bidMet: number;
  readonly bidExceeded: number;
  readonly bidMissed: number;
}

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Games of one kind that ended in one week, of multiplayer the rated ones. Those before the first week asked for are one row for each kind. */
export interface WeekResultsRow {
  readonly mode: GameMode;
  readonly difficulty: GameDifficulty | null;
  readonly variant: SpVariant | null;
  /** 0 for the first week asked for; `null` for all the time before it. */
  readonly week: number | null;
  readonly games: number;
  readonly wins: number;
}

/** How often an account made one bid, and how often it then took exactly that many tricks; in multiplayer in rated games. */
export interface BidStatsRow {
  readonly mode: GameMode;
  readonly bid: number;
  readonly played: number;
  readonly made: number;
}

export interface PlayerStatsStore {
  /**
   * Reģistrē vienu pabeigtu spēli. Idempotents pēc `id` (`INSERT ... ON CONFLICT(id)
   * DO NOTHING`): atgriež `true`, ja rinda tikko ievietota; `false`, ja jau bija
   * (dublikāts/replay). Met kļūdu, ja ieraksts pārkāpj invariantus
   * (sk. `assertValidGameResult`) — tas ir DB-agnostisks sargs PIRMS DDL `CHECK`,
   * lai abi backendi noraida vienādi.
   *
   * The bids of `rounds` are added in the same transaction, only when the game's row is new.
   */
  recordGameResult(record: GameResultRecord): Promise<boolean>;

  /**
   * Lietotāja statistikas agregāts (grupēts pēc mode/difficulty/placement/rated). Tukšs
   * masīvs, ja vēl nav nevienas spēles.
   */
  getPlayerGameStats(userId: string): Promise<readonly GameStatsAggregateRow[]>;

  /** The account's games and wins by kind and week, all in one reading; `firstWeek` (ms) is where week 0 begins. */
  getResultsByWeek(userId: string, firstWeek: number): Promise<readonly WeekResultsRow[]>;

  /** The account's bids; one never made has no row. */
  getBidStats(userId: string): Promise<readonly BidStatsRow[]>;

  /**
   * Ieraksta īpašnieka `userId` pēc `id`, vai `undefined`, ja nav. Lieto `/sp/complete`
   * replay-noteikšanai: ja tokens jau patērēts, bet rinda eksistē → stabils success
   * (NE 409). Atgriež tikai `userId` (īpašumtiesību pārbaudei), ne pilnu rindu.
   */
  getGameResultOwner(id: string): Promise<string | undefined>;

  /**
   * Dienas uzdevumu progress: skaita SP UZVARAS (placement ≤ 2) dotajā grūtībā laika
   * logā `[sinceMs, untilMs)` ar `duration_ms >= minDurationMs` (anti-abuse; NULL/legacy
   * rindas izslēgtas — tas GAN gate momentānus skriptus, GAN dod "skaita no palaišanas")
   * UN ar `round_count >= minRounds` (N-raundu uzdevuma vārti; raundu skaits ir servera-
   * autoritatīvs no /sp/start tokena). Atvasināts (nav skaitītāja tabulas). Identisks
   * SQLite + PostgreSQL (kontrakta tests).
   */
  countSpWinsSince(
    userId: string,
    difficulty: GameDifficulty,
    sinceMs: number,
    untilMs: number,
    minDurationMs: number,
    minRounds: number
  ): Promise<number>;

  /**
   * Nedēļas uzdevums 1: skaita PABEIGTAS MP spēles (jebkura vieta = `GAME_OVER`-sasniegta rinda)
   * laika logā `[sinceMs, untilMs)`. Atvasināts no `mode='mp'` rindām. Bez min-ilguma/raundu
   * vārtiem (īpašnieka lēmums — maza balva). Identisks SQLite + PostgreSQL (kontrakta tests).
   */
  countMpFinishedSince(userId: string, sinceMs: number, untilMs: number): Promise<number>;

  /**
   * Nedēļas uzdevumi 2/3/4: skaita SP UZVARAS (`placement <= placementMax`) dotajā grūtībā ar
   * TIEŠU raundu skaitu (`round_count == exactRounds`) laika logā `[sinceMs, untilMs)` ar
   * `duration_ms >= minDurationMs` (anti-abuse; NULL/legacy izslēgtas). `variant` filtrs:
   * `null` = tikai standard istaba (`variant IS NULL`); `"weekly_bosses"` = tikai speciālā istaba
   * (`variant = 'weekly_bosses'`). Atvasināts. Identisks SQLite + PostgreSQL (kontrakta tests).
   */
  countSpTaskWins(
    userId: string,
    difficulty: GameDifficulty,
    variant: SpVariant | null,
    exactRounds: number,
    sinceMs: number,
    untilMs: number,
    minDurationMs: number,
    placementMax: number
  ): Promise<number>;
}

/** Runtime pārbaude, vai glabātuve atbalsta statistiku (abas to dara; sargs `index.ts`). */
export function isPlayerStatsStore(value: unknown): value is PlayerStatsStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PlayerStatsStore).recordGameResult === "function" &&
    typeof (value as PlayerStatsStore).getPlayerGameStats === "function" &&
    typeof (value as PlayerStatsStore).getResultsByWeek === "function" &&
    typeof (value as PlayerStatsStore).getBidStats === "function" &&
    typeof (value as PlayerStatsStore).getGameResultOwner === "function" &&
    typeof (value as PlayerStatsStore).countSpWinsSince === "function" &&
    typeof (value as PlayerStatsStore).countMpFinishedSince === "function" &&
    typeof (value as PlayerStatsStore).countSpTaskWins === "function"
  );
}

/**
 * The ids in `player_game_results` of the account's rated multiplayer games. `OutcomeRecorder` leaves an outcome for each
 * match that is rated and for no other, so the games from before the statistics asked for it are told apart as well.
 */
export const ratedGamesSql = (user: string): string => `SELECT 'mp:' || match_id || ':' || user_id AS id FROM match_user_outcomes WHERE user_id = ${user}`;

/** One statement in both dialects. The sums of all multiplayer games are kept beside those of the rated ones for the release before. */
export const bidStatsSql = (user: "$1" | "?"): string => `
    SELECT mode, bid,
           CASE mode WHEN 'mp' THEN rated_played ELSE played END AS played,
           CASE mode WHEN 'mp' THEN rated_made ELSE made END AS made
      FROM player_bid_stats
     WHERE user_id = ${user} AND (mode = 'sp' OR rated_played > 0)`;

/** One statement in both dialects: parameter 1 is the account, 2 where week 0 begins. */
export function resultsByWeekSql(parameter: "$" | "?"): string {
  // SQLite is given numbers as floating point, and would divide into fractions of a week.
  const firstWeek = `CAST(${parameter}2 AS BIGINT)`;
  return `
    SELECT mode, difficulty, variant,
           CASE WHEN completed_at >= ${firstWeek} THEN (completed_at - ${firstWeek}) / ${WEEK_MS} END AS week,
           COUNT(*) AS games,
           SUM(CASE WHEN placement <= ${WEEKLY_TASK_PLACEMENT_MAX} THEN 1 ELSE 0 END) AS wins
      FROM player_game_results
     WHERE user_id = ${parameter}1 AND (mode = 'sp' OR id IN (${ratedGamesSql(`${parameter}1`)}))
     GROUP BY 1, 2, 3, 4`;
}

/** PostgreSQL gives counts as text. */
export type WeekResultsDbRow = Record<"week" | "games" | "wins", number | string | null> & Pick<WeekResultsRow, "mode" | "difficulty" | "variant">;

export function rowToWeekResults({ mode, difficulty, variant, week, games, wins }: WeekResultsDbRow): WeekResultsRow {
  return { mode, difficulty, variant, week: week === null ? null : Number(week), games: Number(games), wins: Number(wins) };
}

const GAME_MODES: ReadonlySet<string> = new Set<GameMode>(["sp", "mp"]);
const GAME_DIFFICULTIES: ReadonlySet<string> = new Set<GameDifficulty>([
  "medium",
  "hard",
  "epic"
]);
const SP_VARIANTS: ReadonlySet<string> = new Set<SpVariant>(["weekly_bosses"]);

function assertNonNegativeInt(label: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`player_game_results: ${label} must be a non-negative integer (got ${value})`);
  }
}

/** Whether the rounds tell the same game as its counters. */
export function roundsMatchCounters(rounds: readonly PlayedRound[], roundCount: number, bidMet: number): boolean {
  return rounds.length === roundCount && rounds.filter((round) => round.made).length === bidMet;
}

/** The rounds added up per bid, lowest bid first: games of one account that end together lock its rows in one order. */
export function countBids(
  rounds: readonly PlayedRound[]
): ReadonlyArray<{ readonly bid: number; readonly played: number; readonly made: number }> {
  return [...new Set(rounds.map((round) => round.bid))]
    .sort((a, b) => a - b)
    .map((bid) => {
      const same = rounds.filter((round) => round.bid === bid);
      return { bid, played: same.length, made: same.filter((round) => round.made).length };
    });
}

/**
 * DB-agnostiska ieraksta validācija. Met kļūdu pirms jebkura DB ieraksta, lai SQLite
 * un PostgreSQL noraida nederīgus ierakstus IDENTISKI (DDL `CHECK` paliek kā otrā
 * aizsardzības līnija). Atspoguļo tabulas `CHECK` ierobežojumus.
 */
export function assertValidGameResult(record: GameResultRecord): void {
  if (!GAME_MODES.has(record.mode)) {
    throw new Error(`player_game_results: invalid mode (got ${record.mode})`);
  }
  if (!Number.isInteger(record.placement) || record.placement < 1 || record.placement > 4) {
    throw new Error(`player_game_results: placement must be 1..4 (got ${record.placement})`);
  }
  if (!Number.isInteger(record.roundCount) || record.roundCount <= 0) {
    throw new Error(`player_game_results: roundCount must be > 0 (got ${record.roundCount})`);
  }
  assertNonNegativeInt("bidMet", record.bidMet);
  assertNonNegativeInt("bidExceeded", record.bidExceeded);
  assertNonNegativeInt("bidMissed", record.bidMissed);
  if (record.bidMet + record.bidExceeded + record.bidMissed !== record.roundCount) {
    throw new Error(
      `player_game_results: bid counts (${record.bidMet}+${record.bidExceeded}+${record.bidMissed}) must equal roundCount (${record.roundCount})`
    );
  }
  if (record.mode === "sp") {
    if (record.difficulty === undefined || !GAME_DIFFICULTIES.has(record.difficulty)) {
      throw new Error(`player_game_results: sp result requires a valid difficulty (got ${record.difficulty ?? "undefined"})`);
    }
  } else if (record.difficulty !== undefined) {
    throw new Error(`player_game_results: mp result must not have a difficulty (got ${record.difficulty})`);
  }
  // `variant` ir opcionāls (standard/legacy = undefined→NULL). Tikai SP drīkst nest variantu, un tam
  // jābūt derīgam `SpVariant`. MP nekad nav speciālā istaba → variant jābūt undefined.
  if (record.variant !== undefined) {
    if (record.mode !== "sp") {
      throw new Error(`player_game_results: mp result must not have a variant (got ${record.variant})`);
    }
    if (!SP_VARIANTS.has(record.variant)) {
      throw new Error(`player_game_results: invalid sp variant (got ${record.variant})`);
    }
  }
  // `durationMs` ir opcionāls (MP/legacy = undefined→NULL); ja dots, ne-negatīvs vesels
  // skaitlis (aizsargā pret NaN/frakcionālu/negatīvu ilgumu; SQLite/PG noraida identiski).
  if (record.durationMs !== undefined) {
    assertNonNegativeInt("durationMs", record.durationMs);
  }
  if (record.rounds !== undefined) {
    if (!record.rounds.every(({ bid }) => Number.isInteger(bid) && bid >= 0 && bid <= 7)) {
      throw new Error("player_game_results: rounds must have bids 0..7");
    }
    if (!roundsMatchCounters(record.rounds, record.roundCount, record.bidMet)) {
      throw new Error("player_game_results: rounds must match roundCount and bidMet");
    }
  }
}
