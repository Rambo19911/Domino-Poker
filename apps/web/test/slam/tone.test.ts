import { createNewGame, type GameState } from "@domino-poker/core";
import { describe, expect, it, vi } from "vitest";

import { toneOf } from "../../lib/audio/bonusSounds";
import { spStep, type SpAction } from "../../lib/classic/spMatch";
import { spScene } from "../../lib/classic/spView";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { SeatLooks } from "../../lib/seatLooks";
import { classicPlay, roomPlay, spPlay } from "../../lib/slam/tablePlay";
import { blocking, tile } from "../classic/fixtures";
import { seatFrame, seatsOf } from "../cup/table/messages";

/** The glass of the newest tile at each kind of table: that of the player who has put it down, and nobody else's. */

vi.mock("../../lib/store/shopArt", async (original) => ({ ...(await original<typeof import("../../lib/store/shopArt")>()), stillOf: () => undefined }));

const LIVING = { material: "reward.mat.living-crystal" };
const GOLD = { material: "mat.forged-gold" };
const [FIRST, SECOND] = [{ side1: 5, side2: 4 }, { side1: 1, side2: 3 }] as const;

describe("the glass of the newest tile", () => {
  it("is its player's, against the computer", () => {
    const start = createNewGame({ numberOfRounds: 2, playerName: "Marta" });
    const game = (tiles: readonly (typeof FIRST | typeof SECOND)[]): GameState => ({ ...start, phase: "playing", currentTrick: tiles.map((one, playerIndex) => ({ playerIndex, tile: one })), leadTile: FIRST, requiredNumber: 5 });
    const looks: SeatLooks = [LIVING, GOLD, undefined, undefined];
    expect(spPlay(game([FIRST]), looks)?.tone).toBe(toneOf(FIRST, LIVING.material));
    expect(spPlay(game([FIRST, SECOND]), looks)?.tone).toBeUndefined();
  });

  it("is its player's in a room, also for the tile that ends the trick", () => {
    const view = (count: number) => {
      const trick = [FIRST, SECOND, { side1: 5, side2: 0 }, { side1: 5, side2: 2 }].map((one, playerIndex) => ({ playerIndex, tile: one }));
      const lies = count === 4 ? { completedTricks: [trick], trickWinners: [0], currentTrick: [] } : { currentTrick: trick.slice(0, count) };
      return cupTableView(seatFrame({ game: { phase: "playing", ...lies }, seats: seatsOf({ 0: { loadout: LIVING }, 2: { loadout: GOLD }, 3: { loadout: LIVING } }) }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
    };
    expect([1, 2, 3, 4].map((count) => roomPlay(view(count))?.tone)).toEqual([toneOf(FIRST, LIVING.material), undefined, undefined, toneOf({ side1: 5, side2: 2 }, LIVING.material)]);
  });

  it("is its player's in Classic Domino", () => {
    const tap: SpAction = { type: "tap", tile: tile(0, 3) };
    const play = (loadout: typeof LIVING) => classicPlay(spScene(spStep(blocking([tile(2, 2)]), tap), { name: "Marta", avatarUrl: null, title: null, loadout }));
    expect([play(LIVING)?.tone, play(GOLD)?.tone]).toEqual([toneOf({ side1: 0, side2: 3 }, LIVING.material), undefined]);
  });
});
