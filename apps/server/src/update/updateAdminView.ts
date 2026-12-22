import { update } from "@domino-poker/shared";
import { z } from "zod";

/**
 * What `GET /admin/update` answers, and each button too: the state of the update
 * service and the releases players have had. Every answer is parsed with this
 * schema before it leaves the server, so the admin page never meets a shape it
 * does not know. The history holds the internal notes: it is the admin's alone.
 */

export const updateAdminViewSchema = z.strictObject({
  /** `false`: `UPDATE_DIR` is not set; nothing here will ever change. */
  enabled: z.boolean(),
  version: update.versionSchema,
  serverNow: z.number(),
  phase: update.updatePhaseSchema,
  /** When the phase began; `null` when idle. */
  since: z.number().nullable(),
  deadline: z.number().nullable(),
  forced: z.boolean(),
  /** As the queue is now; `phase` follows it with the next round, seconds later. */
  pending: update.pendingReleaseSchema.nullable(),
  activeHumans: z.number(),
  /** Where a rollback would go; `null` when nowhere. */
  previousVersion: update.versionSchema.nullable(),
  lastResult: update.updateResultSchema.nullable(),
  /** A pressed "cancel" or "rollback" the updater has not carried out yet. */
  command: update.updateCommandSchema.nullable(),
  /** When the waiting release is counted down although people still play; `null` if nothing waits. */
  nightAt: z.number().nullable(),
  /** How long players are told: at night, and after "install now" or for an emergency. */
  countdownMs: z.number(),
  forceCountdownMs: z.number(),
  /** The clock `nightAt` was reckoned by. */
  timeZone: z.string()
});
export type UpdateAdminView = z.infer<typeof updateAdminViewSchema>;

export const adminUpdateSchema = updateAdminViewSchema.extend({
  /** Every release players have had, newest first. */
  history: z.array(
    z.strictObject({
      version: update.versionSchema,
      appliedAt: z.number(),
      appliedWith: update.versionSchema.nullable(),
      players: update.releaseSectionsSchema,
      internal: update.releaseSectionsSchema
    })
  )
});
export type AdminUpdate = z.infer<typeof adminUpdateSchema>;
