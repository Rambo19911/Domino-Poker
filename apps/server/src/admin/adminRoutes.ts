import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";

import { isStorableText, SWITCH_KEYS } from "@domino-poker/shared";
import { z } from "zod";

import { emailField, usernameField } from "../auth/authFields.js";
import { andDonations, type CupAdmin } from "../cup/CupAdmin.js";
import { adminCupOverviewSchema } from "../cup/cupAdminView.js";
import { clientIp, isAllowedOrigin, writeJson } from "../http/httpUtils.js";
import { readJsonBody } from "../http/readJsonBody.js";
import { RateLimiter } from "../http/rateLimiter.js";
import type { LeaderboardService } from "../leaderboard/LeaderboardService.js";
import { inOneSpelling } from "../net/ipAddress.js";
import type { ReleaseHistoryEntry } from "../releaseNotes/ReleaseNotes.js";
import type { PuzzleStore } from "../storage/PuzzleStore.js";
import type { SwitchService } from "../switches/SwitchService.js";
import { utcDayKey } from "../time/utcDay.js";
import { adminUpdateSchema, type UpdateAdminView } from "../update/updateAdminView.js";
import type { UpdateService } from "../update/UpdateService.js";
import type { AdminAnalyticsService, CoinFlowDays } from "./AdminAnalyticsService.js";
import type { AdminAuthService } from "./AdminAuthService.js";
import type { AdminAuditService } from "./AdminAuditService.js";
import type { AdminInvitationsService } from "./AdminInvitationsService.js";
import type { AdminPlayerGovernanceService } from "./AdminPlayerGovernanceService.js";
import type { AdminPlayerService } from "./AdminPlayerService.js";
import type { AdminPlayerWriteService } from "./AdminPlayerWriteService.js";
import type { BanService } from "./BanService.js";
import type { ChatModerationService } from "./ChatModerationService.js";
import {
  ADMIN_CHALLENGE_COOKIE,
  ADMIN_CSRF_COOKIE,
  ADMIN_CSRF_HEADER,
  ADMIN_SESSION_COOKIE,
  ADMIN_UNATTENDED_HEADER,
  parseCookies,
  serializeCookie
} from "./cookies.js";

/**
 * Admin paneļa HTTP maršruti (`/admin/*`, sk. `docs/TODO/admin-panel-plan.md`, Fāze 0).
 * Pilnīgi atsevišķa auth no spēlētājiem: parole + e-pasta OTP 2FA, sesija sīkdatnē
 * (`HttpOnly`+`Secure`+`SameSite=Strict`) + CSRF double-submit mutējošiem pieprasījumiem.
 * Mounted TIKAI ja admin iespējots (`config.admin.enabled`). Aizsardzība:
 *   1) per-IP + per-identitāte rate-limit login/verify (brute-force);
 *   2) konstantas formas login atbilde (neatklāj, vai parole pareiza);
 *   3) OTP vienreizējs + attempts cap + TTL (glabātavā);
 *   4) `requireAdmin` guard + CSRF visiem mutējošiem maršrutiem;
 *   5) audit ieraksts katrai mutācijai.
 */

export const MAX_ADMIN_BODY_BYTES = 2048;
/** Login: 5 mēģinājumi uz IP / 15 min. */
const LOGIN_RATE_LIMIT = 5;
/** Verify: 10 mēģinājumi uz IP / 15 min (OTP attempts cap ir papildu glabātavā). */
const VERIFY_RATE_LIMIT = 10;
const RATE_WINDOW_MS = 15 * 60 * 1000;
/** Izaicinājuma sīkdatnes mūžs = OTP derīgums (10 min); serveris laiku pārbauda pats. */
const CHALLENGE_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;
/** Audit saraksta lapas izmērs (drošs maksimums). */
const AUDIT_MAX_LIMIT = 100;
const AUDIT_DEFAULT_LIMIT = 50;
/** Sīkdatnes dzīves ilgums = sesijas TTL (8h). */
const COOKIE_MAX_AGE_MS = 8 * 60 * 60 * 1000;

const loginSchema = z.object({ password: z.string().min(1).max(200) });
const verifySchema = z.object({ code: z.string().regex(/^\d{6}$/u) });

/** Fāze 2 bilances/statistikas korekciju drošie izmēri + obligātā pamatojuma garums. */
const COIN_ADJUST_LIMIT = 100_000_000;
const STATS_LIMIT = 1_000_000;
const REASON_MAX = 500;
/** What the admin writes: refused before anything is done if the audit log can not keep it. */
export const writtenByAdmin = z.string().trim().refine(isStorableText);

/** Fāze 2.1 — konta rediģēšana (vismaz viens lauks). username/email no koplietotā `authFields`. */
const accountUpdateSchema = z
  .object({
    displayName: usernameField.optional(),
    email: emailField.optional(),
    avatar: z.string().min(1).max(64).optional()
  })
  .refine((v) => v.displayName !== undefined || v.email !== undefined || v.avatar !== undefined);

/** Fāze 2.2 — statistikas korekcija (obligāts iemesls → audit). */
const statsAdjustSchema = z.object({
  wins: z.number().int().min(0).max(STATS_LIMIT),
  losses: z.number().int().min(0).max(STATS_LIMIT),
  reason: writtenByAdmin.min(1).max(REASON_MAX)
});

/** Fāze 2.3 — valūtas korekcija. `adjustmentId` = idempotences atslēga (serveris ģenerē, ja nav). */
const coinsAdjustSchema = z.object({
  delta: z
    .number()
    .int()
    .min(-COIN_ADJUST_LIMIT)
    .max(COIN_ADJUST_LIMIT)
    .refine((d) => d !== 0),
  reason: writtenByAdmin.min(1).max(REASON_MAX),
  adjustmentId: z.string().uuid().optional()
});

