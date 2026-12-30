import { createHash } from "node:crypto";

import { lookAtBids, type LookOptions, type Outlook } from "@domino-poker/ai";
import { createGameState, createPlayerView, maskToTiles, mulberry32, tileIndex, tileMask, type PlayerView, type Seat, type SeatTuple } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

/** A hand of its own for every seed, with none to three bids made before the player's. */
function viewOf(seed: number): PlayerView {
  const rng = mulberry32(seed);
  const tiles = Array.from({ length: 28 }, (_none, tile) => tile);
  for (let index = 27; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    [tiles[index], tiles[other]] = [tiles[other]!, tiles[index]!];
  }
  const hands = [0, 1, 2, 3].map((seat) => tileMask(tiles.slice(7 * seat, 7 * seat + 7))) as SeatTuple<number>;
  const before = seed % 4;
  const lead = (3 - before) as Seat;
  const bids: SeatTuple<number> = [-1, -1, -1, -1];
  for (let nth = 0; nth < before; nth += 1) bids[((lead + 1 + nth) % 4) as Seat] = (seed + nth) % 4;
  return { ...createPlayerView(createGameState(hands, lead), 0), bids };
}

/** What the search tells, and how many random numbers it drew: the same number for the same answer is the same work. */
function look(view: PlayerView, seed: number, options: LookOptions): { readonly told: Outlook[]; readonly draws: number } {
  let draws = 0;
  const rng = mulberry32(seed);
  const told = lookAtBids(view, () => ((draws += 1), rng()), options);
  return { told, draws };
}

describe("the bids of a hand", () => {
  it.each([
    ["nobody says anything of a known tile", {}],
    ["no tile is known", { revealed: [] }]
  ])("are what they were before a tile could be known, for no more work, where %s", (_what, known) => {
    const hash = createHash("sha256");
    let draws = 0;
    for (let seed = 0; seed < 24; seed += 1) {
      const found = look(viewOf(seed), 100 + seed, { playouts: 60, ...known });
      hash.update(JSON.stringify(found.told, (_key, value: unknown) => (typeof value === "number" ? Number(value.toFixed(6)) : value)));
      draws += found.draws;
    }
    expect(hash.digest("hex").slice(0, 16)).toBe("610f8cf412ebf5c8");
    expect(draws).toBe(2_892_624);
  }, 20_000);

  it("go by a tile that is known, whether others have bid or not", () => {
    // The player bids first of all and does not lead. Who leads has 0-0 or has not: with 1-1 in the hand that is half a trick.
    const hand = tileMask([[1, 1], [2, 3], [2, 4], [2, 5], [3, 4], [3, 5], [0, 2]].map(([a, b]) => tileIndex(a!, b!)));
    const place = maskToTiles(hand).indexOf(tileIndex(1, 1));
    const rest = Array.from({ length: 28 }, (_none, tile) => tile).filter((tile) => ((hand >> tile) & 1) === 0);
    const hands = [hand, ...[0, 1, 2].map((nth) => tileMask(rest.slice(7 * nth, 7 * nth + 7)))] as SeatTuple<number>;
    for (const [lead, bids] of [[3, [-1, -1, -1, -1]], [2, [-1, -1, -1, 1]]] as const) {
      const view = { ...createPlayerView(createGameState(hands, lead), 0), bids: [...bids] as SeatTuple<number> };
      const holds = (seat: Seat) => look(view, 1, { playouts: 1_500, revealed: [{ seat, tile: tileIndex(0, 0) }] }).told[1]!.holds[place]!;
      const unknown = look(view, 1, { playouts: 1_500 }).told[1]!.holds[place]!;
      const byHolder = ([1, 2, 3] as const).map(holds);
      const [least, most] = [Math.min(...byHolder), Math.max(...byHolder)];
      expect(most - least).toBeGreaterThan(0.1);
      // Who does not know who holds it goes by something between the two.
      expect(unknown).toBeGreaterThan(least);
      expect(unknown).toBeLessThan(most);
    }
  }, 20_000);
});
