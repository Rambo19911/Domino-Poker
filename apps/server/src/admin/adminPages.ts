import type { IncomingMessage, ServerResponse } from "node:http";

import type { z } from "zod";

import { failureKind } from "../cup/failureKind.js";
import { writeJson } from "../http/httpUtils.js";
import { readJsonBody } from "../http/readJsonBody.js";
import { applyAdminCors, clampInt, MAX_ADMIN_BODY_BYTES, requireAdmin, type AdminGuard, type AdminHandler } from "./adminRoutes.js";

export interface AdminPagesOptions extends AdminGuard {
  readonly webOrigins: readonly string[];
}

export interface Asked {
  /** What the path names. */
  readonly named: string;
  readonly search: URLSearchParams;
  readonly request: IncomingMessage;
  /** Where the admin sits. */
  readonly ip: string | undefined;
}
export type Answer = readonly [status: number, body: object];

export interface AdminRoute {
  readonly method: "GET" | "PATCH" | "POST";
  readonly path: RegExp;
  readonly answer: (asked: Asked) => Promise<Answer>;
}

export const refused = (status: number, error: string): Answer => [status, { error }];
export const orNotFound = (body: object | undefined): Answer => (body === undefined ? refused(404, "not_found") : [200, body]);

export const pageOf = (search: URLSearchParams) => ({ limit: clampInt(search.get("limit"), 25, 1, 100), offset: clampInt(search.get("offset"), 0, 0, Number.MAX_SAFE_INTEGER) });

/** `answer` to a body that `schema` accepts. */
export async function posted<Body>(request: IncomingMessage, schema: z.ZodType<Body>, answer: (body: Body) => Promise<Answer>): Promise<Answer> {
  const read = await readJsonBody(request, MAX_ADMIN_BODY_BYTES);
  if (!read.ok) return refused(read.status, "invalid_input");
  const body = schema.safeParse(read.value);
  return body.success ? answer(body.data) : refused(400, "invalid_input");
}

/**
 * One part of the admin's panel: the first of `routes` that fits answers, to the admin alone. `whose` is how the log names it.
 * To stand before `createAdminHandler`: that one answers 404 to every path under /admin/ it does not know, and to every preflight.
 */
export function adminPages(whose: string, options: AdminPagesOptions, routes: readonly AdminRoute[]): AdminHandler {
  return async (request, response) => {
    const { pathname, searchParams: search } = new URL(request.url ?? "/", "http://localhost");
    const route = routes.find(({ method, path }) => method === request.method && path.test(pathname));
    if (route === undefined) return false;
    applyAdminCors(request, response, options.webOrigins, options.dev);
    try {
      const admin = await requireAdmin(request, response, options, { requireCsrf: route.method !== "GET" });
      if (admin === undefined) return true;
      const named = decodeURIComponent(route.path.exec(pathname)![1] ?? "");
      write(response, await route.answer({ named, search, request, ip: admin.ip }));
    } catch (error) {
      console.error(`[admin] ${whose}: ${failureKind(error)}`);
      if (!response.headersSent) writeJson(response, 500, { error: "internal_error" });
    }
    return true;
  };
}

function write(response: ServerResponse, [status, body]: Answer): void {
  if (!(body instanceof Uint8Array)) return writeJson(response, status, body);
  // The one picture there is, a crest: its code is the design, so it is never another one.
  response.writeHead(status, { "content-type": "image/webp", "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable", "content-length": String(body.length) });
  response.end(body);
}
