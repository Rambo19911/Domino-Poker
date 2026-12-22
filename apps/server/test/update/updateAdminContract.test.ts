import { describe, expect, it } from "vitest";

import { ALL_UPDATES, IDLE } from "../../../admin/test/updateFixtures";
import { adminUpdateSchema } from "../../src/update/updateAdminView.js";

/**
 * The admin page is tested with fixtures of what `GET /admin/update` answers.
 * The admin app cannot import the server's schema, so here the server parses
 * each of them with the schema its route parses its answer with.
 */
describe("the admin page's update fixtures, as the server's schema reads them", () => {
  it.each(ALL_UPDATES.map((view, index) => [index, view] as const))("fixture %i is an answer the server can send", (_index, view) => {
    expect(adminUpdateSchema.parse(view)).toEqual(view);
  });

  it("the schema refuses a shape the server never sends, so the check above bites", () => {
    expect(adminUpdateSchema.safeParse({ ...IDLE, phase: "waiting" }).success).toBe(false);
    expect(adminUpdateSchema.safeParse({ ...IDLE, seed: 1 }).success).toBe(false);
  });
});
