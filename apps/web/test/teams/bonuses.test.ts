import { CRYSTAL_BONUSES } from "@domino-poker/shared";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { bonusAt, RING, ringAhead } from "../../lib/teams/bonuses";
import { teamMessagesOf } from "../../lib/teams/texts";

const PUBLIC = join(import.meta.dirname, "../../public");
const levels = (ring: typeof RING): readonly number[] => ring.map(({ bonus }) => bonus.level);

describe("what stands round the crystal", () => {
  it("is all it opens, each with files and words of its own that are called as it is", () => {
    expect(RING.map(({ bonus }) => bonus)).toEqual(CRYSTAL_BONUSES);
    for (const { bonus, icon, film, about } of RING) {
      const slug = bonus.name.toLowerCase().replace(" ", "-");
      const files = [icon.still, icon.loop, film.film, film.poster];
      for (const file of files) {
        expect(file, bonus.name).toContain(slug);
        expect(existsSync(join(PUBLIC, file)), file).toBe(true);
      }
      expect(about).toBe(`about${bonus.name.replace(" ", "")}`);
      expect(teamMessagesOf("en")[about]).not.toBe("");
    }
  });

  it("uses every file that lies there", () => {
    const used = RING.flatMap(({ icon, film }) => [icon.still, icon.loop, film.film, film.poster]);
    const there = ["bonus", "films"].flatMap((folder) => readdirSync(join(PUBLIC, "assets/teams", folder)).map((file) => `/assets/teams/${folder}/${file}`));
    expect([...used].sort()).toEqual(there.sort());
  });

  it("is found by its level, and nothing at a level that opens nothing", () => {
    expect([20, 21, 30, 31].map((level) => bonusAt(level)?.bonus.name)).toEqual([undefined, "Frozen Crest", "Crystal Eye", undefined]);
  });

  it("is looked at from the next one on, and then those the team has", () => {
    expect(levels(ringAhead(24))).toEqual([25, 26, 27, 28, 29, 30, 21, 22, 23, 24]);
    for (const level of [0, 20, 30]) expect(levels(ringAhead(level))).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
  });
});
