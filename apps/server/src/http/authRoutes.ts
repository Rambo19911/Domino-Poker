import type { IncomingMessage, ServerResponse } from "node:http";

import { AVATAR_SIZES, FULL_AVATAR_SIZE, GAME_LANGUAGES, isStorableText, storableText, type AvatarSize } from "@domino-poker/shared";
import { z } from "zod";

import type { LoginSource } from "../admin/AdminStore.js";
import { emailField, passwordField, usernameField } from "../auth/authFields.js";
import { normalizeAvatar } from "../auth/avatarImage.js";
import type { AuthService, BanInfo, LoginInput, LoginResult } from "../auth/AuthService.js";
import { createUserLock } from "../daily/userLock.js";
import type { LeaderboardService } from "../leaderboard/LeaderboardService.js";
import type { WalletService } from "../wallet/WalletService.js";
import { applyCors, bearerToken, clientIp, writeJson } from "./httpUtils.js";
import { MAX_AVATAR_BYTES, readBinaryBody, readJsonBody } from "./readJsonBody.js";
import { RateLimiter } from "./rateLimiter.js";

/**
 * HTTP auth maršruti uz esošā raw HTTP servera (bez Express). `createAuthHandler`
 * atgriež funkciju, ko `httpServer.ts` izsauc PĒC `/health` un `/metrics`, PIRMS
 * 404. Funkcija atgriež `true`, ja ceļš bija `/auth/*` (apstrādāts), citādi `false`
 * (tad httpServer atbild ar 404). Anonīmā spēle šos maršrutus neizmanto.
 *
 * Drošība: Zod validē visas kravas; rate limiti login/register; CORS allowlist
 * (NE `*`); ģeneriskas login kļūdas (enumerācijas mazināšana); lietotājvārdi tiek
 * renderēti tikai kā teksts (klients) — šeit netiek atdots HTML.
 */

// Konta lauku shēmas (username/email/password) dzīvo `auth/authFields.ts` — viens avots,
// koplietots ar admin paneļa konta rediģēšanu (Fāze 2.1), lai noteikumi neizšķirtos.

const registerSchema = z.object({
  username: usernameField,
  password: passwordField,
  // E-pasts ir OBLIGĀTS: tas ir vienīgais paroles atjaunošanas kanāls (Fāze 5).
  email: emailField
});
const loginSchema = z.object({
  // Looked up, and written down as it was tried.
  username: z.string().min(1).max(40).transform(storableText),
  password: z.string().min(1).max(200)
});
const profileSchema = z.object({
  username: usernameField,
  avatar: z.string().min(1).max(64)
});
const localeField = z.enum(["lv", "en"]);
const forgotPasswordSchema = z.object({
  email: emailField,
  locale: localeField.optional()
});
const resetPasswordSchema = z.object({
  token: z.string().min(1).max(256),
  password: passwordField
});
const languageSchema = z.object({ language: z.enum(GAME_LANGUAGES) });

