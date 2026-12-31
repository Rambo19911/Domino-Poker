import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
  DEFAULT_AVATAR_ID,
  FULL_AVATAR_SIZE,
  isValidAvatarId,
  publicAvatarKey,
  titleForWins,
  type AvatarSize,
  type GameLanguage,
  type PublicKey,
  type TitleId
} from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { smallAvatars } from "./avatarImage.js";
import type { AuthStore, AvatarPicture, StoredUser, UserRecord } from "./AuthStore.js";
import type { EmailLocale, EmailSender } from "./EmailSender.js";
import { hashPassword, verifyPassword } from "./passwords.js";

/** Tokena derīguma ilgums (30 dienas), ar sliding-extension pie lietošanas. */
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOKEN_BYTES = 32;
/** Paroles atjaunošanas tokena derīgums (1h) — vienreizējs, īss (drošība). */
const RESET_TTL_MS = 60 * 60 * 1000;

/** Pašam lietotājam atdotais profils (ietver `email`; NEKAD `passwordHash`). */
export interface SelfUser {
  readonly id: string;
  /** What others know the account by. */
  readonly publicKey: PublicKey;
  readonly username: string;
  /** Preset avatar id (`avatar-NN`) VAI `'custom'` (augšupielādēts; sk. `/auth/avatar/:key`). */
  readonly avatar: string;
  readonly email?: string | undefined;
  /** Avatara cache versija (= `user.updatedAt`); custom avatara cache-bustingam. */
  readonly avatarVersion: number;
}

/** Konta MP statistika klientam (Fāze 3). Uzvaru % aprēķina klients. */
export interface UserStats {
  readonly wins: number;
  readonly losses: number;
  readonly gamesPlayed: number;
}

/** Publiskā identitāte (citiem spēlētājiem; bez `email`). Lieto WS WELCOME + seat profils. */
export interface ResolvedAuth {
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly username: string;
  readonly avatar: string;
  /** MP tituls (Fāze 4), atvasināts no uzvaru skaita HELLO brīdī. */
  readonly title: TitleId;
}

export interface RegisterInput {
  readonly username: string;
  readonly password: string;
  /** Obligāts: vienīgais paroles atjaunošanas kanāls (Fāze 5). */
  readonly email: string;
}

export interface LoginInput {
  readonly username: string;
  readonly password: string;
}

export interface ProfileInput {
  readonly username: string;
  readonly avatar: string;
}

export type RegisterResult =
  | { readonly ok: true; readonly token: string; readonly user: SelfUser }
  | { readonly ok: false; readonly error: "username_taken" | "email_taken" };

/**
 * Bana informācija, ko `AuthService` atgriež bloķētam login (Fāze 3.1). Apzināti MINIMĀLA
 * un LOKĀLA (NE `AdminStore.BanRecord` imports) — auth slānis paliek atsaistīts no admin
 * moduļa; `index.ts` injicē `banChecker`, kas atgriež šo formu.
 */
export interface BanInfo {
  readonly reason: string;
  readonly durationLabel: string;
  /** ms vai `undefined` (permanent). */
  readonly expiresAt?: number | undefined;
}

export type LoginResult =
  | { readonly ok: true; readonly token: string; readonly user: SelfUser }
  | {
      readonly ok: false;
      readonly error: "invalid_credentials";
      /**
       * Mēģinātā konta id, JA lietotājvārds eksistēja (parole bija nepareiza). SERVERA-
       * IEKŠĒJAI lietošanai (login_attempts audits) — NEKAD nesūta HTTP atbildē (enumerācija).
       * `undefined`, ja lietotājvārds neeksistē (nezināms konts).
       */
      readonly userId?: string | undefined;
    }
  | {
      readonly ok: false;
      readonly error: "banned";
      /** Bloķētā konta id (login_attempts audits). */
      readonly userId: string;
      readonly ban: BanInfo;
    };

