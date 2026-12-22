import type { AdminUpdates } from "../../src/admin/adminRoutes.js";
import { UpdateService } from "../../src/update/UpdateService.js";

const service = new UpdateService({
  files: undefined,
  version: "8.3",
  times: { countdownMs: 600_000, emergencyMs: 120_000, nightHour: 4, timeZone: "Europe/Riga" },
  clock: () => 1_000_000,
  activeHumans: () => 0,
  blackout: async () => false,
  mailAdmin: undefined,
  log: () => undefined
});

/** A server without `UPDATE_DIR`, for tests of the admin routes that are not about updates. */
export const sleepingUpdates: AdminUpdates = { service, history: async () => [] };
