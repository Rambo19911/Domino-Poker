import { describe, expect, it } from "vitest";

import { fingerprint, owning, playClassicRoom, playCupTable, playRoom } from "./wholeGames.js";

/**
 * A game nobody owns Lightning in sends what it sent before the server knew
 * Lightning, byte for byte, so a page opened before it can still play. The
 * fingerprints were recorded from the code of that time (commit 24d67dd) and
 * are never to be updated for Lightning's sake.
 */
describe("a game without an owner of Lightning is sent as before", () => {
  it.each([
    ["on a server that never asks", {}],
    ["when nobody at the table owns it", { owners: owning() }]
  ])("Domino Poker in a room, %s", async (_when, options) => {
    expect(fingerprint(await playRoom(options))).toBe("1950 431f15d12b2ffba2");
  });

  it.each([
    ["on a server that never asks", {}],
    ["when nobody at the table owns it", { owners: owning() }]
  ])("Classic in a room, %s", async (_when, options) => {
    expect(fingerprint(await playClassicRoom(options))).toBe("346 e72d4896942fdc09");
  });

  it.each([
    ["on a server that never asks", {}],
    ["when nobody at the table owns it", { lightningSeats: [] }]
  ])("a table of the cup, %s", async (_when, options) => {
    expect(fingerprint(await playCupTable(options))).toBe("1044 8a9ee368442ca037");
  });
});
