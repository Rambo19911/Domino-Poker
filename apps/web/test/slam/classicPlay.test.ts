import { describe, expect, it } from "vitest";

import { classicMoment } from "../../lib/audio/tableMoment";
import { knownAt, roomScene } from "../../lib/classic/rooms/roomScene";
import { beforeVerdict, type TableScene } from "../../lib/classic/scene";
import { spStep, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { spScene } from "../../lib/classic/spView";
import { classicPlay } from "../../lib/slam/tablePlay";
import { tableEvents } from "../../lib/slam/tableEvents";
import { blocking, goingOut, humanToPlay, midRound, placed, tile } from "../classic/fixtures";
import { eventFrame, human, playingTable, roomFrame, roundOverTable } from "../classic/rooms/frames";
import { EMPTY_ROOMS, reduceRooms } from "../../lib/classic/rooms/roomsState";

/** How hard the newest tile of a Classic line comes down, by what the table shows as it does. */

const me = { name: "Marta", avatarUrl: null, title: null, loadout: { slam: "slam.frost" } };
const after = (match: SpMatch, ...actions: SpAction[]): TableScene => spScene(actions.reduce(spStep, match), me);
const tap = (side1: number, side2: number): SpAction => ({ type: "tap", tile: tile(side1, side2) });
const PASSED: SpAction = { type: "passShown" };
const sounds = { result: false, countdown: null, fromStart: true };

/** The line 3-1 1-5; whatever the player puts down, AI 1 has a tile for it. */
const free = () =>
  midRound({
    hands: [[tile(5, 5), tile(5, 6), tile(0, 0)], [tile(3, 3), tile(3, 6), tile(3, 5)], [tile(4, 4)], [tile(0, 1)]],
    line: [placed(3, 1), placed(1, 5)],
    plays: ["left", "right"]
  });

const DOUBLE = { power: 0.4, shake: "none", reach: "beside" };
const PASS = { power: 0.75, shake: "light", reach: "line" };
const OUT = { power: 1.25, shake: "strong", reach: "line" };

describe("how hard a tile comes down in Classic Domino", () => {
  it("is not at all for a plain tile the next player has an answer to", () => {
    expect(classicPlay(after(free(), tap(5, 6)))).toEqual({ effect: "slam.frost", moment: null, nth: 3, of: 3 });
  });

  it("is lightly for a double, with the tiles beside it", () => {
    expect(classicPlay(after(free(), tap(5, 5)))?.moment).toEqual(DOUBLE);
  });

  it("is harder when the next player has to pass, and moves the whole line, from the end it was put to", () => {
    const passing = after(humanToPlay(), tap(0, 3));
    expect(passing.view.passing).toBe(1);
    expect(classicPlay(passing)).toEqual({ effect: "slam.frost", moment: PASS, nth: 1, of: 3 });
  });

  it("is the hardest for the last tile of a hand: the round is won", () => {
    expect(classicPlay(after(goingOut([0, 0, 0, 0]), tap(5, 6)))).toEqual({ effect: "slam.frost", moment: OUT, nth: 3, of: 3 });
    expect(classicPlay(after(goingOut([95, 0, 0, 0]), tap(5, 6)))?.moment).toEqual(OUT);
  });

  it("is that of a pass for the tile that blocks the table: that it is blocked, the table has not told yet", () => {
    expect(classicPlay(after(blocking([tile(2, 2)]), tap(0, 3)))?.moment).toEqual(PASS);
  });

  it("is nothing on an empty line, and where nobody here saw the tile go down", () => {
    expect(classicPlay(after(goingOut([0, 0, 0, 0]), tap(5, 6), { type: "next" }))).toBeNull();
    expect(classicPlay(spScene({ ...humanToPlay(), lastEnd: null }, me))).toBeNull();
  });

  it("has the effect of the player who put the tile down, a bot's or none among them", () => {
    const match = midRound({ hands: [[tile(5, 6)], [tile(5, 5), tile(2, 2)], [tile(4, 4), tile(5, 4)], [tile(0, 1)]], line: [placed(3, 1), placed(1, 5)], plays: ["left", "right"], turn: 1 });
    const scene = spScene(spStep(match, { type: "bot", turnId: 40, play: { tile: tile(5, 5), end: "right" } }), me, [{ slam: "slam.phoenix" }, undefined, undefined]);
    expect(classicPlay(scene)).toMatchObject({ effect: "slam.phoenix", moment: DOUBLE });
    expect(classicPlay({ ...scene, seats: spScene(match, me).seats })?.effect).toBeUndefined();
  });
});

describe("in a Classic room", () => {
  const PLAYED = { type: "PLAYED", seat: 1, tile: { side1: 6, side2: 3 }, end: "right", source: "player" } as const;
  const seats = [human("Anna"), human("Ben", { loadout: { slam: "slam.nebula" } }), human("Cid"), human("Dita")] as const;
  const line = { tiles: [{ left: 6, right: 6 }, { left: 6, right: 3, seat: 1 }], first: 0 } as const;
  /** Seen by `you`, on a clock that last moved `late` ms before the frame came. */
  const seen = (events: Parameters<typeof eventFrame>[0], view: Parameters<typeof eventFrame>[1], { you = 0 as 0 | 2 | null, late = 0 } = {}) => {
    const state = [roomFrame({ state: "PLAYING", seats }, you), eventFrame(events, view, you)].reduce((held, message) => reduceRooms(held, { type: "frame", message, now: 10_000 }), reduceRooms(EMPTY_ROOMS, { type: "view", roomId: "room-1" }));
    const table = state.room!.table!;
    return roomScene(state.room!, table, knownAt(table, 10_000 - late), { bot: "AI" });
  };

  it("is the same for every seat and for who watches", () => {
    const table = playingTable({}, { line, turn: 3 });
    const plays = ([0, 2, null] as const).map((you) => classicPlay(seen([PLAYED, { type: "PASSED", seat: 2 }], table, { you })));
    expect(plays).toEqual(plays.map(() => ({ effect: "slam.nebula", moment: PASS, nth: 2, of: 2 })));
  });

  it("knows of the pass with the tile, however long ago the page's clock last moved", () => {
    const scene = seen([PLAYED, { type: "PASSED", seat: 2 }], playingTable({}, { line, turn: 3 }), { late: 240 });
    expect(scene.view.passing).toBe(2);
    expect(classicPlay(scene)?.moment).toEqual(PASS);
  });

  it("is the hardest for the tile that wins the round", () => {
    const over = roundOverTable({ phase: { kind: "roundOver", nextLead: 1, result: { kind: "out", winner: 1, gain: 19, hands: [[{ side1: 1, side2: 2 }], [], [], []], line } } });
    expect(classicPlay(seen([PLAYED], over))?.moment).toEqual(OUT);
  });
});

describe("a blocked table", () => {
  it("falls once the last pass has been shown, whoever wins it, the match's last round too", () => {
    for (const [hand, totals] of [[[tile(2, 2)], 0], [[tile(2, 2), tile(2, 6)], 0], [[tile(2, 2)], 90]] as const) {
      const start = blocking([...hand]);
      const match = { ...start, game: { ...start.game, totals: [0, totals, 0, 0] as const } };
      const [third, last] = [3, 4].map((passes) => classicMoment(after(match, tap(0, 3), ...Array<SpAction>(passes).fill(PASSED)), sounds));
      expect(tableEvents(third!, third!)).toEqual([]);
      expect(tableEvents(third!, last!)).toContain("blocked");
      expect(tableEvents(last!, last!)).toEqual([]);
      expect(tableEvents(null, last!)).not.toContain("blocked");
    }
  });

  it("is no round that somebody won", () => {
    const start = classicMoment(after(goingOut([0, 0, 0, 0])), sounds);
    expect(tableEvents(start, classicMoment(after(goingOut([0, 0, 0, 0]), tap(5, 6)), sounds))).toEqual(["play", "roundEnd"]);
  });
});

describe("the table while the tile that wins the round is still in the air", () => {
  const won = after(goingOut([10, 0, 0, 0]), tap(5, 6));

  it("tells nothing of the round's end: no result, no open hands, the points of before", () => {
    expect(won).toMatchObject({ totals: [23, 0, 0, 0], view: { open: true } });
    const shown = beforeVerdict(won);
    expect(shown).toMatchObject({ verdict: null, totals: [10, 0, 0, 0], history: [], view: { open: false, turn: null, line: won.view.line } });
    expect(shown.hand.myTurn).toBe(false);
  });

  it("shows no face of the hand at the bottom to who only watches", () => {
    expect(beforeVerdict({ ...won, self: false, view: { ...won.view, hands: [[tile(1, 2), tile(3, 4)], [], [], []] } }).view.hands[0]).toBe(2);
  });

  it("is as it is while the round goes on", () => {
    const scene = after(free(), tap(5, 6));
    expect(beforeVerdict(scene)).toBe(scene);
  });
});
