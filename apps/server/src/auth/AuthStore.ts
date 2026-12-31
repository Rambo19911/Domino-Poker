/**
 * Auth glabātuves saskarne — atsevišķa "spēja" (kā `DurableSessionStore`), ko
 * implementē GAN `SqliteStorage` (lokāli/dev), GAN `PostgresStorage` (prod), lai
 * autentifikācija strādātu abos režīmos.
 *
 * `users.avatar` glabā avatar `id` (sk. `@domino-poker/shared` `avatarCatalog`),
 * NE faila ceļu. `password_hash` ir `scrypt` encoded virkne (sk. `passwords.ts`).
 * Laiks visur ir servera ms (BIGINT/INTEGER), kā pārējā shēmā.
 */

import type { GameLanguage, PublicKey, SmallAvatarSize } from "@domino-poker/shared";

import { DONATION_REF_SQL } from "../cup/cupLedger.js";
import type { UserStatsRecord } from "../storage/StoragePort.js";

/**
 * Atbalstītā spēles valoda. Viens autoritatīvais avots ir `GameLanguage`
 * (`@domino-poker/shared`); šis aliass to dara pieejamu storage slānī. DB `CHECK`
 * (`schema.ts` `user_preferences`) ierobežo tās pašas vērtības glabātuvē.
 */
export type AccountLanguage = GameLanguage;

/** Noklusējuma valoda, ja lietotājam vēl nav `user_preferences` rindas. */
export const DEFAULT_ACCOUNT_LANGUAGE: AccountLanguage = "en";

/**
 * Viena Leaderboard rinda: globālais rangs + konta publiskie stats + valoda
 * (Leaderboard fāze). Rangs ir `ROW_NUMBER()` pozīcija (1-bāzēts, bez caurumiem)
 * pār kvalificētajiem kontiem (`games_played >= minGames`), kārtots pēc win rate.
 * `email`/`passwordHash` šeit NEKAD neparādās (tikai publiskie lauki).
 */
export interface LeaderboardEntryRecord {
  /** 1-bāzēta globālā vieta (ROW_NUMBER; nav caurumu pie neizšķirtiem). */
  readonly rank: number;
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly username: string;
  /** Avatar id no `avatarCatalog` (UI atrisina ceļu/fallback). */
  readonly avatar: string;
  readonly wins: number;
  readonly losses: number;
  readonly gamesPlayed: number;
  /** Uzvaru īpatsvars 0..1 (`wins / games_played`). */
  readonly winRate: number;
  readonly language: AccountLanguage;
  /** Servera laiks (ms) pēdējam stats atjauninājumam. */
  readonly updatedAt: number;
}

/** Viegls (userId + rangs) ieraksts kešam (Leaderboard rangu snapshot). */
export interface RankSnapshotRecord {
  readonly userId: string;
  readonly rank: number;
}

