import { describe, expect, it } from "vitest";

import { lightningViolations, tileKey, type LightningSetup } from "../../src";
import {
  SEATS,
  applyClassicCommand,
  classicBotView,
  classicPlayerSnapshot,
  replayClassic,
  startClassicMatch,
  type ClassicState,
  type Seat,
  type Tile
} from "../../src/classic";
import { playing, tile, tiles } from "../classic/fixtures";
import { playClassic } from "./games";

const SEED = "lightning-secret";
const ALL: LightningSetup = { seed: SEED, seats: [0, 1, 2, 3] };
const GAMES = Array.from({ length: 25 }, (_unused, index) => `match-${index}`);

function chargeOf(state: ClassicState, seat: Seat): Tile | undefined {
  return state.lightning?.charges.find((charge) => charge.seat === seat)?.tile;
}

function tilesIn(value: unknown): Set<string> {
  const found = JSON.stringify(value).matchAll(/"side1":(\d),"side2":(\d)/g);
  return new Set([...found].map(([, side1, side2]) => tileKey({ side1: Number(side1), side2: Number(side2) })));
}

describe("Lightning in Classic", () => {
  it("charges a tile of every owner in the first round, never the 6-6 the game lays itself", () => {
    for (const seed of GAMES) {
      const started = startClassicMatch({ seed, target: 100, lightning: ALL });
      if (!started.ok || started.state.phase.kind !== "playing") throw new Error("expected a round");
      const { hands } = started.state.phase;
      for (const seat of SEATS) {
        const charged = chargeOf(started.state, seat);
        expect(hands[seat]).toContainEqual(charged);
        expect(charged).not.toEqual(tile("6-6"));
      }
      expect(started.events.map((event) => event.type)).not.toContain("TILE_REVEALED");
    }
  });

  it("strikes when, and only when, a charged tile is played, right after it", () => {
    let strikes = 0;
    let byTheClock = 0;
    let endedTheRound = 0;
    for (const seed of GAMES) {
      const { steps } = playClassic({ seed, lightning: ALL });
      steps.slice(1).forEach(({ state, events }, index) => {
        const before = steps[index]!.state;
        const [played, reveal] = events;
        const reveals = events.filter((event) => event.type === "TILE_REVEALED");
        if (played?.type !== "PLAYED" || before.phase.kind !== "playing") {
          expect(reveals).toEqual([]);
          return;
        }
        const charged = chargeOf(before, played.seat);
        if (charged === undefined || tileKey(charged) !== tileKey(played.tile)) {
          expect(reveals).toEqual([]);
          return;
        }
        expect(chargeOf(state, played.seat)).toBeUndefined();
        expect(state.lightning!.charges.map((charge) => charge.seat)).not.toContain(played.seat);
        const shown = before.lightning!.revealed.map((one) => tileKey(one.tile));
        const hidden = SEATS.filter((seat) => seat !== played.seat).flatMap((seat) =>
          before.phase.kind === "playing"
            ? before.phase.hands[seat].map(tileKey).filter((key) => !shown.includes(key)).map((key) => `${seat}:${key}`)
            : []
        );
        if (hidden.length === 0) {
          expect(reveals).toEqual([]);
          return;
        }
        if (reveal?.type !== "TILE_REVEALED") throw new Error("no strike right after the charged tile");
        expect(reveals).toEqual([reveal]);
        expect(reveal.seat).toBe(played.seat);
        expect(hidden).toContain(`${reveal.targetSeat}:${tileKey(reveal.tile)}`);
        strikes += 1;
        byTheClock += played.source === "timeout" ? 1 : 0;
        endedTheRound += events.some((event) => event.type === "ROUND_ENDED") ? 1 : 0;
      });
    }
    expect(strikes).toBeGreaterThan(GAMES.length * 2);
    expect(byTheClock).toBeGreaterThan(0);
    expect(endedTheRound).toBeGreaterThan(0);
  });

  it("carries an unplayed charge into the next round, onto a tile of the new hand", () => {
    let carried = 0;
    for (const seed of GAMES) {
      const { steps } = playClassic({ seed, lightning: ALL, target: 150 });
      steps.slice(1).forEach(({ state, events }, index) => {
        if (events[0]?.type !== "ROUND_STARTED") return;
        const between = steps[index]!.state;
        expect(between.lightning!.revealed).toEqual([]);
        for (const { seat, tile: left } of between.lightning!.charges) {
          expect(left).toBeUndefined();
          expect(state.phase.kind === "playing" && state.phase.hands[seat]).toContainEqual(chargeOf(state, seat));
          carried += 1;
        }
        expect(state.lightning!.charges.map(({ seat }) => seat)).toEqual(between.lightning!.charges.map(({ seat }) => seat));
      });
    }
    expect(carried).toBeGreaterThan(0);
  });

  it("strikes at most once for each owner in a match, however long it is", () => {
    for (const seed of GAMES) {
      const { events } = playClassic({ seed, lightning: ALL, target: 300 });
      const by = events.flatMap((event) => (event.type === "TILE_REVEALED" ? [event.seat] : []));
      expect(new Set(by).size).toBe(by.length);
    }
  });

  it("keeps every revealed and charged tile in the hand it belongs to", () => {
    for (const seed of GAMES) {
      for (const state of playClassic({ seed, lightning: ALL }).states) {
        const hands = state.phase.kind === "playing" ? state.phase.hands : [[], [], [], []];
        expect(lightningViolations(state.lightning!, hands)).toEqual([]);
      }
    }
  });

  it("replays to the same strikes, and to others with other owners", () => {
    const setup = { seed: "replayed", target: 100, lightning: ALL };
    const { states, events, commands } = playClassic(setup);
    expect(replayClassic(setup, commands)).toEqual({ ok: true, state: states.at(-1), events });
    const without = replayClassic({ seed: "replayed", target: 100 }, commands);
    expect(without.ok && without.events).toEqual(events.filter((event) => event.type !== "TILE_REVEALED"));
  });

  it("refuses owners that make no sense, without a word of the seed", () => {
    for (const lightning of [{ seed: SEED, seats: [4] }, { seed: "", seats: [0] }, "yes", null]) {
      const result = startClassicMatch({ seed: "s", target: 100, lightning });
      expect(result.ok ? [] : result.errors.map((error) => error.code)).toEqual(["invalid_setup"]);
      expect(JSON.stringify(result)).not.toContain(SEED);
    }
  });
});

