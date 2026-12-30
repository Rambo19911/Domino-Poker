// @vitest-environment happy-dom
import { STORE_CATALOG, type PublicLoadout } from "@domino-poker/shared";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PlayerAvatar } from "../../components/PlayerAvatar";
import { plateOf, PlayerName } from "../../components/PlayerName";
import { htmlOf } from "../teams/drawn";

const CRYSTAL = "reward.plate.crystal";

afterEach(cleanup);

describe("the name of a nameplate", () => {
  it("is read of a reward as of the goods", () => {
    expect(plateOf({ plate: CRYSTAL })).toBe("crystal");
    const sold = STORE_CATALOG.filter(({ kind }) => kind === "nameplate").map(({ id }) => plateOf({ plate: id }));
    expect(sold).toEqual(["steel", "emerald", "amethyst", "gold", "aurora"]);
  });

  it.each([undefined, {}, { plate: "plate.of-tomorrow" }, { plate: "reward.plate.of-tomorrow" }, { plate: "reward.plate.gold" }, { plate: "crystal" }, { plate: "reward.mat.living-crystal" }, { plate: "frame.clockwork" }])(
    "is none with %o",
    (look) => {
      expect(plateOf(look)).toBeUndefined();
    }
  );
});

describe("what a player wears that nobody can buy", () => {
  /** Everything of a look that is drawn at a table and in a list. */
  const seen = (look: PublicLoadout) => ({
    name: htmlOf(<PlayerName variant="full" loadout={look}>Marta</PlayerName>),
    row: htmlOf(<PlayerName variant="compact" loadout={look}>Marta</PlayerName>),
    atTable: htmlOf(<PlayerAvatar place="table" src="/a.webp" name="Marta" title="Rookie" loadout={look} />),
    onPhone: htmlOf(<PlayerAvatar place="phoneTable" src="/a.webp" name="Marta" title="Rookie" loadout={look} />)
  });

  it("has its nameplate behind the name, and its stripe in a list", () => {
    const { name, row, atTable, onPhone } = seen({ plate: CRYSTAL });
    expect(name).toMatch(/^<span class="plateBox plate" data-plate="crystal"><span class="crystalPlate" aria-hidden="true">.*<span class="crystalPlateName">Marta<\/span><\/span>$/u);
    expect(row).toBe('<span class="plateStripe" data-plate="crystal">Marta</span>');
    for (const avatar of [atTable, onPhone]) expect(avatar).toMatch(/class="[^"]*\bplate\b[^"]*" data-plate="crystal"/u);
  });
});
