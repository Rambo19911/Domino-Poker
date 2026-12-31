import type { IncomingMessage } from "node:http";

import { z } from "zod";

import { refused, type Answer } from "../http/accountFrame.js";
import type { TeamHouse } from "../teams/TeamHouse.js";
import { adminPages, orNotFound, pageOf, posted, type AdminPagesOptions, type AdminRoute } from "./adminPages.js";
import { writtenByAdmin, type AdminHandler } from "./adminRoutes.js";

/** Teams for the admin's panel. All of a team can be looked at but its members' words; only its name, tag and crest can be changed. */
export interface AdminTeamRoutesOptions extends AdminPagesOptions {
  readonly house: TeamHouse;
}

const mendSchema = z
  .strictObject({ name: z.string().max(200).optional(), tag: z.string().max(200).optional(), resetCrest: z.literal(true).optional(), reason: writtenByAdmin.min(3).max(300) })
  .refine(({ name, tag, resetCrest }) => (name ?? tag ?? resetCrest) !== undefined);

const mend = (house: TeamHouse, teamId: string, request: IncomingMessage, ip: string | undefined): Promise<Answer> =>
  posted(request, mendSchema, async (repair) => {
    const answer = await house.mend({ teamId, ...repair, ip });
    if (answer === "gone") return refused(404, "not_found");
    return typeof answer === "string" ? refused(409, answer) : [200, answer];
  });

const routesOf = (house: TeamHouse): readonly AdminRoute[] => [
  { method: "GET", path: /^\/admin\/teams$/u, answer: async ({ search }) => [200, await house.list((search.get("q") ?? "").slice(0, 200), pageOf(search))] },
  { method: "GET", path: /^\/admin\/teams\/to-mend$/u, answer: async () => [200, { teams: await house.toMend() }] },
  { method: "GET", path: /^\/admin\/teams\/crest\/([^/]+)$/u, answer: async ({ named }) => orNotFound(await house.crest(named)) },
  { method: "GET", path: /^\/admin\/teams\/([^/]+)$/u, answer: async ({ named }) => orNotFound(await house.find(named)) },
  { method: "GET", path: /^\/admin\/teams\/([^/]+)\/history$/u, answer: async ({ named, search }) => orNotFound(await house.history(named, pageOf(search))) },
  { method: "GET", path: /^\/admin\/players\/([^/]+)\/team$/u, answer: async ({ named }) => [200, { team: await house.teamOf(named) }] },
  { method: "PATCH", path: /^\/admin\/teams\/([^/]+)$/u, answer: ({ named, request, ip }) => mend(house, named, request, ip) }
];

export const createAdminTeamHandler = (options: AdminTeamRoutesOptions): AdminHandler => adminPages("teams", options, routesOf(options.house));