/** Lietotāja ieraksts (DTO; JSON-drošs). `passwordHash`/`email` NEKAD nesūta citiem. */
export interface UserRecord {
  readonly id: string;
  /** Attēlojamā forma (oriģinālais reģistrs). */
  readonly username: string;
  /** lowercased+trimmed; UNIQUE (novērš "Rihards"/"rihards"). */
  readonly usernameNorm: string;
  readonly email?: string | undefined;
  /** lowercased+trimmed; UNIQUE (ja dots). */
  readonly emailNorm?: string | undefined;
  readonly passwordHash: string;
  /** Avatar id no `avatarCatalog`. */
  readonly avatar: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** An account as it is read: the storage makes its public key, so no caller can put something else there. */
export interface StoredUser extends UserRecord {
  readonly publicKey: PublicKey;
}

/** "created" — ievietots; "conflict" — username vai email aizņemts (sacensība). */
export type CreateUserResult = "created" | "conflict";

/** Profila atjauninājums (Fāze 2D): lietotājvārds + avatars. */
export interface ProfileUpdate {
  readonly username: string;
  readonly usernameNorm: string;
  readonly avatar: string;
  readonly updatedAt: number;
}

export type UpdateProfileResult = "updated" | "username_taken" | "not_found";

/**
 * Admin konta atjauninājums (Fāze 2.1): pilns sapludināto vērtību kopums (serviss
 * vispirms ielādē esošo + sapludina iesniegtos laukus). Atšķirībā no spēlētāja
 * `updateUserProfile`, admin var mainīt arī e-pastu. `'custom'` avatar šeit NETIEK
 * atbalstīts — admin iestata tikai preset id (serviss validē pirms izsaukuma).
 */
export interface AdminAccountUpdate {
  readonly username: string;
  readonly usernameNorm: string;
  /** Jaunais e-pasts (vienmēr ne-NULL pēc admin maiņas; recovery kanāls saglabājas). */
  readonly email: string | undefined;
  readonly emailNorm: string | undefined;
  readonly avatar: string;
  readonly updatedAt: number;
}

/** "conflict" = username VAI email aizņemts (serviss atrisina, kurš). */
export type AdminUpdateAccountResult = "updated" | "conflict" | "not_found";

export type HardDeleteOutcome = "deleted" | "not_found" | "in_cup";

/**
 * The states of a Weekly Cup that has started and whose money is not settled
 * yet: an account with an entry in such a cup is not deleted. Before the start
 * an entry goes with its account (its fee goes with the wallet, and the pool is
 * one fee smaller); once the cup is paid or refunded, so do its rows.
 */
export const ACCOUNT_IN_CUP_STATES = ["running", "finished", "cancelled"] as const;

/** The states of the account's cups, as a deletion reads them: `param` is the dialect's placeholder for the account. */
export const accountCupsSql = (param: string): string => `SELECT c.state FROM cups c JOIN cup_entries e ON e.cup_id = c.id WHERE e.user_id = ${param}`;

/** Whether one of these cup states keeps the account from being deleted. */
export const holdsAccount = (states: readonly unknown[]): boolean =>
  states.some((state) => (ACCOUNT_IN_CUP_STATES as readonly unknown[]).includes(state));

/**
 * The account's donations that keep it from being deleted, `param` as above: a cup holds
 * their coins, and could still have to return them. That ends when the cup is paid with the
 * donation in its fund, or when the coins are back (`refunded`); so it holds from the
 * registration on, unlike an entry. A donation that never took a coin holds nobody.
 */
export const accountDonationsSql = (param: string): string =>
  `SELECT d.id FROM cup_donations d JOIN cups c ON c.id = d.cup_id
    WHERE d.user_id = ${param}
      AND ((d.state = 'confirmed' AND c.state <> 'paid')
        OR (d.state = 'pending' AND EXISTS (SELECT 1 FROM coin_ledger l WHERE l.user_id = d.user_id AND l.reason = 'cup_donation' AND l.ref = ${DONATION_REF_SQL})))`;

/** The name on the donations of an account that is deleted: they stay, for the fund is made of them. */
export const FORMER_PLAYER = "Former player";

/** `AuthStore.seen`. Parameters: the time, the account. */
export const seenSql = (parameter: "$" | "?"): string =>
  `UPDATE users SET last_seen_at = ${parameter}1 WHERE id = ${parameter}2 AND (last_seen_at IS NULL OR last_seen_at < ${parameter}1)`;

/** Login tokena ieraksts. Glabā tikai `sha256(token)`, NEKAD raw tokenu. */
export interface AuthTokenRecord {
  readonly tokenHash: string;
  readonly userId: string;
  readonly createdAt: number;
  readonly lastUsedAt: number;
  readonly expiresAt: number;
}

/** Paroles atjaunošanas tokena ieraksts (Fāze 5). Glabā tikai `sha256(token)`. */
export interface PasswordResetTokenRecord {
  readonly tokenHash: string;
  readonly userId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** Pielāgots (augšupielādēts) profila avatars (Fāze 5). Bytes = JAU samazināts attēls. */
export interface CustomAvatarRecord {
  readonly userId: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly updatedAt: number;
}

/** An uploaded picture as anyone may see it: whose it is stays out. */
export type AvatarPicture = Pick<CustomAvatarRecord, "contentType" | "bytes">;

/** The small copies of an uploaded picture, all WebP. */
export type SmallAvatars = Readonly<Record<SmallAvatarSize, Uint8Array>>;

/** A small copy, or the picture to make the copies of when it has none of its own yet. */
export type SmallAvatarLookup =
  | { readonly kind: "kept"; readonly bytes: Uint8Array }
  | { readonly kind: "missing"; readonly source: CustomAvatarRecord };

export interface AuthStore {
  createUser(record: UserRecord): Promise<CreateUserResult>;
  getUserById(id: string): Promise<StoredUser | undefined>;
  getUserByUsernameNorm(usernameNorm: string): Promise<StoredUser | undefined>;
  getUserByEmailNorm(emailNorm: string): Promise<StoredUser | undefined>;
  updateUserProfile(id: string, update: ProfileUpdate): Promise<UpdateProfileResult>;
  /**
   * The account was here at `at`. An earlier time than the one it has changes nothing, and
   * `users.updated_at` stays: it is the version of the avatar's picture.
   */
  seen(userId: string, at: number): Promise<void>;
  /**
   * Admin konta rediģēšana (Fāze 2.1): atomiski iestata username/email/avatar VIENĀ
   * UPDATE. `"conflict"` pie UNIQUE pārkāpuma (username_norm/email_norm), `"not_found"`,
   * ja konts neeksistē. Serviss atrisina, kurš lauks konfliktē (kā `register`).
   */
  adminUpdateAccount(id: string, update: AdminAccountUpdate): Promise<AdminUpdateAccountResult>;
  /**
   * Admin statistikas korekcija (Fāze 2.2, D3): SET (NE inkrements) `user_stats`
   * agregātu (upsert pēc `userId`). Per-game `player_game_results` NETIEK pārrakstīta.
   * Izsaucējs vispirms pārliecinās, ka konts eksistē (FK + audit nodoms).
   */
  adminSetUserStats(
    userId: string,
    stats: { readonly gamesPlayed: number; readonly wins: number; readonly losses: number },
    updatedAt: number
  ): Promise<void>;
  /**
   * Admin "ciets" paroles reset (Fāze 2.1): atomiski iestata jaunu (neizmantojamu)
   * `password_hash` UN dzēš VISUS lietotāja auth tokenus (piespiedu izlogošana visur).
   * Vecā parole pēc tam vairs nestrādā. Reset tokenu/e-pastu pārvalda `AuthService`.
   */
  adminInvalidateCredentials(userId: string, newPasswordHash: string, now: number): Promise<void>;
  /**
   * Writes a session made with a password: only while `passwordHash`, which that password was checked against, is still
   * the account's. `false`: it is not, or the account is gone, and nothing is written. One step with that look: a new
   * password that is set at the same moment either refuses the session or takes it away with the others.
   */
  createAuthToken(record: AuthTokenRecord, passwordHash: string): Promise<boolean>;
  getAuthToken(tokenHash: string): Promise<AuthTokenRecord | undefined>;
  touchAuthToken(tokenHash: string, lastUsedAt: number, expiresAt: number): Promise<void>;
  deleteAuthToken(tokenHash: string): Promise<void>;
  /**
   * Dzēš VISUS lietotāja auth tokenus (Fāze 3.1 — banots → piespiedu HTTP izlogošana visur).
   * Atšķirībā no `adminInvalidateCredentials`, paroli NEMAINA (bans, ne reset).
   */
  deleteUserAuthTokens(userId: string): Promise<void>;
  /**
   * Hard-delete konts (Fāze 4B.2, D5): `DELETE FROM users` ar FK CASCADE noņem stats/wallet/
   * ledger/results/avatars/prefs/bans/tokenus; `login_attempts.user_id` kļūst NULL (mēģinājuma
   * vēsture pārdzīvo). `matches`/`match_events` (nav FK) NETIEK aiztikti — tos atsevišķi anonimizē
   * `StoragePort.anonymizeUserInMatches`. `not_found`, ja konta nav.
   *
   * Weekly Cup: an account with an entry in a cup that has started and is not
   * settled yet (`ACCOUNT_IN_CUP_STATES`) is not deleted (`in_cup`), so a cup in
   * play never loses a seat, a fee or a finalist. The check and the delete are
   * one transaction that holds the account's cups, so a cup cannot start in between.
   * Nor is an account whose donation a cup holds (`accountDonationsSql`); the
   * transaction holds its wallet too, so no coin is taken in between. Donations
   * of a deleted account stay, as `FORMER_PLAYER`'s.
   */
  hardDeleteUser(userId: string): Promise<HardDeleteOutcome>;
  /** Whether `hardDeleteUser` would refuse the account now because of a cup: asked before anything is destroyed. */
  accountInCup(userId: string): Promise<boolean>;
  /** Notīra beigušos tokenus (Fāze 5 cleanup). */
  deleteExpiredAuthTokens(now: number): Promise<void>;
  /** Konta MP statistika (Fāze 3) vai `undefined`, ja vēl nav ieskaitītu spēļu. */
  getUserStats(userId: string): Promise<UserStatsRecord | undefined>;
  // --- Leaderboard (globālā statistika) ---
  /**
   * Top `limit` ranžētie konti pēc win rate (DESC), kārtoti ar stabilu tie-break
   * (`win_rate, wins, games_played, username, user_id`). Iekļauj tikai kontus ar
   * `games_played >= minGames`. Rangs ir 1-bāzēts `ROW_NUMBER()`.
   */
  getLeaderboard(limit: number, minGames: number): Promise<readonly LeaderboardEntryRecord[]>;
  /**
   * Viena lietotāja GLOBĀLĀ vieta (rangs pār visiem kvalificētajiem, ne tikai
   * top-N), vai `null`, ja lietotājs nav kvalificēts (`games_played < minGames`
   * vai nav stats). Lieto "mana vieta" panelim, kad spēlētājs ir ārpus top 100.
   */
  getUserRank(userId: string, minGames: number): Promise<LeaderboardEntryRecord | null>;
  /**
   * Visu kvalificēto kontu (userId + rangs) momentuzņēmums kešam (LeaderboardService).
   * Bez `limit` — pilns rangu saraksts, lai badge pārklājumu varētu rādīt jebkuram seat'am.
   */
  getRankedSnapshot(minGames: number): Promise<readonly RankSnapshotRecord[]>;
  // --- Konta valodas preference (`user_preferences`) ---
  /** Upsert spēles valodu kontam (idempotents pēc `userId`). */
  setUserLanguage(userId: string, language: AccountLanguage, updatedAt: number): Promise<void>;
  /** Konta saglabātā valoda vai `undefined`, ja vēl nav preferences rindas. */
  getUserLanguage(userId: string): Promise<AccountLanguage | undefined>;
  // --- Paroles atjaunošana pa e-pastu (Fāze 5) ---
  createPasswordResetToken(record: PasswordResetTokenRecord): Promise<void>;
  /** Dzēš lietotāja neizmantotos reset tokenus (pie jauna pieprasījuma — invalidē vecos). */
  deleteUnusedPasswordResetTokens(userId: string): Promise<void>;
  /**
   * Atomiski "patērē" reset tokenu: ja derīgs (neizmantots UN nav beidzies),
   * nomaina lietotāja paroli, atzīmē tokenu lietotu, un atsauc VISUS lietotāja
   * auth + reset tokenus (force re-login). Atgriež `userId`, ja izdevās;
   * `undefined`, ja tokens nederīgs/beidzies/jau lietots.
   */
  resetPasswordWithToken(
    tokenHash: string,
    newPasswordHash: string,
    now: number
  ): Promise<string | undefined>;
  /** Notīra beigušos reset tokenus (Fāze 5 cleanup). */
  deleteExpiredPasswordResetTokens(now: number): Promise<void>;
  // --- Pielāgots profila avatars (Fāze 5) ---
  /**
   * Atomiski saglabā augšupielādēto avataru (upsert blob) UN iestata
   * `users.avatar = 'custom'` + `updated_at`. `updatedAt` kalpo kā cache versija.
   */
  setUserAvatar(record: CustomAvatarRecord): Promise<void>;
  /**
   * The picture at an address: the account's public key, or its id, which a page of a release
   * from before keys still asks its own by. One query for both, so an answer does not tell
   * which of the two it was asked by.
   */
  findAvatarPicture(address: string): Promise<AvatarPicture | undefined>;
  /** A small copy of the picture at an address. Copies of a picture since replaced do not count. */
  findSmallAvatar(address: string, size: SmallAvatarSize): Promise<SmallAvatarLookup | undefined>;
  /** Keeps the copies made of `source`; does nothing when that picture is no longer the account's. */
  keepSmallAvatars(source: Pick<CustomAvatarRecord, "userId" | "updatedAt">, copies: SmallAvatars): Promise<void>;
  /** The account's uploaded picture; `undefined` when it has none. */
  getUserAvatar(userId: string): Promise<CustomAvatarRecord | undefined>;
  /** Dzēš augšupielādēto avataru (pārslēdzoties atpakaļ uz preset). */
  deleteUserAvatar(userId: string): Promise<void>;
}

/** Runtime pārbaude, vai glabātuve atbalsta auth (abas to dara; sargs index.ts). */
export function isAuthStore(value: unknown): value is AuthStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as AuthStore).createUser === "function" &&
    typeof (value as AuthStore).getAuthToken === "function"
  );
}
