import { describe, expect, it } from "vitest";

import { ALL_OVERVIEWS, cupOf } from "../../../admin/test/cupFixtures";
import { adminCupOverviewSchema } from "../../src/cup/cupAdminView.js";

/**
 * The admin page is tested with fixtures of what `GET /admin/cup` answers. The
 * admin app cannot import the server's schema, so here the server parses each
 * of them with the very schema its route parses its answer with: a fixture the
 * server could never send fails here, not on a cup night.
 */
describe("the admin page's cup fixtures, as the server's schema reads them", () => {
  it.each(ALL_OVERVIEWS.map((overview, index) => [index, overview] as const))("fixture %i is an answer the server can send", (_index, overview) => {
    expect(adminCupOverviewSchema.parse(overview)).toEqual(overview);
  });

  it("the schema refuses a shape the server never sends, so the check above bites", () => {
    const wrong = { ...ALL_OVERVIEWS[0]!, cups: [{ ...cupOf(), actions: { resume: { allowed: false, reason: "nope" } } }] };
    expect(adminCupOverviewSchema.safeParse(wrong).success).toBe(false);
  });
});