export type UpdateProfileResult =
  | { readonly ok: true; readonly user: SelfUser }
  | { readonly ok: false; readonly error: "username_taken" | "invalid_avatar" | "not_found" };

/**
 * Admin paroles-atjaunošanas rezultāts (Fāze 2.1). `sent` = e-pasts nosūtīts (un cietajā
 * variantā parole/sesijas anulētas); `no_email` = kontam nav e-pasta; `disabled` = sender
 * nav konfigurēts; `email_failed` = piegāde neizdevās (cietajā variantā mutācija NENOTIKA);
 * `not_found` = konts neeksistē.
 */
export type AdminResetResult = "sent" | "no_email" | "disabled" | "email_failed" | "not_found";

export interface AuthServiceOptions {
  readonly store: AuthStore;
  readonly clock: () => number;
  /** Tokena TTL (testiem). Noklusējums 30 dienas. */
  readonly tokenTtlMs?: number;
  /** E-pasta senderis paroles atjaunošanai; ja `undefined` → reset funkcija ATSPĒJOTA. */
  readonly emailSender?: EmailSender | undefined;
  /** Web bāzes URL reset linkam (piem. `https://domino-poker.com`). */
  readonly appBaseUrl?: string | undefined;
  /** Reset tokena TTL (testiem). Noklusējums 1h. */
  readonly resetTtlMs?: number;
  /**
   * Bana pārbaude (Fāze 3.1, D1): ja dots, `login` pēc paroles pārbaudes PIRMS token
   * izdošanas pārbauda, vai konts banots → atgriež `{ok:false,error:"banned"}` (tokens
   * NETIEK izsniegts). `undefined` = banu nav (vai funkcija atspējota). Injicē `index.ts`.
   */
  readonly banChecker?: ((userId: string) => Promise<BanInfo | undefined>) | undefined;
  /** Told of the account at every token that is good. Nothing waits for it. */
  readonly onSeen?: ((userId: string) => void) | undefined;
  /** The account's password was reset, by its owner or by the admin, and its tokens are gone: whatever is open with them has to end. */
  readonly onPasswordReset?: ((userId: string) => void) | undefined;
}

/**
 * Autentifikācijas loģika: reģistrācija, login, tokenu izsniegšana/atrisināšana,
 * logout, profila atjaunināšana. Ievades formātu validāciju (charset/garums/email)
 * veic HTTP maršrutu slānis (Zod) PIRMS izsaukuma; šeit notiek normalizācija,
 * paroļu hašošana un autoritatīvā loģika.
 */
export class AuthService {
  private readonly store: AuthStore;
  private readonly clock: () => number;
  private readonly tokenTtlMs: number;
  private readonly emailSender: EmailSender | undefined;
  private readonly appBaseUrl: string;
  private readonly resetTtlMs: number;
  private readonly banChecker: ((userId: string) => Promise<BanInfo | undefined>) | undefined;
  private readonly onSeen: ((userId: string) => void) | undefined;
  private readonly onPasswordReset: ((userId: string) => void) | undefined;
  /** Kešots dummy hašs login timing-uzbrukuma mazināšanai (lietotājs nav atrasts). */
  private dummyHash: Promise<string> | undefined;

  constructor(options: AuthServiceOptions) {
    this.store = options.store;
    this.clock = options.clock;
    this.tokenTtlMs = options.tokenTtlMs ?? TOKEN_TTL_MS;
    this.emailSender = options.emailSender;
    this.appBaseUrl = options.appBaseUrl ?? "";
    this.resetTtlMs = options.resetTtlMs ?? RESET_TTL_MS;
    this.banChecker = options.banChecker;
    this.onSeen = options.onSeen;
    this.onPasswordReset = options.onPasswordReset;
  }

