import type { EyeState } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import type { MultiplayerEvent } from "@domino-poker/core/multiplayer";
import type { ChatMessage, KeptOpening } from "@domino-poker/shared";

/**
 * Persistences slānis (Fāze 10). `StoragePort` ir **DB-agnostisks** līgums starp
 * servera loģiku un konkrēto glabātuvi: lokāli to implementē `SqliteStorage`
 * (Fāze 10.2), bet VPS/kopīgas DB vidē to pašu interfeisu izpilda
 * `PostgresStorage` (Fāze 12.3), nemainot servera izsaukuma vietas.
 *
 * **Kāpēc visas metodes ir `async` (`Promise`)?** `better-sqlite3` / `node:sqlite`
 * ir sinhroni, taču PostgreSQL draiveris ir asinhrons. Lai interfeiss derētu
 * abiem, līgums ir asinhrons; SQLite adapteris vienkārši ietin sinhronos
 * izsaukumus `async` metodēs. Tā servera loģika nekad nav piesieta konkrētam
 * draiverim.
 *
 * **Datu modeļa princips:** visi ieejas/izejas tipi ir vienkārši serializējami
 * DTO (JSON-droši) — nekādu dzīvu objektu, klašu vai funkciju. Spēles state šeit
 * netiek glabāts; glabājam tikai `seed` + append-only event log, no kā state ir
 * pilnībā atjaunojams (determinisms, sk. core replay).
 *
 * MP/SP nodalījums: šis ir tikai multiplayer servera persistences slānis.
 * Single-player nekādu DB neizmanto.
 */
export interface StoragePort {
  /** Reģistrē jaunas partijas sākumu (metadata + seed). Idempotents pēc `matchId`. */
  saveMatchStarted(match: MatchStartedRecord): Promise<void>;

  /**
   * Pievieno vienu partijas notikumu append-only žurnālam. Notikumi ir sakārtoti
   * pēc room-līmeņa `seq`; atkārtots `(matchId, seq)` tiek ignorēts (idempotents),
   * lai novēlota/atkārtota piegāde nedublētu žurnālu.
   */
  appendMatchEvent(matchId: string, event: MatchEventRecord): Promise<void>;

  /**
   * Keeps a tile that was opened with Crystal Eye, for the review once the match is over. Written twice, the
   * first one of a seat in a round stays.
   */
  saveMatchEye(matchId: string, opening: KeptOpening): Promise<void>;

  /** Iezīmē partiju kā pabeigtu un saglabā rezultātu. Idempotents pēc `matchId`. */
  saveMatchFinished(result: MatchFinishedRecord): Promise<void>;

  /**
   * Ielādē nepabeigtu partiju (metadata + viss event log) atkārtotai izspēlei.
   * Atgriež `undefined`, ja partija nav atrasta vai jau pabeigta.
   */
  loadUnfinishedMatch(matchId: string): Promise<UnfinishedMatch | undefined>;

  /** Jaunākās partijas (debug / "pēdējo spēļu saraksts"), jaunākās pirmās. */
  listRecentMatches(limit: number): Promise<readonly MatchSummaryRecord[]>;

  /**
   * Anonimizē dzēstu lietotāju partiju datos (Fāze 4B.2, D5): atrod `matches`, kuru `players_json`
   * satur `userId`, un NOŅEM (dzēš) `userId` + `clientId` + `name` laukus tā sēdvietām (saglabā
   * `seatIndex/corePlayerId/kind/displayId` replay integritātei). Lauki tiek DZĒSTI (nevis null),
   * lai atbilstu `string | undefined` tipam un `!== undefined` patērētājiem. Idempotents.
   * Atgriež skarto partiju skaitu. `match_events` netiek aiztikti (tie glabā core playerId, ne userId).
   */
  anonymizeUserInMatches(userId: string): Promise<number>;

  /** Saglabā (upsert) spēlētāja statistiku. */
  savePlayerStats(stats: PlayerStatsRecord): Promise<void>;

  /** Atomiski inkrementē spēlētāja statistiku. */
  incrementPlayerStats(stats: PlayerStatsIncrementRecord): Promise<void>;

  /** Spēlētāja statistika vai `undefined`, ja vēl nav ierakstu. */
  getPlayerStats(playerId: string): Promise<PlayerStatsRecord | undefined>;

  /**
   * Atomiski (vienā transakcijā) reģistrē lietotāja iznākumu vienai partijai
   * (`match_user_outcomes`) UN inkrementē `user_stats`. Idempotents pēc
   * `(matchId, userId)`: atkārtots izsaukums neko nemaina. Atgriež `true`, ja
   * iznākums tika tikko ierakstīts; `false`, ja šim lietotājam šajā partijā jau bija.
   * Tā tiek garantēts TIEŠI VIENS iznākums uz spēli uz lietotāju (anti-cheat 5.7).
   */
  recordUserMatchOutcome(
    matchId: string,
    userId: string,
    outcome: MatchOutcome,
    now: number
  ): Promise<boolean>;

  /** Pievieno lobby čata ziņu append-only žurnālam (pārdzīvo restartu). */
  appendChatMessage(message: ChatMessage): Promise<void>;

  /** Pēdējās (līdz `limit`) čata ziņas hronoloģiskā secībā (vecākās pirmās). */
  loadRecentChatMessages(limit: number): Promise<readonly ChatMessage[]>;

  /** Aizver glabātuvi (savieno ar servera izslēgšanu). Pēc tam izsaukumi nedrīkst. */
  close(): Promise<void>;
}