export interface AuthRoutesOptions {
  readonly auth: AuthService;
  /**
   * Globālā Leaderboard serviss (Leaderboard fāze). Ja `undefined`, leaderboard
   * maršruts atbild 503 (funkcija nav konfigurēta). Konstruēts kopā ar `auth`.
   */
  readonly leaderboard?: LeaderboardService | undefined;
  /**
   * Zelta monētu maks (Fāze 0). Ja `undefined` (glabātuve neatbalsta), bilance
   * netiek atgriezta `/auth/me` un starta bonuss netiek piešķirts.
   */
  readonly wallet?: WalletService | undefined;
  /** Atļauto izcelšu (Origin) saraksts CORS — NEKAD `*`. No `config.webOrigins`. */
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  /**
   * Dev režīmā (NODE_ENV != production) atspoguļo jebkuru localhost/127.0.0.1
   * izcelsmi neatkarīgi no porta, lai lokālā izstrāde (piem. `.bat` palaiž web uz
   * `127.0.0.1:3000`) strādātu bez WEB_ORIGIN konfigurēšanas. Prod paliek strikts.
   */
  readonly dev: boolean;
  /**
   * Vai uzticēties `X-Forwarded-For` rate-limit IP atvasināšanai (no `config.trustProxy`).
   * Ieslēgt TIKAI aiz uzticama reverse proxy; citādi header ir falsificējams.
   */
  readonly trustProxy: boolean;
  /**
   * Opcionāls login mēģinājuma reģistrētājs (admin-panel-plan.md, Fāze 0.4). Izsaukts
   * pēc katra `/auth/login` (veiksme + neveiksme) ar IP/lietotājvārdu/iznākumu. Fire-and-
   * forget (kļūda nedrīkst lauzt login). Injicē `index.ts`, ja glabātuve atbalsta admin.
   * An account made by `/auth/register` is signed in at once, for weeks: its attempt is told too.
   */
  readonly onLoginAttempt?: ((attempt: LoginAttemptInfo) => void) | undefined;
  /**
   * Opcionāla IP-bana pārbaude (Fāze 3.1, D1). Izsaukta login un register SĀKUMĀ (ir IP) → banots IP
   * saņem 403 pirms paroles apstrādes. Konta (user) banu pārbauda `AuthService.login`
   * (pirms token izdošanas). Injicē `index.ts`, ja bani konfigurēti.
   */
  readonly isIpBanned?: IpBanCheck | undefined;
  /**
   * Opcionāls signāls pēc FAKTISKAS username maiņas (PATCH /auth/me). Injicē `index.ts`
   * (kompozīcijas sakne, kopīgs ar admin rename ceļu): invalidē leaderboard kešu un
   * klusi pārstartē lietotāja aktīvās WS sesijas (`refreshUserSessions`), lai dzīvs
   * seat profils/čata identitāte nepaliek ar veco vārdu, kuru tikmēr var paņemt cits
   * konts (divi vienādi redzami vārdi). Fire-and-forget; avatar-only maiņa NEizsauc.
   */
  readonly onUsernameChanged?: ((userId: string) => void) | undefined;
  /**
   * Whether the account's name may not change now: the Weekly Cup shows the name
   * frozen at its draw while the account plays on (decision 29). Absent while the
   * cup is off. Only the name is held: the avatar and the rest stay editable.
   */
  readonly nameFrozen?: ((userId: string) => Promise<boolean>) | undefined;
}

/** The ban of an address, if it has one. */
type IpBanCheck = (ip: string) => Promise<BanInfo | undefined>;

/** Viena login mēģinājuma fakts audita reģistrēšanai (`login_attempts`). */
export interface LoginAttemptInfo {
  readonly usernameTried: string;
  readonly userId?: string | undefined;
  readonly ip: string;
  /** User-agent (D4 platformas segmentācijai); `undefined`, ja nav. */
  readonly userAgent?: string | undefined;
  readonly success: boolean;
  readonly source: LoginSource;
}

export type AuthHandler = (
  request: IncomingMessage,
  response: ServerResponse
) => Promise<boolean>;