  async register(input: RegisterInput): Promise<RegisterResult> {
    const usernameNorm = normalize(input.username);
    const emailNorm = normalize(input.email);

    // Pre-check skaidrām kļūdām; DB UNIQUE ir galīgais aizsargs pret sacensību.
    if (await this.store.getUserByUsernameNorm(usernameNorm)) {
      return { ok: false, error: "username_taken" };
    }
    if (await this.store.getUserByEmailNorm(emailNorm)) {
      return { ok: false, error: "email_taken" };
    }

    const now = this.clock();
    const record: UserRecord = {
      id: randomUUID(),
      username: input.username.trim(),
      usernameNorm,
      email: input.email.trim(),
      emailNorm,
      passwordHash: await hashPassword(input.password),
      avatar: DEFAULT_AVATAR_ID,
      createdAt: now,
      updatedAt: now
    };
    const created = await this.store.createUser(record);
    if (created === "conflict") {
      // Sacensība starp pre-check un insert: atkārtoti nosakām, kurš lauks.
      if (await this.store.getUserByUsernameNorm(usernameNorm)) {
        return { ok: false, error: "username_taken" };
      }
      return { ok: false, error: "email_taken" };
    }

    const user = await this.store.getUserById(record.id);
    if (!user) {
      throw new Error("The account was deleted as it was made.");
    }
    const token = await this.issueToken({ id: user.id, passwordHash: record.passwordHash }, now);
    if (token === undefined) {
      throw new Error("The account was deleted or got another password as it was made.");
    }
    return { ok: true, token, user: toSelfUser(user) };
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const usernameNorm = normalize(input.username);
    const user = await this.store.getUserByUsernameNorm(usernameNorm);
    if (!user) {
      // Timing-mazināšana: tērējam līdzīgu laiku kā īstai pārbaudei.
      await verifyPassword(input.password, await this.getDummyHash());
      return { ok: false, error: "invalid_credentials" };
    }
    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      // Lietotājvārds eksistēja, parole nepareiza → atklājam userId IEKŠĒJI (login audits),
      // bet HTTP slānis atbild ģeneriski (enumerācijas novēršana).
      return { ok: false, error: "invalid_credentials", userId: user.id };
    }
    // Bana pārbaude (D1(a)): pēc paroles pārbaudes, PIRMS token izdošanas — banots konts
    // nesaņem jaunu sesiju (ātrais ceļš jau-banotam). Pārbaude tikai šeit (NE katrai HTTP ziņai).
    if (this.banChecker) {
      const ban = await this.banChecker(user.id);
      if (ban) {
        return { ok: false, error: "banned", userId: user.id, ban };
      }
    }
    const token = await this.issueToken(user, this.clock());
    if (token === undefined) {
      // The password was replaced while this one was checked, or the account deleted: asked again of what is true now.
      return this.login(input);
    }
    // ATKĀRTOTA bana pārbaude PĒC token izdošanas (Codex): aizver login↔ban sacensību — ja
    // bans persistēja + iztīrīja tokenus STARP pirmo pārbaudi un izdošanu, tikko izdotais tokens
    // pārdzīvotu (resolveToken nepārbauda banu katrā pieprasījumā). Šeit to noķeram un atsaucam.
    if (this.banChecker) {
      const ban = await this.banChecker(user.id);
      if (ban) {
        await this.store.deleteAuthToken(hashToken(token));
        return { ok: false, error: "banned", userId: user.id, ban };
      }
    }
    return { ok: true, token, user: toSelfUser(user) };
  }

  /** Atrisina bearer tokenu → lietotājs (ar sliding-extension). `undefined`, ja nederīgs/beidzies. */
  async resolveToken(token: string): Promise<SelfUser | undefined> {
    const tokenHash = hashToken(token);
    const record = await this.store.getAuthToken(tokenHash);
    if (!record) {
      return undefined;
    }
    const now = this.clock();
    if (record.expiresAt <= now) {
      await this.store.deleteAuthToken(tokenHash);
      return undefined;
    }
    const user = await this.store.getUserById(record.userId);
    if (!user) {
      await this.store.deleteAuthToken(tokenHash);
      return undefined;
    }
    // Sliding expiry: pagarinām tikai pēc pusperioda, lai netērētu rakstus katrā pieprasījumā.
    if (record.expiresAt - now < this.tokenTtlMs / 2) {
      await this.store.touchAuthToken(tokenHash, now, now + this.tokenTtlMs);
    }
    this.onSeen?.(user.id);
    return toSelfUser(user);
  }

  /** Publiskā identitāte WS WELCOME + seat profils (bez email); ar titulu (Fāze 4). */
  async resolvePublic(token: string): Promise<ResolvedAuth | undefined> {
    const self = await this.resolveToken(token);
    if (!self) {
      return undefined;
    }
    const stats = await this.store.getUserStats(self.id);
    return {
      userId: self.id,
      publicKey: self.publicKey,
      username: self.username,
      // Others are told an uploaded picture by the public key, never by the account's id.
      avatar: publicAvatarKey(self.publicKey, self.avatar, self.avatarVersion),
      title: titleForWins(stats?.wins ?? 0)
    };
  }

  async logout(token: string): Promise<void> {
    await this.store.deleteAuthToken(hashToken(token));
  }

  /** Konta MP statistika attēlošanai (Fāze 3); `undefined`, ja vēl nav ieskaitītu spēļu. */
  async getStats(userId: string): Promise<UserStats | undefined> {
    const stats = await this.store.getUserStats(userId);
    if (!stats) {
      return undefined;
    }
    return { wins: stats.wins, losses: stats.losses, gamesPlayed: stats.gamesPlayed };
  }

  /** Konta saglabātā spēles valoda; noklusējums `'en'`, ja vēl nav preferences. */
  async getLanguage(userId: string): Promise<GameLanguage> {
    return (await this.store.getUserLanguage(userId)) ?? "en";
  }

  /** Upsert konta spēles valodu (Leaderboard fāze). Validāciju veic HTTP slānis (Zod). */
  async setLanguage(userId: string, language: GameLanguage): Promise<void> {
    await this.store.setUserLanguage(userId, language, this.clock());
  }

  async updateProfile(userId: string, input: ProfileInput): Promise<UpdateProfileResult> {
    // `'custom'` = patur esošo avataru (maina tikai username); glabātava NEPIESKARAS
    // avatar kolonnai šajā gadījumā, tāpēc tiešs/stale klients NEVAR iestatīt
    // avatar='custom' bez blob. Citādi jābūt derīgam preset id.
    const keepCustom = input.avatar === "custom";
    if (!keepCustom && !isValidAvatarId(input.avatar)) {
      return { ok: false, error: "invalid_avatar" };
    }
    const usernameNorm = normalize(input.username);
    const now = this.clock();
    const result = await this.store.updateUserProfile(userId, {
      username: input.username.trim(),
      usernameNorm,
      avatar: input.avatar,
      updatedAt: now
    });
    if (result !== "updated") {
      return { ok: false, error: result };
    }
    // Pārslēgšanos uz preset + custom blob dzēšanu glabātava veic ATOMISKI
    // (updateUserProfile), lai novērstu race ar paralēlu avatara augšupielādi.
    const user = await this.store.getUserById(userId);
    if (!user) {
      return { ok: false, error: "not_found" };
    }
    return { ok: true, user: toSelfUser(user) };
  }

  /**
   * Saglabā augšupielādēto (klienta pusē jau samazināto) profila avataru un iestata
   * `users.avatar='custom'`. Atgriež jauno cache versiju (updatedAt).
   */
  async setAvatarUpload(userId: string, contentType: string, bytes: Uint8Array): Promise<number> {
    const now = this.clock();
    await this.store.setUserAvatar({ userId, contentType, bytes, updatedAt: now });
    return now;
  }

  /**
   * The uploaded picture at an address (`AuthStore.findAvatarPicture`); `undefined` when there is none.
   * Its small copies are made when one is first asked for. A picture that cannot be read is served whole.
   */
  async getAvatarUpload(address: string, size: AvatarSize = FULL_AVATAR_SIZE): Promise<AvatarPicture | undefined> {
    if (size === FULL_AVATAR_SIZE) return this.store.findAvatarPicture(address);
    const found = await this.store.findSmallAvatar(address, size);
    if (found === undefined) return undefined;
    if (found.kind === "kept") return { contentType: "image/webp", bytes: found.bytes };
    const copies = await smallAvatars(found.source.bytes);
    if (copies === undefined) return found.source;
    await this.store.keepSmallAvatars(found.source, copies);
    return { contentType: "image/webp", bytes: copies[size] };
  }

  /** Vai paroles atjaunošana pa e-pastu ir konfigurēta (ir e-pasta senderis). */
  isPasswordResetEnabled(): boolean {
    return this.emailSender !== undefined;
  }

  /**
   * Pieprasa paroles atjaunošanu. Ja konts ar šo e-pastu eksistē, ģenerē vienreizēju
   * tokenu un nosūta reset linku. VIENMĒR pabeidzas klusi (enumeration novēršana) —
   * izsaucējs atgriež ģenerisku atbildi neatkarīgi no tā, vai konts pastāv. E-pasta
   * piegādes kļūdu ķeram un logojam (best-effort), lai neatklātu konta esamību.
   */
  async requestPasswordReset(email: string, locale: EmailLocale): Promise<void> {
    const sender = this.emailSender;
    if (!sender) {
      return; // funkcija atspējota (nav konfigurēta)
    }
    const user = await this.store.getUserByEmailNorm(normalize(email));
    if (!user || user.email === undefined) {
      return; // nav konta / nav e-pasta → klusi (enumeration novēršana)
    }
    const resetUrl = await this.prepareResetUrl(user.id);
    try {
      await sender.sendPasswordReset(user.email, resetUrl, locale);
    } catch (error) {
      // NEKAD nelogojam raw tokenu; piegādes kļūme neatklāj konta esamību klientam.
      console.error("[auth] password reset email delivery failed:", failureKind(error));
    }
  }

  /**
   * Admin "mīkstā" paroles atjaunošana (Fāze 2.1): nosūta lietotājam standarta reset
   * e-pastu. Vecā parole/sesijas paliek derīgas, līdz lietotājs pats izvēlas jaunu paroli.
   * Atšķirībā no `requestPasswordReset` (klusa enumerācijas dēļ), admin saņem skaidru
   * rezultātu (autentificēts admin — enumerācija nav drauds).
   */
  async adminSendResetEmail(userId: string, locale: EmailLocale): Promise<AdminResetResult> {
    const sender = this.emailSender;
    if (!sender) {
      return "disabled";
    }
    const user = await this.store.getUserById(userId);
    if (!user) {
      return "not_found";
    }
    if (user.email === undefined) {
      return "no_email";
    }
    const resetUrl = await this.prepareResetUrl(user.id);
    try {
      await sender.sendPasswordReset(user.email, resetUrl, locale);
    } catch (error) {
      console.error("[auth] admin reset email delivery failed:", failureKind(error));
      // NEatstāj aktīvu, NEpiegādātu reset tokenu pie kļūmes (Codex) — iztīra, tāpat kā
      // cietais ceļš. Neto rezultāts: lietotāja neizmantotie reset tokeni notīrīti (droši).
      await this.store.deleteUnusedPasswordResetTokens(user.id);
      return "email_failed";
    }
    return "sent";
  }

  /**
   * Admin "cietā" paroles atjaunošana (Fāze 2.1): anulē pašreizējo paroli (neizmantojams
   * hash) + atsauc VISAS sesijas (piespiedu izlogošana) + nosūta reset e-pastu. Drošības
   * sargs (Codex): mutācija notiek TIKAI pēc VEIKSMĪGAS e-pasta piegādes — ja sender nav
   * konfigurēts (`disabled`), nav e-pasta (`no_email`) vai piegāde neizdodas (`email_failed`),
   * paroli/sesijas NEAIZSKAR, lai NEKAD neatstātu lietotāju bez atjaunošanas kanāla.
   */
  async adminForcePasswordReset(userId: string, locale: EmailLocale): Promise<AdminResetResult> {
    const sender = this.emailSender;
    if (!sender) {
      return "disabled";
    }
    const user = await this.store.getUserById(userId);
    if (!user) {
      return "not_found";
    }
    if (user.email === undefined) {
      return "no_email";
    }
    const resetUrl = await this.prepareResetUrl(user.id);
    try {
      await sender.sendPasswordReset(user.email, resetUrl, locale);
    } catch (error) {
      console.error("[auth] admin force-reset email delivery failed:", failureKind(error));
      // Atritina tikko izveidoto (nepiegādāto) tokenu; paroli/sesijas NEAIZSKAR.
      await this.store.deleteUnusedPasswordResetTokens(user.id);
      return "email_failed";
    }
    // Tikai PĒC veiksmīgas piegādes: anulē paroli + atsauc sesijas. Reset tokens (tikko
    // izsniegtais) APZINĀTI pārdzīvo — lietotājs to izmanto, lai uzstādītu jaunu paroli.
    const unusableHash = await hashPassword(randomBytes(TOKEN_BYTES).toString("base64url"));
    await this.store.adminInvalidateCredentials(user.id, unusableHash, this.clock());
    this.onPasswordReset?.(user.id);
    return "sent";
  }

  /**
   * Izveido vienreizēju reset tokenu lietotājam un atgriež reset URL. Invalidē iepriekšējos
   * neizmantotos tokenus. Tokenu nodod URL hash daļā (#) — nenonāk servera/proxy logos / Referer.
   */
  private async prepareResetUrl(userId: string): Promise<string> {
    const now = this.clock();
    await this.store.deleteUnusedPasswordResetTokens(userId);
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    await this.store.createPasswordResetToken({
      tokenHash: hashToken(token),
      userId,
      createdAt: now,
      expiresAt: now + this.resetTtlMs
    });
    return `${this.appBaseUrl}/#reset=${token}`;
  }

  /**
   * Pabeidz paroles atjaunošanu ar tokenu no e-pasta. Atomiski (glabātavā): validē
   * tokenu, nomaina paroli, atsauc visas sesijas. Atgriež `true`, ja izdevās;
   * `false`, ja tokens nederīgs/beidzies/jau lietots.
   */
  async resetPassword(token: string, newPassword: string): Promise<boolean> {
    const newHash = await hashPassword(newPassword);
    const userId = await this.store.resetPasswordWithToken(
      hashToken(token),
      newHash,
      this.clock()
    );
    if (userId === undefined) {
      return false;
    }
    this.onPasswordReset?.(userId);
    return true;
  }

  /** A session for whoever knew the password `passwordHash` was made of; `undefined` when it is not the account's any more. */
  private async issueToken({ id, passwordHash }: Pick<UserRecord, "id" | "passwordHash">, now: number): Promise<string | undefined> {
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    const session = { tokenHash: hashToken(token), userId: id, createdAt: now, lastUsedAt: now, expiresAt: now + this.tokenTtlMs };
    return (await this.store.createAuthToken(session, passwordHash)) ? token : undefined;
  }

  private getDummyHash(): Promise<string> {
    if (this.dummyHash === undefined) {
      this.dummyHash = hashPassword("invalid-credentials-placeholder");
    }
    return this.dummyHash;
  }
}

/** Normalizē identifikatoru salīdzināšanai (lowercase + trim). */
function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toSelfUser(user: StoredUser): SelfUser {
  return {
    id: user.id,
    publicKey: user.publicKey,
    username: user.username,
    avatar: user.avatar,
    email: user.email,
    avatarVersion: user.updatedAt
  };
}
