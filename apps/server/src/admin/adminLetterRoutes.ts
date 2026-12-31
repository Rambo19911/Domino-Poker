import { z } from "zod";

import type { Answer } from "../http/accountFrame.js";
import type { LetterStore } from "../storage/LetterStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { AdminAuditService } from "./AdminAuditService.js";
import { adminPages, orNotFound, pageOf, posted, type AdminPagesOptions, type AdminRoute, type Asked } from "./adminPages.js";
import { writtenByAdmin, type AdminHandler } from "./adminRoutes.js";

/**
 * Reports of letters for the admin's panel. Of all letters the admin sees only those that were copied for a report, one report
 * at a time, and the audit log says so each time. It has none of the players' words.
 *
 *   GET  /admin/letter-reports?state=open|closed&limit&offset   `{ reports: ReportRow[], hasMore, open }`; `open`: how many are
 *   GET  /admin/letter-reports/<id>                             `Report`, with its letters
 *   POST /admin/letter-reports/<id>/close   `{ reason }`        `{ isNew }`; false: it was closed before
 */
export interface AdminLetterRoutesOptions extends AdminPagesOptions {
  readonly letters: Pick<LetterStore, "listReports" | "openReports" | "findReport" | "closeReport">;
  readonly audit: Pick<AdminAuditService, "record">;
  readonly clock: Clock;
}

const closeSchema = z.strictObject({ reason: writtenByAdmin.min(3).max(300) });

async function list({ letters }: AdminLetterRoutesOptions, { search }: Asked): Promise<Answer> {
  const { limit, offset } = pageOf(search);
  const [rows, open] = await Promise.all([letters.listReports({ isClosed: search.get("state") === "closed", limit: limit + 1, offset }), letters.openReports()]);
  return [200, { reports: rows.slice(0, limit), hasMore: rows.length > limit, open }];
}

async function read({ letters, audit }: AdminLetterRoutesOptions, { named, ip }: Asked): Promise<Answer> {
  const report = await letters.findReport(named);
  if (report !== undefined) {
    // Before a letter leaves: what is not in the log is not read.
    await audit.record({ action: "letter_report.read", targetType: "letter_report", targetId: named, summary: `Read the letters in ${report.reporter.name}'s report of ${report.reported.name}`, ip });
  }
  return orNotFound(report);
}

const routesOf = (options: AdminLetterRoutesOptions): readonly AdminRoute[] => [
  { method: "GET", path: /^\/admin\/letter-reports$/u, answer: (asked) => list(options, asked) },
  { method: "GET", path: /^\/admin\/letter-reports\/([^/]+)$/u, answer: (asked) => read(options, asked) },
  {
    method: "POST",
    path: /^\/admin\/letter-reports\/([^/]+)\/close$/u,
    answer: ({ named, request, ip }) => posted(request, closeSchema, async ({ reason }) => orNotFound(await options.letters.closeReport({ reportId: named, reason, ip }, options.clock())))
  }
];

export const createAdminLetterHandler = (options: AdminLetterRoutesOptions): AdminHandler => adminPages("letters", options, routesOf(options));