/** Fāze 2.1 — paroles reset (locale reset e-pastam; noklusējums `en`). */
const resetSchema = z.object({ locale: z.enum(["lv", "en"]).optional() });

/** Fāze 3.1 — bana ievade. `durationDays` obligāts tikai `temporary` banam. */
const MAX_BAN_DAYS = 3650;
const banFields = z.object({
  reason: writtenByAdmin.min(1).max(REASON_MAX),
  kind: z.enum(["permanent", "temporary"]),
  durationDays: z.number().int().min(1).max(MAX_BAN_DAYS).optional()
});
// Temporary banam jābūt `durationDays` (permanent — nav vajadzīgs). Inline (Zod izsecina param).
const banSchema = banFields.refine((v) => v.kind === "permanent" || v.durationDays !== undefined);
const ipBanSchema = banFields
  // Validē IP FORMĀTU (NE tikai garumu) — citādi nederīgs IP tiktu saglabāts, bet `clientIp()`
  // salīdzināšana login/WS to nekad netrāpītu (kluss no-op bans). `isIP` → 0 nederīgam.
  // An IPv6 address typed in another spelling would be missed just as silently: it is kept in the one of `clientIp()`.
  .extend({ ip: z.string().trim().refine((v) => isIP(v) !== 0).transform(inOneSpelling) })
  .refine((v) => v.kind === "permanent" || v.durationDays !== undefined);

/** Fāze 3.2 — čata moderācija (bloķētais vārds + admin paziņojums). */
const blockedWordSchema = z.object({ word: writtenByAdmin.min(1).max(64) });
const announceSchema = z.object({ text: writtenByAdmin.min(1).max(REASON_MAX) });

export type AdminHandler = (
  request: IncomingMessage,
  response: ServerResponse
) => Promise<boolean>;

export interface AdminRoutesOptions {
  readonly adminAuth: AdminAuthService;
  readonly audit: AdminAuditService;
  readonly players: AdminPlayerService;
  /** Spēlētāju rakstīšanas operācijas (Fāze 2): konts/statistika/valūta/parole. */
  readonly playerWrites: AdminPlayerWriteService;
  /** Bani (Fāze 3.1): ban/ip-ban/list/revoke. */
  readonly bans: BanService;
  /** Čata moderācija (Fāze 3.2): bloķēto vārdu saraksts. */
  readonly chatModeration: ChatModerationService;
  /** Admin čata paziņojuma izsūtīšana (index.ts: LobbyChat.announce + gateway broadcast). */
  readonly onAnnounce: (text: string) => boolean;
  /** Analītika (Fāze 4A): pārskats/aktivitāte/segmenti. */
  readonly analytics: AdminAnalyticsService;
  /** Pārvaldība (Fāze 4B.2): eksports + hard-delete. */
  readonly governance: AdminPlayerGovernanceService;
  /** Leaderboard skats (Fāze 4A.3); `undefined`, ja nav konfigurēts. */
  readonly leaderboard?: LeaderboardService | undefined;
  /** Leaderboard konfigurācija (read-only skats). */
  readonly leaderboardConfig: { readonly minGames: number; readonly size: number };
  /** The Weekly Cup's admin view and actions; `undefined` while the cup is off (`CUP_MODE=off`). */
  readonly cup?: Pick<CupAdmin, "overview" | "resume" | "cancel" | "donationsGoingBack" | "retrySettlement"> | undefined;
  readonly updates: AdminUpdates;
  /** Without them the path is not there. */
  readonly switches?: AdminSwitches | undefined;
  /** Who invited a player and whom they invited. Without it the path is not there. */
  readonly invitations?: Pick<AdminInvitationsService, "of"> | undefined;
  readonly webOrigins: readonly string[];
  readonly clock: () => number;
  readonly dev: boolean;
  readonly trustProxy: boolean;
}

/** The update service as the admin sees and steers it. */
export interface AdminUpdates {
  readonly service: Pick<UpdateService, "view" | UpdateAction>;
  /** Every release with its internal notes. */
  readonly history: () => Promise<readonly ReleaseHistoryEntry[]>;
}

/** The switches of the parts of the game, and what may be a reason to use one. */
export interface AdminSwitches {
  readonly service: Pick<SwitchService, "view" | "set">;
  readonly busy: () => {
    /** Pages on the social line. */
    readonly connections: number;
    /** Reviews that wait for the server to make them. */
    readonly queue: number;
    /** Of the processor, over the last minute: 1 is as much as it can do. Always 0 on Windows, which does not count it. */
    readonly load: number;
  };
  /** Beside the switch of the puzzles stands how long the stock lasts. */
  readonly puzzles: Pick<PuzzleStore, "lasts">;
}

/** Spēlētāju saraksta/login lapas drošie izmēri. */
const PLAYERS_MAX_LIMIT = 100;
const PLAYERS_DEFAULT_LIMIT = 25;
const LOGINS_MAX_LIMIT = 100;
const LOGINS_DEFAULT_LIMIT = 25;
/** The games of everybody on a page are counted for it. */
const INVITED_MAX_LIMIT = 50;
const INVITED_DEFAULT_LIMIT = 25;