describe("what a screen is told of Lightning in Classic", () => {
  it("shows the revealed tiles to every seat and a charged tile to its owner alone", () => {
    let secretsWatched = 0;
    for (const seed of GAMES.slice(0, 8)) {
      for (const { state, events } of playClassic({ seed, lightning: ALL }).steps) {
        const views = SEATS.map((seat) => classicPlayerSnapshot(state, seat));
        for (const told of [...views, events]) {
          expect(JSON.stringify(told)).not.toMatch(new RegExp(`${SEED}|fromRound|charges|"lightning"`));
        }
        if (state.phase.kind !== "playing") continue;
        const { revealed, charges } = state.lightning!;
        const shown = new Set(revealed.map((one) => tileKey(one.tile)));
        for (const { seat, phase } of views) {
          if (phase.kind !== "playing") throw new Error("expected a round");
          expect(phase.revealed ?? []).toEqual(revealed);
          expect(phase.chargedTile).toEqual(chargeOf(state, seat));
        }
        for (const { seat, tile: charged } of charges) {
          if (charged === undefined || shown.has(tileKey(charged))) continue;
          for (const told of [...views.filter((view) => view.seat !== seat), events]) {
            expect(tilesIn(told)).not.toContain(tileKey(charged));
            secretsWatched += 1;
          }
        }
      }
    }
    expect(secretsWatched).toBeGreaterThan(500);
  });

  it("tells a bot nothing of it: the bot decides as if there were no Lightning", () => {
    const base = playing({ hands: ["4-1 2-2", "5-5 0-0", "1-6", "6-6 3-3"], line: "3-4", turn: 0 });
    const struck: ClassicState = {
      ...base,
      lightning: {
        seed: SEED,
        charges: [{ seat: 0, fromRound: 1, tile: tile("4-1") }],
        revealed: [{ seat: 1, tile: tile("5-5") }]
      }
    };
    expect(classicBotView(classicPlayerSnapshot(struck, 0))).toEqual(classicBotView(classicPlayerSnapshot(base, 0)));
  });

  it("a strike from the last tile of a hand is told before the round's end", () => {
    const base = playing({ hands: ["3-0", "6-6", "4-5", "6-5 1-1"], line: "2-3", turn: 0 });
    const charged: ClassicState = {
      ...base,
      lightning: { seed: SEED, charges: [{ seat: 0, fromRound: 1, tile: tile("3-0") }], revealed: [] }
    };
    const { state, events } = applyClassicCommand(charged, { type: "PLAY", seat: 0, turnId: 10, tile: tile("3-0"), end: "right" });
    expect(events.map((event) => event.type)).toEqual(["PLAYED", "TILE_REVEALED", "ROUND_ENDED"]);
    expect(state.lightning).toMatchObject({ charges: [], revealed: [] });
    expect(tiles("6-6 4-5 6-5 1-1")).toContainEqual(events[1]?.type === "TILE_REVEALED" ? events[1].tile : undefined);
  });
});
