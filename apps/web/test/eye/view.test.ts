import { describe, expect, it } from "vitest";

import { eyedTiles, eyeNews, goneBack, untilStruck, type Eyed, type EyeView } from "../../lib/eye/view";

/** What a page tells of Crystal Eye out of what it is sent. */

const SIX_FIVE = { side1: 6, side2: 5 } as const;
const THREE_TWO = { side1: 3, side2: 2 } as const;
const OWNER = 2;
const seen = (view: EyeView, me: number | undefined) => eyedTiles(view, me).map(({ name, tile }) => [name, tile === null ? null : `${tile.side1}-${tile.side2}`]);

/** Two tiles of the player at seat 2 are open: one to this page's team. */
const TEAM: EyeView = { eyed: [0, 0, 2, 0], eyeTiles: [{ seat: OWNER, tile: SIX_FIVE }] };
const OTHERS: EyeView = { eyed: [0, 0, 2, 0] };

describe("the opened tiles of a table", () => {
  it("are known to the team, but not those another team has open", () => {
    expect(seen(TEAM, 0)).toEqual([["2:5-6", "6-5"], ["2:0", null]]);
  });

  it("are all known to their owner", () => {
    expect(seen({ eyed: [0, 0, 2, 0], ownEyed: [SIX_FIVE, THREE_TWO] }, OWNER).map(([, tile]) => tile)).toEqual(["6-5", "3-2"]);
  });

  it("are a number to everybody else, also to who only watches", () => {
    for (const me of [1, 3, undefined]) expect(seen(OTHERS, me)).toEqual([["2:0", null], ["2:1", null]]);
  });

  it("are none where nobody has opened any", () => {
    for (const view of [{}, { eyed: [0, 0, 0, 0] } as const]) expect(seen(view, 0)).toEqual([]);
  });
});

describe("what is new between two views", () => {
  const tellsOf = (before: EyeView, now: EyeView, me: number) => {
    const { opened, closed } = eyeNews(eyedTiles(before, me), eyedTiles(now, me));
    return [opened.map(({ name }) => name), closed.map(({ name }) => name)];
  };

  it("is the tile that was opened, and the one that was played", () => {
    expect(tellsOf({}, TEAM, 0)).toEqual([["2:5-6", "2:0"], []]);
    expect(tellsOf(TEAM, { eyed: [0, 0, 1, 0] }, 0)).toEqual([[], ["2:5-6"]]);
  });

  it("is nothing for the same view told again", () => {
    expect(tellsOf(TEAM, TEAM, 0)).toEqual([[], []]);
  });

  it("is told to the others by the number alone", () => {
    expect(tellsOf({ eyed: [0, 0, 1, 0] }, OTHERS, 1)).toEqual([["2:1"], []]);
  });
});

describe("a tile that Lightning is about to turn up", () => {
  const struck = [{ seat: OWNER, tile: SIX_FIVE }] as const;

  it("stays open as it was until the strike lands", () => {
    expect(seen(untilStruck(TEAM, { eyed: [0, 0, 1, 0] }, struck), 0)).toEqual(seen(TEAM, 0));
    expect(seen(untilStruck(OTHERS, { eyed: [0, 0, 1, 0] }, struck), 1)).toEqual(seen(OTHERS, 1));
    const own: EyeView = { eyed: [0, 0, 1, 0], ownEyed: [SIX_FIVE] };
    expect(seen(untilStruck(own, { eyed: [0, 0, 0, 0], ownEyed: [] }, struck), OWNER)).toEqual(seen(own, OWNER));
  });

  it("is let go once it has, and one that no eye was on changes nothing", () => {
    const now: EyeView = { eyed: [0, 0, 1, 0] };
    expect(untilStruck(TEAM, now, [])).toBe(now);
    expect(untilStruck(TEAM, TEAM, struck)).toBe(TEAM);
  });

  it("holds only its own hand", () => {
    const before: EyeView = { eyed: [1, 0, 1, 0] };
    expect(untilStruck(before, { eyed: [0, 0, 0, 0] }, struck).eyed).toEqual([0, 0, 1, 0]);
  });

  it("holds none of the others the team had open", () => {
    const both: EyeView = { eyed: [0, 0, 2, 0], eyeTiles: [{ seat: OWNER, tile: SIX_FIVE }, { seat: OWNER, tile: THREE_TWO }] };
    expect(untilStruck(both, { eyed: [0, 0, 0, 0] }, struck).eyeTiles).toEqual([{ seat: OWNER, tile: SIX_FIVE }]);
  });
});

describe("which back has left a hand", () => {
  const hand = (known: number, backs: number, eyedBacks = 0) => ({ seen: known, backs, eyedBacks });

  it("is the one that was pressed, and the first for a mate's", () => {
    expect(goneBack(hand(0, 7), hand(1, 6), 4)).toBe(4);
    expect(goneBack(hand(0, 7), hand(1, 6))).toBe(0);
  });

  it("is the last with an eye once that is played, and nobody's to tell for any other", () => {
    expect(goneBack(hand(0, 7, 2), hand(0, 6, 1))).toBe(1);
    expect(goneBack(hand(0, 7, 1), hand(0, 6, 1))).toBeUndefined();
    expect(goneBack(hand(0, 7, 1), hand(0, 7, 0))).toBeUndefined();
  });
});

it("names a tile alike whichever way it is told", () => {
  const nameOf = (tile: Eyed["tile"] & object) => eyedTiles({ eyed: [1, 0, 0, 0], eyeTiles: [{ seat: 0, tile }] }, 1)[0]!.name;
  expect(nameOf(SIX_FIVE)).toBe(nameOf({ side1: 5, side2: 6 }));
});
