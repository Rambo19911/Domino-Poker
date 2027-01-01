import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SECTION_GROUPS, sectionOf } from "../lib/sections";

const all = SECTION_GROUPS.flatMap(({ sections }) => sections);

describe("the menu's sections", () => {
  it("each have a page", () => {
    for (const { href } of all) expect(existsSync(fileURLToPath(new URL(`../app/(panel)${href}/page.tsx`, import.meta.url))), href).toBe(true);
  });

  it("are found by the page that is open, a player's page too", () => {
    for (const section of all) expect(sectionOf(section.href)).toBe(section);
    expect(sectionOf("/players/6a1c0f5e")?.label).toBe("Players");
    expect(sectionOf("/teams/owls")?.label).toBe("Teams");
    expect(sectionOf("/reports/r1")?.label).toBe("Reports");
    expect(sectionOf("/playersx")).toBeNull();
    expect(sectionOf("/")).toBeNull();
  });
});