export function createAuthHandler(options: AuthRoutesOptions): AuthHandler {
  // Login: 20/5min uz IP + 5 NEVEIKSMES/15min uz (lietotājvārds, IP) pāri; register: 5/h uz IP.
  // Atslēga ir pāris, nevis tikai lietotājvārds: citādi jebkurš ar 5 nepareizām parolēm
  // nobloķētu svešu kontu tā īpašniekam. Cena: minētājs ar daudzām adresēm saņem 5
  // mēģinājumus uz katru; to ierobežo IP limits un paroles stiprums.
  const loginIpLimiter = new RateLimiter(20, 5 * 60_000, options.clock);
  const signIn = limitedSignIn(options.auth, new RateLimiter(5, 15 * 60_000, options.clock));
  const registerLimiter = new RateLimiter(5, 60 * 60_000, options.clock);
  // Paroles atjaunošana: 10/15min uz IP + 3/h uz e-pastu; reset: 10/15min uz IP.
  const forgotIpLimiter = new RateLimiter(10, 15 * 60_000, options.clock);
  const forgotEmailLimiter = new RateLimiter(3, 60 * 60_000, options.clock);
  const resetIpLimiter = new RateLimiter(10, 15 * 60_000, options.clock);
  // Avatara augšupielāde: 10/15min uz IP.
  const avatarLimiter = new RateLimiter(10, 15 * 60_000, options.clock);
  // Leaderboard (publisks lasāmais): 100/15min uz IP (pret scraping; dāsns pārlūkam).
  const leaderboardLimiter = new RateLimiter(100, 15 * 60_000, options.clock);
  // Valodas maiņa (autentificēta, reta): 30/15min uz IP.
  const languageLimiter = new RateLimiter(30, 15 * 60_000, options.clock);
  // Profila maiņa: 20/15min uz KONTU (katra vārda maiņa pārstartē WS sesijas un
  // invalidē leaderboard kešu; atslēga ir konts, lai kopīga adrese netraucē citiem).
  const profileLimiter = new RateLimiter(20, 15 * 60_000, options.clock);

  return async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname;
    if (!path.startsWith("/auth/")) {
      return false;
    }
    applyCors(request, response, options.webOrigins, options.dev);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }

    try {
      if (request.method === "POST" && path === "/auth/register") {
        await handleRegister(
          request,
          response,
          options.auth,
          options.wallet,
          registerLimiter,
          options.trustProxy,
          options.onLoginAttempt,
          options.isIpBanned
        );
      } else if (request.method === "POST" && path === "/auth/login") {
        await handleLogin(
          request,
          response,
          options.auth,
          loginIpLimiter,
          signIn,
          options.trustProxy,
          options.onLoginAttempt,
          options.isIpBanned
        );
      } else if (request.method === "GET" && path === "/auth/me") {
        await handleMe(request, response, options.auth, options.leaderboard, options.wallet);
      } else if (request.method === "PATCH" && path === "/auth/me/language") {
        await handleSetLanguage(
          request,
          response,
          options.auth,
          options.leaderboard,
          languageLimiter,
          options.trustProxy
        );
      } else if (request.method === "PATCH" && path === "/auth/me") {
        await handleUpdateProfile(
          request,
          response,
          options.auth,
          profileLimiter,
          options.onUsernameChanged,
          options.nameFrozen
        );
      } else if (request.method === "GET" && path === "/auth/leaderboard") {
        await handleLeaderboard(
          request,
          response,
          options.auth,
          options.leaderboard,
          leaderboardLimiter,
          options.trustProxy
        );
      } else if (request.method === "POST" && path === "/auth/logout") {
        await handleLogout(request, response, options.auth);
      } else if (request.method === "POST" && path === "/auth/forgot-password") {
        await handleForgotPassword(
          request,
          response,
          options.auth,
          forgotIpLimiter,
          forgotEmailLimiter,
          options.trustProxy
        );
      } else if (request.method === "POST" && path === "/auth/reset-password") {
        await handleResetPassword(request, response, options.auth, resetIpLimiter, options.trustProxy);
      } else if (request.method === "POST" && path === "/auth/avatar") {
        await handleAvatarUpload(request, response, options.auth, avatarLimiter, options.trustProxy);
      } else if (request.method === "GET" && path.startsWith("/auth/avatar/")) {
        await handleAvatarFetch(response, options.auth, path.slice("/auth/avatar/".length), url.searchParams);
      } else {
        writeJson(response, 404, { error: "not_found" });
      }
    } catch (error) {
      console.error("[auth] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

async function handleRegister(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  wallet: WalletService | undefined,
  limiter: RateLimiter,
  trustProxy: boolean,
  onLoginAttempt: ((attempt: LoginAttemptInfo) => void) | undefined,
  isIpBanned: IpBanCheck | undefined
): Promise<void> {
  const ip = clientIp(request, trustProxy);
  if (!limiter.check(ip)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  if (await refusedAsBanned(response, ip, isIpBanned)) return;
  const wanted = await bodyOf(request, response, registerSchema);
  if (wanted === undefined) return;
  const result = await auth.register(wanted);
  if (!result.ok) {
    writeJson(response, 409, { error: result.error });
    return;
  }
  // Asked again, as the sign-in does: the ban may have come meanwhile.
  if (await refusedAsBanned(response, ip, isIpBanned)) {
    await auth.logout(result.token);
    return;
  }
  // Starta bonuss (Fāze 0): idempotenti piešķir 5000 monētas pēc reģistrācijas.
  // (repair-on-read `getBalance` to atkārtoti nodrošina pirmajā bilances lasījumā.)
  if (wallet) {
    await wallet.grantSignupBonus(result.user.id);
  }
  writeJson(response, 200, { token: result.token, user: result.user });
  // Answered by now: the account stands, whatever becomes of this.
  onLoginAttempt?.({ usernameTried: result.user.username, userId: result.user.id, ip, userAgent: userAgentOf(request), success: true, source: "register" });
}

const userAgentOf = ({ headers }: IncomingMessage): string | undefined => headers["user-agent"]?.slice(0, 256);

/** The answer to a name and a password sent from an address; `undefined`: too many wrong ones, so this one was not checked. */
type SignIn = (credentials: LoginInput, ip: string) => Promise<LoginResult | undefined>;

/**
 * Passwords for one name from one address are checked one after the other: whoever comes next is asked about the limit
 * only when the last one is counted. Sent at the same moment they would all be checked before the first is.
 */
function limitedSignIn(auth: AuthService, failures: RateLimiter): SignIn {
  const inTurn = createUserLock();
  return (credentials, ip) => {
    const failureKey = `${credentials.username.trim().toLowerCase()}|${ip}`;
    return inTurn(failureKey, async () => {
      if (failures.isLimited(failureKey)) return undefined;
      const result = await auth.login(credentials);
      // Skaita tikai nepareizas paroles; veiksme (arī banota konta pareiza parole) dzēš skaitītāju.
      if (!result.ok && result.error !== "banned") {
        failures.check(failureKey);
      } else {
        failures.reset(failureKey);
      }
      return result;
    });
  };
}

async function handleLogin(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  ipLimiter: RateLimiter,
  signIn: SignIn,
  trustProxy: boolean,
  onLoginAttempt: ((attempt: LoginAttemptInfo) => void) | undefined,
  isIpBanned: IpBanCheck | undefined
): Promise<void> {
  const ip = clientIp(request, trustProxy);
  if (!ipLimiter.check(ip)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  if (await refusedAsBanned(response, ip, isIpBanned)) return;
  const credentials = await bodyOf(request, response, loginSchema);
  if (credentials === undefined) return;
  const result = await signIn(credentials, ip);
  if (result === undefined) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  // Login mēģinājuma audits (veiksme + neveiksme); fire-and-forget (sk. LoginAttemptInfo).
  onLoginAttempt?.({
    usernameTried: credentials.username.trim(),
    // Veiksmē → pieslēgtā lietotāja id; neveiksmē → mēģinātā konta id, JA lietotājvārds
    // eksistēja (citādi undefined). Tā "pareizs username, nepareiza parole" mēģinājumi
    // parādās konkrētā spēlētāja login vēsturē (aizdomīguma signāls, Fāze 1.3).
    userId: result.ok ? result.user.id : result.userId,
    ip,
    userAgent: userAgentOf(request),
    success: result.ok,
    source: "password"
  });
  if (!result.ok) {
    if (result.error === "banned") {
      // Banots konts (parole bija pareiza) → 403 ar iemeslu/ilgumu; tokens NETIKA izsniegts.
      writeJson(response, 403, banPayload(result.ban));
      return;
    }
    writeJson(response, 401, { error: "invalid_credentials" });
    return;
  }
  // ATKĀRTOTA IP-bana pārbaude pēc veiksmes (Codex): ja IP tika banots STARP sākotnējo pārbaudi
  // un token izdošanu, atsaucam tikko izdoto tokenu un atbildam 403 (aizver IP-ban↔login sacensību).
  if (await refusedAsBanned(response, ip, isIpBanned)) {
    await auth.logout(result.token);
    return;
  }
  writeJson(response, 200, { token: result.token, user: result.user });
}

/** What was sent, or `undefined` once it has been refused. */
async function bodyOf<Body>(request: IncomingMessage, response: ServerResponse, schema: z.ZodType<Body>): Promise<Body | undefined> {
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return undefined;
  }
  const parsed = schema.safeParse(body.value);
  if (!parsed.success) writeJson(response, 400, { error: "invalid_input" });
  return parsed.data;
}

/** IP-bans (Fāze 3.1, D1): a banned address is answered with 403, and `true`: nothing more is done for it. */
async function refusedAsBanned(response: ServerResponse, ip: string, isIpBanned: IpBanCheck | undefined): Promise<boolean> {
  const ban = await isIpBanned?.(ip);
  if (ban === undefined) return false;
  writeJson(response, 403, banPayload(ban));
  return true;
}

/** Bana 403 atbildes ķermenis (iemesls + ilgums + beigu laiks; nav noslēpumu). */
function banPayload(ban: BanInfo): {
  error: "banned";
  reason: string;
  durationLabel: string;
  until: number | null;
} {
  return {
    error: "banned",
    reason: ban.reason,
    durationLabel: ban.durationLabel,
    until: ban.expiresAt ?? null
  };
}

async function handleMe(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  leaderboard: LeaderboardService | undefined,
  wallet: WalletService | undefined
): Promise<void> {
  const token = bearerToken(request);
  const user = token ? await auth.resolveToken(token) : undefined;
  if (!user) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  // rankBadge (Leaderboard fāze): globālā ranga emblēma main-lobby profilam; `null`,
  // ja ārpus badge-rangiem (31+) vai leaderboard nav konfigurēts.
  // balance (Fāze 0): zelta monētu bilance; `null`, ja maks nav konfigurēts. `getBalance`
  // ir repair-on-read → nodrošina starta bonusu (arī esošo lietotāju backfill).
  const [stats, language, rankBadge, balance] = await Promise.all([
    auth.getStats(user.id),
    auth.getLanguage(user.id),
    leaderboard ? leaderboard.getRankBadgeFor(user.id) : Promise.resolve(null),
    wallet ? wallet.getBalance(user.id) : Promise.resolve(null)
  ]);
  writeJson(response, 200, { user, stats: stats ?? null, language, rankBadge, balance });
}

/**
 * GET /auth/leaderboard?limit=N — publiskais tops (top N + izsaucēja paša stāvoklis).
 * Bearer ir OPCIONĀLS: ja dots un derīgs, `me` atspoguļo izsaucēja vietu; citādi
 * `me = anonymous`. `no-store` (atbilde ir per-user `me` dēļ; servera kešs absorbē
 * DB slodzi). `limit` clamp servisā uz `LEADERBOARD_SIZE`.
 */
async function handleLeaderboard(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  leaderboard: LeaderboardService | undefined,
  limiter: RateLimiter,
  trustProxy: boolean
): Promise<void> {
  if (leaderboard === undefined) {
    writeJson(response, 503, { error: "unavailable" });
    return;
  }
  if (!limiter.check(clientIp(request, trustProxy))) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const token = bearerToken(request);
  const user = token ? await auth.resolveToken(token) : undefined;
  const url = new URL(request.url ?? "/", "http://localhost");
  const rawLimit = Number(url.searchParams.get("limit"));
  // Nederīgs/iztrūkstošs limit → 0; serviss to clamp uz [1, size] (size = noklusējums).
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : Number.MAX_SAFE_INTEGER;
  const body = await leaderboard.getResponse(user?.id ?? null, limit);
  writeJson(response, 200, body);
}

/** PATCH /auth/me/language — autentificēts; saglabā konta spēles valodu (`en`/`lv`). */
async function handleSetLanguage(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  leaderboard: LeaderboardService | undefined,
  limiter: RateLimiter,
  trustProxy: boolean
): Promise<void> {
  const token = bearerToken(request);
  const user = token ? await auth.resolveToken(token) : undefined;
  if (!user) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  if (!limiter.check(clientIp(request, trustProxy))) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const parsed = languageSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  await auth.setLanguage(user.id, parsed.data.language);
  // Invalidē leaderboard kešu, lai valodas kolonna atspoguļojas uzreiz (nākamajā
  // GET /auth/leaderboard), nevis atpaliek līdz TTL (`refreshMs`). Opcionāls.
  leaderboard?.invalidate();
  writeJson(response, 200, { ok: true });
}

async function handleUpdateProfile(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  limiter: RateLimiter,
  onUsernameChanged: ((userId: string) => void) | undefined,
  nameFrozen: ((userId: string) => Promise<boolean>) | undefined
): Promise<void> {
  const token = bearerToken(request);
  const user = token ? await auth.resolveToken(token) : undefined;
  if (!user) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  if (!limiter.check(user.id)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const parsed = profileSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  if (parsed.data.username !== user.username && nameFrozen !== undefined && (await nameFrozen(user.id))) {
    writeJson(response, 409, { error: "username_frozen" });
    return;
  }
  const result = await auth.updateProfile(user.id, parsed.data);
  if (!result.ok) {
    const status = result.error === "not_found" ? 404 : result.error === "username_taken" ? 409 : 400;
    writeJson(response, status, { error: result.error });
    return;
  }
  // TIKAI pie faktiskas username maiņas (ne avatar-only) signalizē kompozīcijas
  // saknei (index.ts): tā invalidē leaderboard kešu (vecais vārds citādi paliek līdz
  // TTL) un klusi pārstartē lietotāja dzīvās WS sesijas (displayId/profils uzstādīts
  // tikai HELLO laikā). Citādi atbrīvoto vārdu var paņemt cits konts, kamēr vecais
  // vēl redzams pie galda/čatā (divi vienādi vārdi).
  if (result.user.username !== user.username) {
    onUsernameChanged?.(user.id);
  }
  writeJson(response, 200, { user: result.user });
}

async function handleLogout(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService
): Promise<void> {
  const token = bearerToken(request);
  if (token) {
    await auth.logout(token);
  }
  writeJson(response, 200, { ok: true });
}

async function handleForgotPassword(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  ipLimiter: RateLimiter,
  emailLimiter: RateLimiter,
  trustProxy: boolean
): Promise<void> {
  // Ja funkcija nav konfigurēta (nav e-pasta sendera) → 503; klients UI to slēpj.
  if (!auth.isPasswordResetEnabled()) {
    writeJson(response, 503, { error: "unavailable" });
    return;
  }
  if (!ipLimiter.check(clientIp(request, trustProxy))) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const parsed = forgotPasswordSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  if (!emailLimiter.check(parsed.data.email.trim().toLowerCase())) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  await auth.requestPasswordReset(parsed.data.email, parsed.data.locale ?? "lv");
  // VIENMĒR ģenerisks OK neatkarīgi no konta esamības (enumeration novēršana).
  writeJson(response, 200, { ok: true });
}

async function handleResetPassword(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  ipLimiter: RateLimiter,
  trustProxy: boolean
): Promise<void> {
  if (!auth.isPasswordResetEnabled()) {
    writeJson(response, 503, { error: "unavailable" });
    return;
  }
  if (!ipLimiter.check(clientIp(request, trustProxy))) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  const parsed = resetPasswordSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const ok = await auth.resetPassword(parsed.data.token, parsed.data.password);
  if (!ok) {
    writeJson(response, 400, { error: "invalid_token" });
    return;
  }
  writeJson(response, 200, { ok: true });
}

async function handleAvatarUpload(
  request: IncomingMessage,
  response: ServerResponse,
  auth: AuthService,
  limiter: RateLimiter,
  trustProxy: boolean
): Promise<void> {
  // Tikai autentificēts lietotājs maina SAVU avataru (identitāte no tokena).
  const token = bearerToken(request);
  const user = token === undefined ? undefined : await auth.resolveToken(token);
  if (!user) {
    writeJson(response, 401, { error: "unauthorized" });
    return;
  }
  if (!limiter.check(clientIp(request, trustProxy))) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readBinaryBody(request, MAX_AVATAR_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: body.status === 413 ? "too_large" : "invalid_input" });
    return;
  }
  // Glabājam un pasniedzam TIKAI servera pārkodētu WebP, nekad augšupielādētos baitus.
  const avatar = await normalizeAvatar(body.bytes);
  if (avatar === undefined) {
    writeJson(response, 400, { error: "invalid_image" });
    return;
  }
  const avatarVersion = await auth.setAvatarUpload(user.id, "image/webp", avatar);
  writeJson(response, 200, { user: { ...user, avatar: "custom", avatarVersion } });
}

/** `?s=`: the size asked for. Without it the whole picture, as the release before asks; `undefined`: no such size. */
function avatarSizeOf(params: URLSearchParams): AvatarSize | undefined {
  const asked = params.getAll("s");
  if (asked.length === 0) return FULL_AVATAR_SIZE;
  return AVATAR_SIZES.find((size) => asked.length === 1 && asked[0] === String(size));
}

async function handleAvatarFetch(
  response: ServerResponse,
  auth: AuthService,
  rawAddress: string,
  params: URLSearchParams
): Promise<void> {
  const size = avatarSizeOf(params);
  if (size === undefined) {
    writeJson(response, 400, { error: "invalid_size" });
    return;
  }
  // The account's public key, or its id: which of them it was must not show in the answer.
  let address: string;
  try {
    address = decodeURIComponent(rawAddress);
  } catch {
    // Bojāta procentu-kodēšana (`%`) — 404, nevis 500 (decodeURIComponent met).
    writeJson(response, 404, { error: "not_found" });
    return;
  }
  if (address.length === 0 || address.length > 64 || !isStorableText(address)) {
    writeJson(response, 404, { error: "not_found" });
    return;
  }
  const avatar = await auth.getAvatarUpload(address, size);
  if (!avatar) {
    writeJson(response, 404, { error: "not_found" });
    return;
  }
  // Fiksēts Content-Type + nosniff (anti-polyglot/XSS); immutable cache + ?v= klientā.
  response.writeHead(200, {
    "content-type": avatar.contentType === "image/jpeg" ? "image/jpeg" : "image/webp",
    "x-content-type-options": "nosniff",
    "cache-control": "public, max-age=31536000, immutable",
    "content-length": String(avatar.bytes.length)
  });
  response.end(Buffer.from(avatar.bytes));
}
