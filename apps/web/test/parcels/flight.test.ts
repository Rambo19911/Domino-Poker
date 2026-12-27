import { describe, expect, it } from "vitest";

import { coinAt, coinHome, coinsHome, speckAt, throwCoins, throwSpecks } from "../../lib/parcels/flight";
import { PARCEL_KINDS } from "../../lib/parcels/parcelKind";
import { mouthOf, stageOf, type Stage } from "../../lib/parcels/stage";
import { WRAPPINGS } from "../../lib/parcels/wrappings";

const stage = (kind: "small" | "club" | "casket" | "egg"): Stage => stageOf(kind, { width: 1366, height: 768, phone: false, home: { x: 675, y: 67 }, tall: 52, purse: { x: 1156, y: 603 } });
const MOMENTS = Array.from({ length: 400 }, (_, nth) => nth * 5);

describe("the coins", () => {
  it.each(PARCEL_KINDS)("of the %s come out of its mouth, and are the same each time they are worked out", (kind) => {
    const coins = throwCoins(kind, stage(kind));
    expect(coins).toHaveLength(WRAPPINGS[kind].coins);
    expect(throwCoins(kind, stage(kind))).toEqual(coins);
    for (const coin of coins) {
      expect(coin.from).toEqual(mouthOf(kind, stage(kind)));
      expect(coin.vy).toBeLessThan(0);
    }
  });

  it.each(["small", "club", "casket"] as const)("of the %s fly up, fall, bounce once and lie, and none of them jumps", (kind) => {
    for (const coin of throwCoins(kind, stage(kind))) {
      expect(coinAt(coin, coin.late)).toBeNull();
      const way = MOMENTS.map((ms) => coinAt(coin, coin.late + 0.001 + ms)!);
      expect(way[0]!.y).toBeCloseTo(coin.from.y, 0);
      expect(Math.min(...way.map(({ y }) => y))).toBeLessThan(coin.from.y - 20);
      expect(Math.max(...way.map(({ y }) => y))).toBeLessThanOrEqual(Math.max(coin.from.y, coin.ground) + 0.001);
      expect(way.at(-1)).toEqual(coinAt(coin, 60_000));
      expect(way.at(-1)!.y).toBe(coin.ground);
      // But one that comes to lie higher than it came out is up there as it lands.
      const upThere = Math.max(0, coin.from.y - coin.ground);
      for (const [nth, at] of way.entries()) if (nth > 0) expect(Math.hypot(at.x - way[nth - 1]!.x, at.y - way[nth - 1]!.y)).toBeLessThan(7 + upThere);
    }
  });

  it("then fly one after another into the purse, and get smaller on the way", () => {
    const club = stage("club");
    const coins = throwCoins("club", club);
    for (const coin of coins) {
      const lies = coinAt(coin, 3_000)!;
      expect(coinHome(coin, lies, 0, "club", club)).toEqual({ ...lies, radius: coin.radius });
      const starts = coin.nth * 14;
      expect(coinHome(coin, lies, starts, "club", club)).toMatchObject({ x: lies.x, y: lies.y });
      const last = coinHome(coin, lies, starts + 619.99, "club", club)!;
      expect([Math.round(last.x), Math.round(last.y), Math.round(last.radius)]).toEqual([1156, 603, 10]);
      expect(coinHome(coin, lies, starts + 620, "club", club)).toBeNull();
      // Over the top, and not straight there.
      const highest = Math.min(...MOMENTS.map((ms) => coinHome(coin, lies, starts + ms * 0.3, "club", club)?.y ?? Infinity));
      expect(highest).toBeLessThan(Math.min(lies.y, 603) - 40);
    }
  });

  it("are counted as they come in", () => {
    expect([0, 619, 620, 633, 634, 620 + 25 * 14, 9_999].map((ms) => coinsHome(26, ms))).toEqual([0, 0, 1, 1, 2, 26, 26]);
    const club = stage("club");
    const coins = throwCoins("club", club);
    for (const ms of [500, 700, 850, 1_000]) {
      const flying = coins.filter((coin) => coinHome(coin, coinAt(coin, 3_000)!, ms, "club", club) !== null).length;
      expect(coinsHome(26, ms)).toBe(26 - flying);
    }
  });
});

describe("the specks", () => {
  it("fly out of the mouth, slow down and burn out", () => {
    for (const kind of PARCEL_KINDS) {
      const specks = throwSpecks(kind, stage(kind));
      expect(specks).toHaveLength(WRAPPINGS[kind].specks);
      for (const speck of specks) {
        expect(speckAt(speck, 0)).toEqual({ ...speck.from, seen: 1 });
        expect(speckAt(speck, speck.life - 1)!.seen).toBeLessThan(0.01);
        expect(speckAt(speck, speck.life)).toBeNull();
        const far = (ms: number): number => Math.hypot(speckAt(speck, ms)!.x - speck.from.x, speckAt(speck, ms)!.y - speck.from.y);
        expect(far(100)).toBeGreaterThan(5);
        expect(far(100)).toBeGreaterThan((far(500) - far(400)) * 0.99);
      }
    }
  });
});
