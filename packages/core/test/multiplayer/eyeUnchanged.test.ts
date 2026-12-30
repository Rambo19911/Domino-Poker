import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { SEATS } from "../../src/classic";
import { createPlayerSnapshot, createPublicSnapshot, replaySteps } from "../../src/multiplayer";
import { playDominoPoker } from "../lightning/games";

/**
 * A game nobody has Crystal Eye in is the game it was before the engine knew
 * the Eye, byte for byte. The fingerprints were recorded from the code of that
 * time (commit fcd76d1d) and are never to be updated for the Eye's sake.
 */

/** A key holding `undefined` counts too: it would not show in plain JSON. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value, (_key, held: unknown) => (held === undefined ? "<undefined>" : held));
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

const EYELESS = [
  { name: "no word of the Eye", extra: {} },
  { name: "an undefined Eye", extra: { eye: undefined } },
  { name: "a table without a team", extra: { eye: { seed: "eye-seed", teams: [null, null, null, null] as const } } }
];

describe.each(EYELESS)("without the Eye ($name)", ({ extra }) => {
  it.each([
    { seats: [], recorded: { events: 2362, states: "d030f4478c613962", told: "4706d2ff0bc1f5dd", seen: "bc96d8d9e549a99c", replayed: "1e63f60e7367a5f4" } },
    { seats: SEATS, recorded: { events: 2399, states: "77a176c3ce0b0709", told: "269516def3c5a36a", seen: "c283b3232e6ed58f", replayed: "87d92e1fe64d8b12" } }
  ])("ten games with Lightning at $seats keep their states, events, views and replays", ({ seats, recorded }) => {
    const lightning = { seed: "lightning-seed", seats };
    const games = Array.from({ length: 10 }, (_unused, index) => {
      const seed = `before-the-eye-${index}`;
      const { states, events } = playDominoPoker({ seed, numberOfRounds: 3, humanSeatIndices: [0, 1, 2, 3], lightning, ...extra });
      const views = states.map((state) => [
        createPublicSnapshot(state),
        ...state.players.map((player) => createPlayerSnapshot(state, player.playerId))
      ]);
      return { states, events, views, replay: replaySteps(events, seed, 3, lightning) };
    });
    expect({
      events: games.flatMap(({ events }) => events).length,
      states: fingerprint(games.map(({ states }) => states)),
      told: fingerprint(games.map(({ events }) => events)),
      seen: fingerprint(games.map(({ views }) => views)),
      replayed: fingerprint(games.map(({ replay }) => replay))
    }).toEqual(recorded);
  });
});
