/**
 * The central update service's shared shapes: what a client is told about an
 * update, the release notes it can read, and the small files through which the
 * game server and the updater talk to each other on the server's disk.
 */
import { z } from "zod";

/** Game versions are `major.minor`, e.g. `8.4`. It is also a directory name on the server, so nothing else is let in. */
export const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}$/;
export const versionSchema = z.string().regex(VERSION_PATTERN);

/** Orders versions by their numbers: 8.10 is after 8.9. Negative when `a` is older. */
export function compareVersions(a: string, b: string): number {
  const [aMajor = 0, aMinor = 0] = a.split(".").map(Number);
  const [bMajor = 0, bMinor = 0] = b.split(".").map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}

/** Sockets closed because the server restarts for an update (RFC 6455 registry: "Service Restart"). */
export const SERVICE_RESTART_CLOSE_CODE = 1012;

/** How long `ready` may last with the server still running before the updater counts as dead. */
export const READY_STALL_MS = 90_000;

/**
 *   idle       nothing waits;
 *   blocked    a release waits, but a Weekly Cup is in check-in or running;
 *   quiet      a release waits for the people at the tables; nobody is told;
 *   countdown  everybody is told; no new game starts;
 *   ready      the updater may restart the server now; no new game starts;
 *   stalled    the updater did not come: games are allowed again.
 */
export const updatePhaseSchema = z.enum(["idle", "blocked", "quiet", "countdown", "ready", "stalled"]);
export type UpdatePhase = z.infer<typeof updatePhaseSchema>;

/** What players are told. `deadline` is the server's clock; compare it with `serverNow` of the same answer. */
export const updateNoticeSchema = z.object({
  phase: z.enum(["countdown", "ready"]),
  version: versionSchema,
  deadline: z.number()
});
export type UpdateNotice = z.infer<typeof updateNoticeSchema>;

/** `GET /update/status`. */
export const updateStatusSchema = z.object({
  /** The version the server runs. */
  version: versionSchema,
  serverNow: z.number(),
  notice: updateNoticeSchema.nullable()
});
export type UpdateStatus = z.infer<typeof updateStatusSchema>;

export const releaseSectionsSchema = z.object({
  new: z.array(z.string()),
  fixes: z.array(z.string()),
  changes: z.array(z.string())
});
/** Texts are plain with `**bold**` only; a client draws them as text, never as HTML. */
export type ReleaseSections = z.infer<typeof releaseSectionsSchema>;

export const releaseNoteSchema = z.object({
  version: versionSchema,
  appliedAt: z.number(),
  /** The version it came with, when it never ran by itself. */
  appliedWith: versionSchema.nullable(),
  /** All three empty: nothing a player would notice. */
  sections: releaseSectionsSchema
});
export type ReleaseNote = z.infer<typeof releaseNoteSchema>;

/** `GET /update/notes`, newest first. `lang` is the language the texts are in (`en` when not translated). */
export const releaseNotesPageSchema = z.object({
  lang: z.string(),
  notes: z.array(releaseNoteSchema),
  hasMore: z.boolean()
});
export type ReleaseNotesPage = z.infer<typeof releaseNotesPageSchema>;

/** `GET /update/releases`, newest first: the versions `GET /update/notes?version=` has the notes of, without them. */
export const releaseListPageSchema = z.object({
  releases: z.array(
    z.object({
      version: versionSchema,
      appliedAt: z.number(),
      /** Whether `appliedAt` is the instant it came; of a version from before the record only its day is known. */
      hourKnown: z.boolean()
    })
  ),
  hasMore: z.boolean()
});
export type ReleaseListPage = z.infer<typeof releaseListPageSchema>;
export type ListedRelease = ReleaseListPage["releases"][number];

/** `pending.json`: the one release that waits. A newer one takes its place and keeps `firstPendingAt` and `emergency`. */
export const pendingReleaseSchema = z.object({
  /** New for every enqueue, so the same version put in twice is told apart. */
  id: z.string().min(1),
  version: versionSchema,
  emergency: z.boolean(),
  builtAt: z.number(),
  firstPendingAt: z.number()
});
export type PendingRelease = z.infer<typeof pendingReleaseSchema>;

/** `decision.json`: what the server decided about the waiting release. */
export const updateDecisionSchema = z.object({
  pendingId: z.string().min(1),
  version: versionSchema,
  phase: updatePhaseSchema,
  /** Set in `countdown` and kept in `ready`. */
  deadline: z.number().nullable(),
  /** An admin pressed "now": it also passes a running cup. */
  forced: z.boolean(),
  /** When this phase began. */
  since: z.number()
});
export type UpdateDecision = z.infer<typeof updateDecisionSchema>;

/** `command.json`: an admin's button. The updater does each `id` once and names it in `result.json`. */
export const updateCommandSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["cancel", "rollback"]),
  at: z.number()
});
export type UpdateCommand = z.infer<typeof updateCommandSchema>;

/** `result.json`: how the updater's last work ended. */
export const updateResultSchema = z.object({
  version: versionSchema,
  outcome: z.enum(["applied", "failed", "cancelled"]),
  at: z.number(),
  /** Why it failed, for the admin; `null` otherwise. */
  reason: z.string().nullable(),
  /** The last command the updater carried out. */
  commandId: z.string().nullable(),
  /** The release a rollback would go to; `null` when there is none. */
  previousVersion: versionSchema.nullable()
});
export type UpdateResult = z.infer<typeof updateResultSchema>;

export * from "./releaseNotes.js";