export function createAdminHandler(options: AdminRoutesOptions): AdminHandler {
  const ipLimiter = new RateLimiter(LOGIN_RATE_LIMIT, RATE_WINDOW_MS, options.clock);
  const verifyIpLimiter = new RateLimiter(VERIFY_RATE_LIMIT, RATE_WINDOW_MS, options.clock);
  // Globāla (visām adresēm kopīga) limita šeit apzināti NAV: to jebkurš varēja izsmelt un
  // tā nobloķēt vienīgo adminu. Paroli sargā limits uz IP, OTP — mēģinājumu griesti glabātavā.
  // Pilna PII eksporta limits (Fāze 4B.2, Codex): 20 / 15 min uz IP.
  const exportLimiter = new RateLimiter(20, RATE_WINDOW_MS, options.clock);
  const secureCookies = !options.dev;

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (!path.startsWith("/admin/")) {
      return false;
    }
    applyAdminCors(request, response, options.webOrigins, options.dev);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }

    try {
      if (path === "/admin/login" && request.method === "POST") {
        await handleLogin(request, response, options, ipLimiter);
        return true;
      }
      if (path === "/admin/verify" && request.method === "POST") {
        await handleVerify(request, response, options, verifyIpLimiter, secureCookies);
        return true;
      }
      if (path === "/admin/logout" && request.method === "POST") {
        await handleLogout(request, response, options, secureCookies);
        return true;
      }
      if (path === "/admin/session" && request.method === "GET") {
        await handleSession(request, response, options);
        return true;
      }
      if (path === "/admin/audit" && request.method === "GET") {
        await handleAudit(request, response, options);
        return true;
      }
      if (path === "/admin/players" && request.method === "GET") {
        await handlePlayersSearch(request, response, options);
        return true;
      }
      // Bani (Fāze 3.1). `/admin/bans/ip` ir EKSAKTS (pirms revoke regex, kas prasa `/revoke`).
      if (path === "/admin/bans" && request.method === "GET") {
        await handleBansList(request, response, options);
        return true;
      }
      if (path === "/admin/bans/ip" && request.method === "POST") {
        await handleIpBan(request, response, options);
        return true;
      }
      const banRevokeMatch = /^\/admin\/bans\/([^/]+)\/revoke$/u.exec(path);
      if (banRevokeMatch && request.method === "POST") {
        await handleBanRevoke(request, response, options, decodeURIComponent(banRevokeMatch[1]!));
        return true;
      }
      // Čata moderācija (Fāze 3.2).
      if (path === "/admin/chat/blocked-words" && request.method === "GET") {
        await handleBlockedWordsList(request, response, options);
        return true;
      }
      if (path === "/admin/chat/blocked-words" && request.method === "POST") {
        await handleBlockedWordAdd(request, response, options);
        return true;
      }
      const blockedWordMatch = /^\/admin\/chat\/blocked-words\/([^/]+)$/u.exec(path);
      if (blockedWordMatch && request.method === "DELETE") {
        await handleBlockedWordRemove(request, response, options, decodeURIComponent(blockedWordMatch[1]!));
        return true;
      }
      if (path === "/admin/chat/announce" && request.method === "POST") {
        await handleAnnounce(request, response, options);
        return true;
      }
      // Analītika (Fāze 4A, read-only, guard-only).
      if (path === "/admin/analytics/overview" && request.method === "GET") {
        await handleAnalyticsOverview(request, response, options);
        return true;
      }
      if (path === "/admin/analytics/activity" && request.method === "GET") {
        await handleAnalyticsActivity(request, response, options, "json");
        return true;
      }
      if (path === "/admin/analytics/activity.csv" && request.method === "GET") {
        await handleAnalyticsActivity(request, response, options, "csv");
        return true;
      }
      if (path === "/admin/analytics/coins" && request.method === "GET") {
        await handleAnalyticsCoins(request, response, options);
        return true;
      }
      if (path === "/admin/analytics/visits" && request.method === "GET") {
        await handleAnalyticsVisits(request, response, options);
        return true;
      }
      if (path === "/admin/analytics/segments" && request.method === "GET") {
        await handleAnalyticsSegments(request, response, options);
        return true;
      }
      if (path === "/admin/analytics/leaderboard" && request.method === "GET") {
        await handleAnalyticsLeaderboard(request, response, options);
        return true;
      }
      // The Weekly Cup (slice 6): one read, three actions on a cup.
      if (path === "/admin/cup" && request.method === "GET") {
        await handleCupOverview(request, response, options);
        return true;
      }
      const cupMatch = /^\/admin\/cup\/([^/]+)\/(resume|cancel|retry-settlement)$/u.exec(path);
      if (cupMatch && request.method === "POST") {
        await handleCupAction(request, response, options, decodeURIComponent(cupMatch[1]!), cupMatch[2] as CupAction);
        return true;
      }
      // The update service (slice U6): one read, three buttons.
      if (path === "/admin/update" && request.method === "GET") {
        await handleUpdateView(request, response, options);
        return true;
      }
      const updateMatch = /^\/admin\/update\/(force|cancel|rollback)$/u.exec(path);
      if (updateMatch && request.method === "POST") {
        await handleUpdateAction(request, response, options, updateMatch[1] as UpdateAction);
        return true;
      }
      if (path === "/admin/switches" && options.switches !== undefined) {
        if (request.method === "GET") {
          await handleSwitchesView(request, response, options, options.switches);
          return true;
        }
        if (request.method === "POST") {
          await handleSwitchChange(request, response, options, options.switches);
          return true;
        }
      }
      const playerMatch =
        /^\/admin\/players\/([^/]+)(?:\/(logins|invitations|stats|coins|reset-password|send-reset-email|ban|export))?$/u.exec(
          path
        );
      if (playerMatch) {
        const userId = decodeURIComponent(playerMatch[1]!);
        const sub = playerMatch[2];
        const method = request.method;
        // Lasīšana (Fāze 1): GET pārskats / login vēsture.
        if (method === "GET" && sub === undefined) {
          await handlePlayerOverview(request, response, options, userId);
          return true;
        }
        if (method === "GET" && sub === "logins") {
          await handlePlayerLogins(request, response, options, userId);
          return true;
        }
        if (method === "GET" && sub === "invitations" && options.invitations !== undefined) {
          await handlePlayerInvitations(request, response, options, options.invitations, userId);
          return true;
        }
        // Rakstīšana (Fāze 2): mutācijas → requireCsrf + audit servisā.
        if (method === "PATCH" && sub === undefined) {
          await handleAccountUpdate(request, response, options, userId);
          return true;
        }
        if (method === "PATCH" && sub === "stats") {
          await handleStatsAdjust(request, response, options, userId);
          return true;
        }
        if (method === "POST" && sub === "coins") {
          await handleCoinsAdjust(request, response, options, userId);
          return true;
        }
        if (method === "POST" && sub === "reset-password") {
          await handleResetPassword(request, response, options, userId, "force");
          return true;
        }
        if (method === "POST" && sub === "send-reset-email") {
          await handleResetPassword(request, response, options, userId, "soft");
          return true;
        }
        if (method === "POST" && sub === "ban") {
          await handlePlayerBan(request, response, options, userId);
          return true;
        }
        // Pārvaldība (Fāze 4B.2): eksports (GET, audit+rate-limit) + hard-delete (DELETE, CSRF).
        if (method === "GET" && sub === "export") {
          await handlePlayerExport(request, response, options, userId, exportLimiter);
          return true;
        }
        if (method === "DELETE" && sub === undefined) {
          await handlePlayerDelete(request, response, options, userId);
          return true;
        }
      }
      writeJson(response, 404, { error: "not_found" });
    } catch (error) {
      console.error("[admin] route error:", error);
      if (!response.headersSent) {
        writeJson(response, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}

async function handleLogin(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  ipLimiter: RateLimiter
): Promise<void> {
  const ip = clientIp(request, options.trustProxy);
  if (!ipLimiter.check(ip)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = loginSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  // Konstantas formas atbilde: VIENMĒR 200 { ok: true } neatkarīgi no tā, vai parole
  // pareiza vai vai e-pasts aizgāja (paroles oracle novēršana — Codex). `login` palaiž
  // vienādu scrypt darbu abos ceļos un sūta e-pastu fire-and-forget (kļūme logota, ne atklāta).
  const challenge = await options.adminAuth.login(parsed.data.password);
  // Sīkdatne tiek uzlikta VIENMĒR (nepareizai parolei — nederīga), lai tās esamība neko neatklāj.
  response.setHeader(
    "Set-Cookie",
    serializeCookie(ADMIN_CHALLENGE_COOKIE, challenge, {
      maxAgeMs: CHALLENGE_COOKIE_MAX_AGE_MS,
      httpOnly: true,
      secure: !options.dev
    })
  );
  writeJson(response, 200, { ok: true });
}

async function handleVerify(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  verifyIpLimiter: RateLimiter,
  secureCookies: boolean
): Promise<void> {
  const ip = clientIp(request, options.trustProxy);
  if (!verifyIpLimiter.check(ip)) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = verifySchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const userAgent = typeof request.headers["user-agent"] === "string"
    ? request.headers["user-agent"].slice(0, 256)
    : undefined;
  const challenge = parseCookies(request).get(ADMIN_CHALLENGE_COOKIE);
  const issued = await options.adminAuth.verify(parsed.data.code, challenge, { ip, userAgent });
  if (!issued) {
    // Neveiksmīgs 2FA mēģinājums ir drošības signāls (brute-force) → auditē.
    await options.audit.record({ action: "admin.verify_failed", summary: "Failed 2FA code attempt", ip });
    writeJson(response, 401, { error: "invalid_code" });
    return;
  }
  response.setHeader("Set-Cookie", [
    serializeCookie(ADMIN_CHALLENGE_COOKIE, "", { maxAgeMs: 0, httpOnly: true, secure: secureCookies }),
    ...sessionCookies(issued.token, issued.csrf, COOKIE_MAX_AGE_MS, secureCookies)
  ]);
  await options.audit.record({
    action: "admin.login",
    summary: "Admin signed in (2FA verified)",
    ip
  });
  // CSRF tokenu atdodam arī ķermenī, lai SPA to var glabāt atmiņā (papildus sīkdatnei).
  writeJson(response, 200, { ok: true, csrf: issued.csrf });
}

/** The two cookies of a session: they begin, are prolonged and end together. */
function sessionCookies(token: string, csrf: string, maxAgeMs: number, secure: boolean): string[] {
  return [
    serializeCookie(ADMIN_SESSION_COOKIE, token, { maxAgeMs, httpOnly: true, secure }),
    serializeCookie(ADMIN_CSRF_COOKIE, csrf, { maxAgeMs, httpOnly: false, secure })
  ];
}

/** The answers under way that prolong the cookies, each with its session's token. */
const prolonging = new Map<ServerResponse, string>();

async function handleLogout(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  secureCookies: boolean
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  await options.adminAuth.logout(session.token);
  // An answer still being made would bring the cookies back after this one.
  for (const [late, token] of prolonging) {
    if (token === session.token && !late.headersSent) late.removeHeader("Set-Cookie");
  }
  // Dzēš sīkdatnes (Max-Age 0).
  response.setHeader("Set-Cookie", sessionCookies("", "", 0, secureCookies));
  await options.audit.record({ action: "admin.logout", summary: "Admin signed out", ip: session.ip });
  writeJson(response, 200, { ok: true });
}

async function handleSession(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  writeJson(response, 200, { authenticated: true });
}

async function handleAudit(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const limit = clampInt(url.searchParams.get("limit"), AUDIT_DEFAULT_LIMIT, 1, AUDIT_MAX_LIMIT);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
  const entries = await options.audit.list(limit, offset);
  writeJson(response, 200, { entries });
}

/** GET /admin/players?q=&limit=&offset= — meklēšana (Fāze 1.1). Lasīšana, bez CSRF. */
async function handlePlayersSearch(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const rawQuery = url.searchParams.get("q") ?? undefined;
  const query = rawQuery !== undefined && rawQuery.trim() !== "" ? rawQuery.slice(0, 200) : undefined;
  const limit = clampInt(url.searchParams.get("limit"), PLAYERS_DEFAULT_LIMIT, 1, PLAYERS_MAX_LIMIT);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
  const players = await options.players.search(query, limit, offset);
  writeJson(response, 200, { players });
}

/** GET /admin/players/:id — profila pārskats (Fāze 1.2). */
async function handlePlayerOverview(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const overview = await options.players.getOverview(userId);
  if (!overview) {
    writeJson(response, 404, { error: "player_not_found" });
    return;
  }
  writeJson(response, 200, overview);
}

/** GET /admin/players/:id/logins?limit=&offset= — login vēsture (Fāze 1.3). */
async function handlePlayerLogins(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const limit = clampInt(url.searchParams.get("limit"), LOGINS_DEFAULT_LIMIT, 1, LOGINS_MAX_LIMIT);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
  const page = await options.players.getLoginHistory(userId, limit, offset);
  writeJson(response, 200, page);
}

/** GET /admin/players/:id/invitations?limit=&offset= — a page of whom the player invited, with what is said of all of them. */
async function handlePlayerInvitations(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  invitations: NonNullable<AdminRoutesOptions["invitations"]>,
  userId: string
): Promise<void> {
  if (!(await requireAdmin(request, response, options, { requireCsrf: false }))) {
    return;
  }
  const { searchParams } = new URL(request.url ?? "/", "http://localhost");
  const limit = clampInt(searchParams.get("limit"), INVITED_DEFAULT_LIMIT, 1, INVITED_MAX_LIMIT);
  const offset = clampInt(searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
  writeJson(response, 200, await invitations.of(userId, limit, offset));
}

/** PATCH /admin/players/:id — konta rediģēšana (Fāze 2.1). Mutācija → CSRF + audit. */
async function handleAccountUpdate(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = accountUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const outcome = await options.playerWrites.updateAccount(userId, parsed.data, { ip: session.ip });
  switch (outcome) {
    case "updated":
      writeJson(response, 200, { ok: true });
      return;
    case "not_found":
      writeJson(response, 404, { error: "player_not_found" });
      return;
    case "username_taken":
    case "email_taken":
      writeJson(response, 409, { error: outcome });
      return;
    case "invalid_avatar":
      writeJson(response, 400, { error: "invalid_avatar" });
      return;
  }
}

/** PATCH /admin/players/:id/stats — statistikas korekcija (Fāze 2.2). */
async function handleStatsAdjust(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = statsAdjustSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const outcome = await options.playerWrites.correctStats(userId, parsed.data, { ip: session.ip });
  if (outcome === "not_found") {
    writeJson(response, 404, { error: "player_not_found" });
    return;
  }
  writeJson(response, 200, { ok: true });
}

/** POST /admin/players/:id/coins — valūtas korekcija (Fāze 2.3). */
async function handleCoinsAdjust(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = coinsAdjustSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  // `adjustmentId` ir idempotences atslēga: ja klients to nesūta, serveris ģenerē svaigu
  // (degradē graciozi — tikai klienta paša retry nav dedublēts; UI vienmēr sūta savu).
  const adjustmentId = parsed.data.adjustmentId ?? randomUUID();
  const outcome = await options.playerWrites.adjustCoins(
    userId,
    { delta: parsed.data.delta, reason: parsed.data.reason, adjustmentId },
    { ip: session.ip }
  );
  switch (outcome.kind) {
    case "ok":
      writeJson(response, 200, { balance: outcome.balance, applied: outcome.applied });
      return;
    case "insufficient":
      writeJson(response, 409, { error: "insufficient_balance" });
      return;
    case "not_found":
      writeJson(response, 404, { error: "player_not_found" });
      return;
  }
}

/**
 * POST /admin/players/:id/reset-password (`force`) vai /send-reset-email (`soft`) — Fāze 2.1.
 * Cietais variants anulē paroli + atsauc sesijas TIKAI pēc veiksmīgas e-pasta piegādes.
 */
async function handleResetPassword(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string,
  mode: "soft" | "force"
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = resetSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const locale = parsed.data.locale ?? "en";
  const ctx = { ip: session.ip };
  const result =
    mode === "force"
      ? await options.playerWrites.forcePasswordReset(userId, locale, ctx)
      : await options.playerWrites.sendResetEmail(userId, locale, ctx);
  switch (result) {
    case "sent":
      writeJson(response, 200, { ok: true });
      return;
    case "not_found":
      writeJson(response, 404, { error: "player_not_found" });
      return;
    case "no_email":
      writeJson(response, 400, { error: "no_email" });
      return;
    case "disabled":
      writeJson(response, 400, { error: "reset_disabled" });
      return;
    case "email_failed":
      writeJson(response, 502, { error: "email_failed" });
      return;
  }
}

/** GET /admin/chat/blocked-words — saraksts (Fāze 3.2). Lasīšana, bez CSRF. */
async function handleBlockedWordsList(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  writeJson(response, 200, { words: options.chatModeration.list() });
}

/** POST /admin/chat/blocked-words {word} — pievieno bloķēto vārdu (Fāze 3.2). */
async function handleBlockedWordAdd(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = blockedWordSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const word = await options.chatModeration.add(parsed.data.word, { ip: session.ip });
  writeJson(response, 200, { word });
}

/** DELETE /admin/chat/blocked-words/:word — noņem bloķēto vārdu (Fāze 3.2). */
async function handleBlockedWordRemove(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  word: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  await options.chatModeration.remove(word, { ip: session.ip });
  writeJson(response, 200, { ok: true });
}

/** POST /admin/chat/announce {text} — admin paziņojums čatā no "Admin" (Fāze 3.2). */
async function handleAnnounce(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = announceSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const sent = options.onAnnounce(parsed.data.text);
  if (!sent) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  await options.audit.record({
    action: "chat.announce",
    targetType: "chat",
    summary: "Posted an admin chat announcement",
    diff: { text: parsed.data.text },
    ip: session.ip
  });
  writeJson(response, 200, { ok: true });
}

/** GET /admin/analytics/overview — pārskata metrikas (Fāze 4A.1). */
async function handleAnalyticsOverview(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  writeJson(response, 200, await options.analytics.overview());
}

/** GET /admin/analytics/activity[.csv]?days=N — aktivitātes laikrinda (Fāze 4A.1). */
async function handleAnalyticsActivity(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  format: "json" | "csv"
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const days = clampInt(url.searchParams.get("days"), 30, 1, 365);
  const rows = await options.analytics.activity(days);
  if (format === "csv") {
    const csv = ["date,registrations,logins", ...rows.map((r) => `${r.date},${r.registrations},${r.logins}`)].join("\n");
    response.setHeader("Content-Disposition", 'attachment; filename="activity.csv"');
    response.writeHead(200, { "Content-Type": "text/csv; charset=utf-8" });
    response.end(csv);
    return;
  }
  writeJson(response, 200, { days: rows });
}

/** GET /admin/analytics/coins?days=7|30 — coins in and out per ledger reason. */
async function handleAnalyticsCoins(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const days = weekOrMonth(new URL(request.url ?? "/", "http://localhost").searchParams.get("days"));
  if (days === null) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  writeJson(response, 200, { rows: await options.analytics.coins(days) });
}

function weekOrMonth(days: string | null): CoinFlowDays | null {
  if (days === "7") return 7;
  return days === "30" ? 30 : null;
}

/** An ISO code, or `Unknown`, as `visit_counts` has them. */
const COUNTRY = /^(?:[A-Z]{2}|Unknown)?$/u;

/** GET /admin/analytics/visits?days=7|30&without=LV — visits and games, guests included, without one country if asked. */
async function handleAnalyticsVisits(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const { searchParams } = new URL(request.url ?? "/", "http://localhost");
  const days = weekOrMonth(searchParams.get("days"));
  const without = searchParams.get("without") ?? "";
  if (days === null || !COUNTRY.test(without)) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  writeJson(response, 200, await options.analytics.visits(days, without));
}

/** GET /admin/analytics/segments — jaunie/neaktīvie/aizdomīgie (Fāze 4A.2). */
async function handleAnalyticsSegments(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const segments = await options.analytics.segments({
    newWithinDays: 7,
    inactiveAfterDays: 30,
    suspiciousWithinDays: 7,
    suspiciousMinFailed: 5,
    limit: 50,
    geoWithinDays: 30
  });
  writeJson(response, 200, segments);
}

/** GET /admin/analytics/leaderboard — read-only skats + konfigurācija (Fāze 4A.3). */
async function handleAnalyticsLeaderboard(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  if (!options.leaderboard) {
    writeJson(response, 200, { leaderboard: null, config: options.leaderboardConfig });
    return;
  }
  const leaderboard = await options.leaderboard.getResponse(null, options.leaderboardConfig.size);
  writeJson(response, 200, { leaderboard, config: options.leaderboardConfig });
}

/** GET /admin/players/:id/export — pilns PII eksports (Fāze 4B.2). Rate-limit + audit + no-store. */
async function handlePlayerExport(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string,
  limiter: RateLimiter
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  if (!limiter.check(clientIp(request, options.trustProxy))) {
    writeJson(response, 429, { error: "rate_limited" });
    return;
  }
  const data = await options.governance.exportPlayer(userId);
  if (!data) {
    writeJson(response, 404, { error: "player_not_found" });
    return;
  }
  await options.audit.record({
    action: "player.export",
    targetType: "player",
    targetId: userId,
    summary: `Exported full data for "${data.account.username}"`,
    ip: session.ip
  });
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Disposition", `attachment; filename="player-${userId}.json"`);
  writeJson(response, 200, data);
}

/** DELETE /admin/players/:id — hard-delete (Fāze 4B.2, D5). CSRF; serviss snapshot→anonimizē→dzēš. */
async function handlePlayerDelete(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const outcome = await options.governance.deletePlayer(userId, { ip: session.ip });
  if (outcome === "not_found") {
    writeJson(response, 404, { error: "player_not_found" });
    return;
  }
  if (outcome === "in_cup") {
    // The account plays in a Weekly Cup that is not settled yet, or a cup holds its donation: it can be deleted once its money is settled.
    writeJson(response, 409, { error: "player_in_cup" });
    return;
  }
  writeJson(response, 200, { ok: true });
}

/** POST /admin/players/:id/ban — konta bans (Fāze 3.1). Mutācija → CSRF + audit. */
async function handlePlayerBan(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  userId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = banSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const outcome = await options.bans.banUser(userId, parsed.data, { ip: session.ip });
  switch (outcome) {
    case "banned":
      writeJson(response, 200, { ok: true });
      return;
    case "not_found":
      writeJson(response, 404, { error: "player_not_found" });
      return;
    case "already_banned":
      writeJson(response, 409, { error: "already_banned" });
      return;
  }
}

/** POST /admin/bans/ip — IP bans (Fāze 3.1). */
async function handleIpBan(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) {
    writeJson(response, body.status, { error: "invalid_input" });
    return;
  }
  const parsed = ipBanSchema.safeParse(body.value);
  if (!parsed.success) {
    writeJson(response, 400, { error: "invalid_input" });
    return;
  }
  const { ip, ...input } = parsed.data;
  const outcome = await options.bans.banIp(ip, input, { ip: session.ip });
  if (outcome === "already_banned") {
    writeJson(response, 409, { error: "already_banned" });
    return;
  }
  writeJson(response, 200, { ok: true });
}

/** GET /admin/bans?limit=&offset= — banu saraksts (aktīvie + vēsture). Lasīšana, bez CSRF. */
async function handleBansList(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const limit = clampInt(url.searchParams.get("limit"), AUDIT_DEFAULT_LIMIT, 1, AUDIT_MAX_LIMIT);
  const offset = clampInt(url.searchParams.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
  const bans = await options.bans.list(limit, offset);
  writeJson(response, 200, { bans });
}

/** POST /admin/bans/:id/revoke — atsaukt banu (Fāze 3.1). */
async function handleBanRevoke(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  banId: string
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const outcome = await options.bans.revoke(banId, { ip: session.ip });
  switch (outcome) {
    case "revoked":
      writeJson(response, 200, { ok: true });
      return;
    case "not_found":
      writeJson(response, 404, { error: "ban_not_found" });
      return;
    case "not_active":
      writeJson(response, 409, { error: "not_active" });
      return;
  }
}

type UpdateAction = "force" | "cancel" | "rollback";

/** Each button: the release it is about, what the audit log says of it, and the refusal when there is no such release. */
const UPDATE_ACTIONS: Readonly<
  Record<UpdateAction, { target: (view: UpdateAdminView) => string | undefined; summary: (target: string, running: string) => string; refusal: string }>
> = {
  force: { target: (view) => view.pending?.version, summary: (target) => `Asked for ${target} to be installed now`, refusal: "nothing_waiting" },
  cancel: { target: (view) => view.pending?.version, summary: (target) => `Asked the updater to drop the waiting release ${target}`, refusal: "nothing_waiting" },
  rollback: {
    target: (view) => view.previousVersion ?? undefined,
    summary: (target, running) => `Asked the updater to go back from ${running} to ${target}`,
    refusal: "no_previous_release"
  }
};

/** GET /admin/update: the state of the update service and the releases so far. Without `UPDATE_DIR` it says that it is off. */
async function handleUpdateView(request: IncomingMessage, response: ServerResponse, options: AdminRoutesOptions): Promise<void> {
  if (await requireAdmin(request, response, options, { requireCsrf: false })) {
    await writeUpdate(response, options.updates);
  }
}

async function writeUpdate(response: ServerResponse, { service, history }: AdminUpdates): Promise<void> {
  const releases = await history();
  writeJson(response, 200, adminUpdateSchema.parse({ ...service.view(), history: releases }));
}

/** A button of the update page. The answer is the page's new state; with nothing to act on it is a conflict. */
async function handleUpdateAction(request: IncomingMessage, response: ServerResponse, options: AdminRoutesOptions, action: UpdateAction): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const { service } = options.updates;
  const { target, summary, refusal } = UPDATE_ACTIONS[action];
  // Read in the same turn as the action, so the audit log names the very release it was about.
  const before = service.view();
  const version = target(before);
  if (version === undefined || !(await service[action]())) {
    writeJson(response, 409, { error: before.enabled ? refusal : "update_off" });
    return;
  }
  await options.audit.record({
    action: `update.${action}`,
    targetType: "release",
    targetId: version,
    summary: summary(version, before.version),
    diff: { running: before.version, phase: before.phase, activeHumans: before.activeHumans },
    ip: session.ip
  });
  await writeUpdate(response, options.updates);
}

const switchChangeSchema = z.strictObject({ key: z.enum(SWITCH_KEYS), on: z.boolean(), reason: writtenByAdmin.min(3).max(300) });

/** GET /admin/switches: every switch, and how busy the server is. */
async function handleSwitchesView(request: IncomingMessage, response: ServerResponse, options: AdminRoutesOptions, switches: AdminSwitches): Promise<void> {
  if (await requireAdmin(request, response, options, { requireCsrf: false })) {
    await writeSwitches(response, options, switches);
  }
}

async function writeSwitches(response: ServerResponse, { clock }: AdminRoutesOptions, { service, busy, puzzles }: AdminSwitches): Promise<void> {
  const puzzleStock = await puzzles.lasts(utcDayKey(clock()));
  writeJson(response, 200, { switches: service.view(), ...busy(), puzzleStock });
}

/** POST /admin/switches: turns one of them, on or off, and answers with the page's new state. */
async function handleSwitchChange(request: IncomingMessage, response: ServerResponse, options: AdminRoutesOptions, switches: AdminSwitches): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  const change = body.ok ? switchChangeSchema.safeParse(body.value).data : undefined;
  if (change === undefined) {
    writeJson(response, body.ok ? 400 : body.status, { error: "invalid_input" });
    return;
  }
  // It writes the audit entry itself, in one step with the change.
  await switches.service.set(change.key, change.on, change.reason, { ip: session.ip });
  await writeSwitches(response, options, switches);
}

type CupAction = "resume" | "cancel" | "retry-settlement";

/** Why the admin cancels a cup: it goes to the audit log beside the cancellation. */
const cupCancelSchema = z.strictObject({ note: writtenByAdmin.min(1).max(500) });

/** GET /admin/cup: the latest cups as the admin page shows them. The answer is parsed before it leaves. */
async function handleCupOverview(request: IncomingMessage, response: ServerResponse, options: AdminRoutesOptions): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: false });
  if (!session) {
    return;
  }
  if (options.cup === undefined) {
    writeJson(response, 404, { error: "cup_off" });
    return;
  }
  response.setHeader("Cache-Control", "no-store");
  writeJson(response, 200, adminCupOverviewSchema.parse(await options.cup.overview()));
}

