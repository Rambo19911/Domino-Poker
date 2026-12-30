// @vitest-environment happy-dom
import { CRYSTAL_BONUSES, loadoutPlace, STORE_CATALOG, type PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClassicTile } from "../../components/classic/ClassicTile";
import { DominoTileView, HiddenTile } from "../../components/DominoTileView";
import { PlayerAvatar } from "../../components/PlayerAvatar";
import { plateOf, PlayerName } from "../../components/PlayerName";
import { stillOf } from "../../lib/store/shopArt";
import { tableEmblem } from "../../lib/store/tableEmblem";

/** As when the game draws everything: no still picture stands for anything. */
const all = vi.hoisted(() => ({ drawn: false }));
vi.mock("../../lib/store/shopArt", async (original) => {
  const art = await original<typeof import("../../lib/store/shopArt")>();
  return { ...art, stillOf: (id: string) => (all.drawn ? undefined : art.stillOf(id)) };
});

const CRYSTAL = "reward.plate.crystal";

afterEach(() => {
  cleanup();
  all.drawn = false;
});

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
  const html = (view: ReactElement) => {
    const { container, unmount } = render(view);
    const drawn = container.innerHTML;
    unmount();
    return drawn;
  };
  /** Everything of a look that is drawn at a table and in a list. */
  const seen = (look: PublicLoadout) => ({
    name: html(<PlayerName variant="full" loadout={look}>Marta</PlayerName>),
    row: html(<PlayerName variant="compact" loadout={look}>Marta</PlayerName>),
    atTable: html(<PlayerAvatar place="table" src="/a.webp" name="Marta" title="Rookie" loadout={look} />),
    onPhone: html(<PlayerAvatar place="phoneTable" src="/a.webp" name="Marta" title="Rookie" loadout={look} />),
    tile: html(<DominoTileView tile={{ side1: 1, side2: 1 }} look={look} />),
    classicTile: html(<ClassicTile first={1} second={1} look={look} />),
    back: html(<HiddenTile orientation="vertical" back={look.back} />),
    emblem: tableEmblem("/mark.svg", look)
  });

  it("looks like the standard at a table and in a list as long as only a still picture stands for it", () => {
    const standard = seen({});
    for (const { id, kind } of CRYSTAL_BONUSES) {
      const place = loadoutPlace(kind);
      if (place !== undefined && stillOf(id) !== undefined) expect(seen({ [place]: id }), id).toEqual(standard);
    }
  });

  it("has its nameplate behind the name, and its stripe in a list, once the game draws it", () => {
    all.drawn = true;
    const { name, row, atTable, onPhone } = seen({ plate: CRYSTAL });
    expect(name).toBe('<span class="plateBox plate" data-plate="crystal">Marta</span>');
    expect(row).toBe('<span class="plateStripe" data-plate="crystal">Marta</span>');
    for (const avatar of [atTable, onPhone]) expect(avatar).toMatch(/class="[^"]*\bplate\b[^"]*" data-plate="crystal"/u);
  });
});