/** Viena sēdvieta partijas sākumā (sastāva momentuzņēmums). */
export interface MatchSeatRecord {
  /** Sēdvietas indekss 0..3 (atbilst `corePlayerIdForSeat`). */
  readonly seatIndex: number;
  /** Core spēlētāja id ("1".."4"). */
  readonly corePlayerId: string;
  /** Vai sēdvietu spēlē cilvēks vai bots. */
  readonly kind: "human" | "bot";
  /**
   * Stabilais savienojuma identifikators (clientId / reconnect identitāte) cilvēka
   * sēdvietai — NEKAD netiek atklāts citiem spēlētājiem. `player_stats` tiek keyota
   * pēc šī, NE pēc reciklējamā `displayId` (F5): atšķirībā no `displayId` (publisks
   * aliass, ko `DisplayIdRegistry.release` atdod atkārtotai izmantošanai) `clientId`
   * ir stabils starp sesijām, tāpēc divu dažādu cilvēku spēles nesajaucas vienā rindā.
   */
  readonly clientId?: string | undefined;
  /** Publiskais `displayId` (ja zināms; boti to var nesniegt). */
  readonly displayId?: string | undefined;
  /**
   * Autentificētā lietotāja id (Fāze 3), momentuzņemts partijas SĀKUMĀ no sesijas.
   * Aizpildīts tikai cilvēka sēdvietai, ja spēlētājs tobrīd bija ielogojies; citādi
   * `undefined`. Lieto kontu MP statistikas attiecināšanai (`user_stats`).
   */
  readonly userId?: string | undefined;
  /** What the table called the player with the account. It goes with the account; a guest is called by `displayId`. */
  readonly name?: string | undefined;
}

/** Partijas sākuma ieraksts: pietiekami, lai partiju deterministiski atkārtotu. */
export interface MatchStartedRecord {
  /** Partijas (istabas) id. */
  readonly matchId: string;
  /** Maisīšanas/izdales sēkla (determinisma avots — NEKAD nemaina). */
  readonly seed: string;
  /** Raundu skaits partijā. */
  readonly numberOfRounds: number;
  /** Sēdvietu sastāvs partijas sākumā. */
  readonly players: readonly MatchSeatRecord[];
  /** Servera laiks (ms), kad partija sākās — kalpo arī istabas TTL atskaitei. */
  readonly startedAt: number;
  /**
   * The seats that play with Lightning, in order: a replay needs them. Missing for a match
   * from before Lightning.
   */
  readonly lightningSeats?: readonly Seat[] | undefined;
  /** With which of the teams at the table each seat has Crystal Eye. Missing where nobody has it. */
  readonly eyeTeams?: EyeState["teams"] | undefined;
  /**
   * Zelta monētu pods partijas sākumā (Fāze 3); `0`/izlaists bezmaksas istabās.
   * Tikai atmiņā (poda izmaksai pie GAME_OVER) — NETIEK persistēts (storage to ignorē).
   */
  readonly pot?: number;
}

/** Viens append-only partijas notikums (room-līmeņa `seq` + core notikums). */
export interface MatchEventRecord {
  /** Room-līmeņa monotonais `seq` (no `RoomEngine`). */
  readonly seq: number;
  /** Core multiplayer notikums (serializējams). */
  readonly event: MultiplayerEvent;
}

/** Partijas rezultāts pēc tās beigām. */
export interface MatchFinishedRecord {
  readonly matchId: string;
  /** Uzvarētāja core spēlētāja id (`undefined`, ja neizšķirts/pamesta). */
  readonly winnerPlayerId?: string | undefined;
  /** Servera laiks (ms), kad partija beidzās. */
  readonly finishedAt: number;
}

/** Nepabeigta partija: metadata + viss notikumu žurnāls atkārtotai izspēlei. */
export interface UnfinishedMatch {
  readonly match: MatchStartedRecord;
  readonly events: readonly MatchEventRecord[];
}

/** Kompakts partijas kopsavilkums saraksta skatam (debug / pēdējās spēles). */
export interface MatchSummaryRecord {
  readonly matchId: string;
  readonly seed: string;
  readonly numberOfRounds: number;
  readonly startedAt: number;
  /** `undefined`, ja partija vēl nav pabeigta. */
  readonly finishedAt?: number | undefined;
  readonly winnerPlayerId?: string | undefined;
  /** Žurnālā saglabāto notikumu skaits. */
  readonly eventCount: number;
}

/** Pamata spēlētāja statistika (Fāze 10.3 "Basic player stats"). */
export interface PlayerStatsRecord {
  /** Spēlētāja stabilais identifikators (piem. reconnect identitāte). */
  readonly playerId: string;
  readonly gamesPlayed: number;
  readonly gamesWon: number;
  /** Servera laiks (ms) pēdējam atjauninājumam. */
  readonly updatedAt: number;
}

/** Atomisks statistikas pieaugums pēc vienas pabeigtas partijas. */
export interface PlayerStatsIncrementRecord {
  readonly playerId: string;
  readonly gamesPlayedDelta: number;
  readonly gamesWonDelta: number;
  /** Servera laiks (ms) pēdējam atjauninājumam. */
  readonly updatedAt: number;
}

/** Konta MP iznākums vienai partijai (Fāze 3): uzvara (1./2. vieta) vai zaudējums. */
export type MatchOutcome = "win" | "lose";

/** Agregēta konta MP statistika (`user_stats`). */
export interface UserStatsRecord {
  readonly userId: string;
  readonly gamesPlayed: number;
  readonly wins: number;
  readonly losses: number;
  /** Servera laiks (ms) pēdējam atjauninājumam. */
  readonly updatedAt: number;
}