/**
 * POST /admin/cup/:id/(resume|cancel|retry-settlement). CSRF; whether the
 * action applies is the cup's rule, asked by the service with the rows as they
 * are. A refusal is 409 with its code; only an action that was done is audited.
 */
async function handleCupAction(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminRoutesOptions,
  cupId: string,
  action: CupAction
): Promise<void> {
  const session = await requireAdmin(request, response, options, { requireCsrf: true });
  if (!session) {
    return;
  }
  const admin = options.cup;
  if (admin === undefined) {
    writeJson(response, 404, { error: "cup_off" });
    return;
  }
  if (action === "cancel") {
    const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
    const parsed = body.ok ? cupCancelSchema.safeParse(body.value) : undefined;
    if (parsed === undefined || !parsed.success) {
      writeJson(response, body.ok ? 400 : body.status, { error: "invalid_input" });
      return;
    }
    const donations = await admin.donationsGoingBack(cupId, "cancel");
    const result = await admin.cancel(cupId);
    if (!result.ok) {
      writeCupRefusal(response, result.error);
      return;
    }
    await options.audit.record({
      action: "cup.cancel",
      targetType: "cup",
      targetId: cupId,
      summary: `Cancelled the cup (it was ${result.from}); ${result.fees} fees of ${result.amount}${andDonations(donations)} go back`,
      diff: { from: result.from, fees: result.fees, amount: result.amount, donations, note: parsed.data.note },
      ip: session.ip
    });
    writeJson(response, 200, { ...result, donations });
    return;
  }
  if (action === "resume") {
    const result = await admin.resume(cupId);
    if (!result.ok) {
      writeCupRefusal(response, result.error);
      return;
    }
    await options.audit.record({
      action: "cup.resume",
      targetType: "cup",
      targetId: cupId,
      summary: "Lifted the stop of the cup: its numbers are looked at again",
      diff: { problem: result.problem },
      ip: session.ip
    });
    writeJson(response, 200, result);
    return;
  }
  const donations = await admin.donationsGoingBack(cupId, "retry-settlement");
  const result = await admin.retrySettlement(cupId);
  if (!result.ok) {
    writeCupRefusal(response, result.error);
    return;
  }
  await options.audit.record({
    action: "cup.settlement.retry",
    targetType: "cup",
    targetId: cupId,
    summary: `Tried the cup's settlement again: ${result.settlement}`,
    diff: { waited: result.waited.length, donations, settlement: result.settlement, repairFailures: result.repairFailures },
    ip: session.ip
  });
  writeJson(response, 200, result);
}

