import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import { failureKind } from "../cup/failureKind.js";
import { writeJson } from "../http/httpUtils.js";
import { readJsonBody } from "../http/readJsonBody.js";
import type { TeamHouse } from "../teams/TeamHouse.js";
import { applyAdminCors, clampInt, MAX_ADMIN_BODY_BYTES, requireAdmin, writtenByAdmin, type AdminGuard, type AdminHandler } from "./adminRoutes.js";

/** Teams for the admin's panel. All of a team can be looked at but its members' words; only its name, tag and crest can be changed. */
export interface AdminTeamRoutesOptions extends AdminGuard {
  readonly house: TeamHouse;
  readonly webOrigins: readonly string[];
  readonly dev: boolean;
}

const mendSchema = z
  .strictObject({ name: z.string().max(200).optional(), tag: z.string().max(200).optional(), resetCrest: z.literal(true).optional(), reason: writtenByAdmin.min(3).max(300) })
  .refine(({ name, tag, resetCrest }) => (name ?? tag ?? resetCrest) !== undefined);

interface Asked {
  readonly house: TeamHouse;
  /** What the path names. */
  readonly named: string;
  readonly search: URLSearchParams;
  readonly request: IncomingMessage;
  /** Where the admin sits. */
  readonly ip: string | undefined;
}
type Answer = readonly [status: number, body: object];
const refused = (status: number, error: string): Answer => [status, { error }];
const orNotFound = (body: object | undefined): Answer => (body === undefined ? refused(404, "not_found") : [200, body]);

interface Route {
  readonly method: "GET" | "PATCH";
  readonly path: RegExp;
  readonly answer: (asked: Asked) => Promise<Answer>;
}

/** The first that fits. */
const ROUTES: readonly Route[] = [
  { method: "GET", path: /^\/admin\/teams$/u, answer: async ({ house, search }) => [200, await house.list((search.get("q") ?? "").slice(0, 200), pageOf(search))] },
  { method: "GET", path: /^\/admin\/teams\/to-mend$/u, answer: async ({ house }) => [200, { teams: await house.toMend() }] },
  { method: "GET", path: /^\/admin\/teams\/crest\/([^/]+)$/u, answer: async ({ house, named }) => orNotFound(await house.crest(named)) },
  { method: "GET", path: /^\/admin\/teams\/([^/]+)$/u, answer: async ({ house, named }) => orNotFound(await house.find(named)) },
  { method: "GET", path: /^\/admin\/teams\/([^/]+)\/history$/u, answer: async ({ house, named, search }) => orNotFound(await house.history(named, pageOf(search))) },
  { method: "GET", path: /^\/admin\/players\/([^/]+)\/team$/u, answer: async ({ house, named }) => [200, { team: await house.teamOf(named) }] },
  { method: "PATCH", path: /^\/admin\/teams\/([^/]+)$/u, answer: mend }
];

const pageOf = (search: URLSearchParams) => ({ limit: clampInt(search.get("limit"), 25, 1, 100), offset: clampInt(search.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER) });

async function mend({ house, named, request, ip }: Asked): Promise<Answer> {
  const body = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!body.ok) return refused(body.status, "invalid_input");
  const repair = mendSchema.safeParse(body.value);
  if (!repair.success) return refused(400, "invalid_input");
  const answer = await house.mend({ teamId: named, ...repair.data, ip });
  if (answer === "gone") return refused(404, "not_found");
  return typeof answer === "string" ? refused(409, answer) : [200, answer];
}

/** To stand before `createAdminHandler`: that one answers 404 to every path under /admin/ it does not know, and to every preflight. */
export function createAdminTeamHandler(options: AdminTeamRoutesOptions): AdminHandler {
  return async (request, response) => {
    const { pathname, searchParams: search } = new URL(request.url ?? "/", "http://localhost");
    const route = ROUTES.find(({ method, path }) => method === request.method && path.test(pathname));
    if (route === undefined) return false;
    applyAdminCors(request, response, options.webOrigins, options.dev);
    try {
      const admin = await requireAdmin(request, response, options, { requireCsrf: route.method !== "GET" });
      if (admin === undefined) return true;
      const named = decodeURIComponent(route.path.exec(pathname)![1] ?? "");
      write(response, await route.answer({ house: options.house, named, search, request, ip: admin.ip }));
    } catch (error) {
      console.error(`[admin] teams: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}

function write(response: ServerResponse, [status, body]: Answer): void {
  if (!(body instanceof Uint8Array)) return writeJson(response, status, body);
  // The code is the design, so its picture is never another one.
  response.writeHead(status, { "content-type": "image/webp", "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable", "content-length": String(body.length) });
  response.end(body);
}
