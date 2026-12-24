import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { SEATS, classicPlayerSnapshot, replayClassic } from "../../src/classic";
import { createPlayerSnapshot, createPublicSnapshot, replayEvents } from "../../src/multiplayer";
import { playClassic, playDominoPoker } from "./games";

/**
 * A game nobody owns Lightning in is the game it was before Lightning existed,
 * byte for byte. The fingerprints were recorded from the code of that time
 * (commit bc90a71) and are never to be updated for Lightning's sake.
 * Since All Fives a Classic match says which game it is. That name is left out of
 * the fingerprint, so everything else is still held to the code of that time.
 */

/** A key holding `undefined` counts too: it would not show in plain JSON. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value, (key, held: unknown) => {
    if (key === "rules") return undefined;
    return held === undefined ? "<undefined>" : held;
  });
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

const OWNERLESS = [
  { name: "no word of Lightning", extra: {} },
  { name: "an empty list of owners", extra: { lightning: { seed: "lightning-seed", seats: [] } } }
];

describe.each(OWNERLESS)("without owners ($name)", ({ extra }) => {
  it("Domino Poker keeps its states, events, views and replay", () => {
    const { states, events } = playDominoPoker({ seed: "recorded", humanSeatIndices: [0, 1, 2, 3], ...extra });
    const views = states.map((state) => [
      createPublicSnapshot(state),
      ...state.players.map((player) => createPlayerSnapshot(state, player.playerId))
    ]);
    expect({
      events: events.length,
      state: fingerprint(states),
      told: fingerprint(events),
      seen: fingerprint(views),
      replayed: fingerprint(replayEvents(playDominoPoker({ seed: "recorded", ...extra }).events, "recorded", 2))
    }).toEqual({
      events: 154,
      state: "975f1a62ba4c71bb",
      told: "4e6bc7931649563b",
      seen: "23af7ea36fab1a0d",
      replayed: "9e826febca50c50e"
    });
  });

  it("Classic keeps its states, events, views and replay", () => {
    const { states, events, commands } = playClassic({ seed: "recorded", target: 100, ...extra });
    expect({
      events: events.length,
      state: fingerprint(states),
      told: fingerprint(events),
      seen: fingerprint(states.map((state) => SEATS.map((seat) => classicPlayerSnapshot(state, seat)))),
      replayed: fingerprint(replayClassic({ seed: "recorded", target: 100, ...extra }, commands))
    }).toEqual({
      events: 123,
      state: "ae7509c6aa9a856d",
      told: "17b2bddd83aec5e5",
      seen: "4acf5c2f33d473ac",
      replayed: "51b604409769779f"
    });
  });
});