function writeCupRefusal(response: ServerResponse, error: string): void {
  writeJson(response, error === "cup_not_found" ? 404 : 409, { error });
}

/** What tells who is the admin. */
export interface AdminGuard {
  readonly adminAuth: Pick<AdminAuthService, "resolveSession" | "prolongSession">;
  readonly dev: boolean;
}

/** Resolved admin sesija guard izsaukumam (raw tokens + konteksts audit ierakstiem). */
interface ResolvedAdmin {
  readonly token: string;
  readonly ip?: string | undefined;
}

/**
 * Autoritatīvais admin guard. Atrisina sesijas sīkdatni; mutējošiem pieprasījumiem arī
 * pārbauda CSRF (double-submit: `X-CSRF-Token` header == CSRF sīkdatne). Pie neveiksmes
 * raksta 401/403 un atgriež `undefined`. A request that is let in is a use of the session:
 * when that prolongs it, the answer prolongs the browser's cookies too.
 */
export async function requireAdmin(
  request: IncomingMessage,
  response: ServerResponse,
  options: AdminGuard,
  opts: { readonly requireCsrf: boolean }
): Promise<ResolvedAdmin | undefined> {
  const cookies = parseCookies(request);
  const token = cookies.get(ADMIN_SESSION_COOKIE);
  if (token === undefined) {
    writeJson(response, 401, { error: "unauthorized" });
    return undefined;
  }
  const session = await options.adminAuth.resolveSession(token);
  if (!session) {
    writeJson(response, 401, { error: "unauthorized" });
    return undefined;
  }
  const cookieToken = cookies.get(ADMIN_CSRF_COOKIE);
  if (opts.requireCsrf) {
    const headerValue = request.headers[ADMIN_CSRF_HEADER];
    const headerToken = typeof headerValue === "string" ? headerValue : undefined;
    if (
      headerToken === undefined ||
      cookieToken === undefined ||
      headerToken.length === 0 ||
      headerToken !== cookieToken
    ) {
      writeJson(response, 403, { error: "csrf_failed" });
      return undefined;
    }
  }
  const isUse = request.headers[ADMIN_UNATTENDED_HEADER] === undefined;
  if (isUse && (await options.adminAuth.prolongSession(session)) && cookieToken !== undefined) {
    response.setHeader("Set-Cookie", sessionCookies(token, cookieToken, COOKIE_MAX_AGE_MS, !options.dev));
    prolonging.set(response, token);
    response.once("close", () => prolonging.delete(response));
  }
  return { token, ip: session.ip };
}

/** CORS ar credentials admin web izcelsmei (cookies prasa konkrētu Origin, NE `*`). */
export function applyAdminCors(
  request: IncomingMessage,
  response: ServerResponse,
  origins: readonly string[],
  dev: boolean
): void {
  const origin = request.headers.origin;
  if (typeof origin === "string" && isAllowedOrigin(origin, origins, dev)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Credentials", "true");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", `content-type, ${ADMIN_CSRF_HEADER}, ${ADMIN_UNATTENDED_HEADER}`);
    response.setHeader("Access-Control-Max-Age", "86400");
  }
}

/** Parsē veselu skaitli no query ar noklusējumu + robežām. */
export function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === "") {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, parsed));
}
