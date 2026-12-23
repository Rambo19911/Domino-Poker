import { completeTrick, createNewGame, type DominoTile, type GameState } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { BOSS_LOOKS, BOSS_SLAMS_FROM } from "../../lib/boss/bosses";
import { cupTableView } from "../../lib/cup/table/tableView";
import type { SeatLooks } from "../../lib/seatLooks";
import { roomPlay, spPlay } from "../../lib/slam/tablePlay";
import { publicFrame, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";

/** The newest tile of a table: whose effect it has, and how hard it comes down, by what the table shows. */

const PLAIN: DominoTile = { side1: 5, side2: 4 };
const ACE: DominoTile = { side1: 5, side2: 5 };
const TRUMP: DominoTile = { side1: 1, side2: 3 };
const TOP: DominoTile = { side1: 1, side2: 1 };
const LOW: readonly DominoTile[] = [{ side1: 6, side2: 0 }, { side1: 6, side2: 2 }, { side1: 6, side2: 3 }];
const DECIDES = { power: 1.25, shake: "strong", reach: "table" };

describe("against the computer", () => {
  const looks: SeatLooks = [{ slam: "slam.emerald-wave" }, undefined, { slam: "slam.gold-sparks" }, undefined];
  /** The human leads, and so plays the first of `tiles`. */
  function game(tiles: readonly DominoTile[], bids: readonly number[] = [3, 3, 3, 3], taken: readonly number[] = [0, 0, 0, 0]): GameState {
    const start = createNewGame({ numberOfRounds: 2, playerName: "Marta" });
    const done = taken.reduce((sum, each) => sum + each, 0);
    return {
      ...start,
      phase: "playing",
      currentTrick: tiles.map((tile, playerIndex) => ({ playerIndex, tile })),
      completedTricks: Array.from({ length: done }, () => []),
      leadTile: tiles[0],
      requiredNumber: 6,
      players: start.players.map((player, seat) => ({ ...player, bid: bids[seat]!, tricksWon: taken[seat]! }))
    };
  }

  it("is nothing before a tile is played", () => {
    expect(spPlay(game([]), looks)).toBeNull();
  });

  it("is the newest tile, with its player's effect", () => {
    expect(spPlay(game([ACE]), looks)).toEqual({ effect: "slam.emerald-wave", moment: { power: 0.4, shake: "none", reach: "trick" }, nth: 1 });
    expect(spPlay(game([ACE, TRUMP]), looks)).toMatchObject({ effect: undefined, moment: { power: 0.75 }, nth: 2 });
    expect(spPlay(game([ACE, TRUMP, TOP]), looks)).toMatchObject({ effect: "slam.gold-sparks", moment: { power: 1 }, nth: 3 });
    expect(spPlay(game([PLAIN]), looks)?.moment).toBeNull();
  });

  it("beats the trumps before it, or does not", () => {
    const [low, high] = [{ side1: 1, side2: 2 }, { side1: 1, side2: 6 }];
    expect(spPlay(game([low, high]), looks)?.moment).toMatchObject({ power: 1 });
    expect(spPlay(game([high, low]), looks)?.moment).toMatchObject({ power: 0.75 });
  });

  it("counts the trick that the fourth tile makes whole, before the table takes it away", () => {
    const table = game([...LOW, TRUMP], [3, 3, 3, 0]);
    expect(completeTrick(table).trickWinners).toEqual([3]);
    // The trick is the first of a player who bid none: passed by one.
    expect(spPlay(table, looks)).toMatchObject({ moment: DECIDES, nth: 4 });
    expect(spPlay(game([...LOW, TRUMP], [3, 3, 3, 3]), looks)?.moment).toMatchObject({ power: 0.75 });
  });

  it("knows the last trick of a round", () => {
    expect(spPlay(game([...LOW, TRUMP], [2, 2, 2, 1], [2, 2, 2, 0]), looks)?.moment).toEqual(DECIDES);
    // The same bid made exactly with tricks still to come decides nothing.
    expect(spPlay(game([...LOW, TRUMP], [2, 2, 2, 1], [2, 2, 1, 0]), looks)?.moment).toMatchObject({ power: 0.75 });
  });

  it("against the bosses: a boss slams the trick's top trump and the tile that decides a bid, and nothing softer; the player as ever", () => {
    const bosses: SeatLooks = [{ slam: "slam.emerald-wave" }, ...BOSS_LOOKS];
    const powerOf = (...table: Parameters<typeof game>) => spPlay(game(...table), bosses, BOSS_SLAMS_FROM)?.moment?.power;
    expect([powerOf([ACE]), powerOf([TRUMP]), powerOf([TOP])]).toEqual([0.4, 0.75, 1]);
    expect([powerOf([PLAIN, ACE]), powerOf([PLAIN, TRUMP]), powerOf([PLAIN, TOP])]).toEqual([undefined, undefined, 1]);
    expect(powerOf([{ side1: 1, side2: 2 }, { side1: 1, side2: 6 }])).toBe(1);
    expect(powerOf([...LOW, TRUMP], [3, 3, 3, 0])).toBe(1.25);
    // What comes down softly is still played: the table hears it.
    expect(spPlay(game([PLAIN, ACE]), bosses, BOSS_SLAMS_FROM)).toMatchObject({ moment: null, nth: 2 });
  });
});

describe("in a room and at a cup table", () => {
  const trickOf = (tiles: readonly DominoTile[], first = 0) => tiles.map((tile, nth) => ({ playerIndex: (first + nth) % 4, tile }));
  const words = { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" } as const;
  const wearing = seatsOf({ 0: { bid: 3, loadout: { slam: "slam.emerald-wave" } }, 1: { bid: 3 }, 3: { bid: 3 }, 2: { bid: 0, tricksWon: 1, loadout: { slam: "slam.gold-sparks" } } });
  const seated = (input: SeatFrameInput) => roomPlay(cupTableView(seatFrame(input), words));

  it("is nothing before a tile is played, and in a new round", () => {
    expect(seated({})).toBeNull();
  });

  it("is the newest tile, with its player's effect", () => {
    const game = { phase: "playing", currentTrick: trickOf([ACE, TRUMP], 1) } as const;
    expect(seated({ game, seats: wearing })).toMatchObject({ effect: "slam.gold-sparks", moment: { power: 0.75 }, nth: 2 });
  });

  /** As the server sends it: with the fourth tile the trick is already taken off the table, and counted. */
  const whole = (tricks: number, more: SeatFrameInput["game"] = {}): SeatFrameInput => ({
    game: { phase: "playing", currentPlayerIndex: 2, completedTricks: Array.from({ length: tricks }, () => trickOf([...LOW, TRUMP], 3)), trickWinners: Array.from({ length: tricks }, () => 2), ...more },
    seats: wearing
  });

  it("is the fourth tile of the trick just finished, by who took it", () => {
    expect(seated(whole(1))).toEqual({ effect: "slam.gold-sparks", moment: DECIDES, nth: 4 });
  });

  it("is the round's last tile too, though the round is over with it", () => {
    const seats = seatsOf({ 2: { bid: 7, tricksWon: 7 } });
    expect(seated({ ...whole(7, { phase: "roundEnd" }), seats })?.moment).toEqual(DECIDES);
    expect(seated({ ...whole(6), seats: seatsOf({ 2: { bid: 6, tricksWon: 6 } }) })?.moment).toMatchObject({ power: 0.75 });
  });

  it("is the same for a watcher and from another seat", () => {
    const other = roomPlay(cupTableView(seatFrame({ ...whole(1), seat: 3 }), words));
    const watched = roomPlay(cupTableView(publicFrame(whole(1)), words));
    expect([other, watched]).toEqual([seated(whole(1)), seated(whole(1))]);
  });
});
