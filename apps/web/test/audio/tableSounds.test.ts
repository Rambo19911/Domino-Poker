import { createNewGame, type GameState } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { classicMoment, roomMoment, spMoment, type TableMoment } from "../../lib/audio/tableMoment";
import { scoreSound, soundsBetween } from "../../lib/audio/tableSounds";
import type { TableScene } from "../../lib/classic/scene";
import type { FivesScene } from "../../lib/fives/scene";
import { cupTableView } from "../../lib/cup/table/tableView";
import { gameOf, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";

const dealt: TableMoment = { round: 2, tiles: 0, tricks: 0, over: null, countdown: null, fromStart: false };
const mid: TableMoment = { ...dealt, tiles: 5, tricks: 1 };

describe("the sounds from one moment of a table to the next", () => {
  it("sounds a tile put down, once however many came together", () => {
    expect(soundsBetween(mid, { ...mid, tiles: 6 })).toEqual(["tilePlaced"]);
    expect(soundsBetween(mid, { ...mid, tiles: 7 })).toEqual(["tilePlaced"]);
    expect(soundsBetween(mid, mid)).toEqual([]);
  });

  it("sounds a new round's deal, and a new match's in the same round", () => {
    expect(soundsBetween({ ...dealt, round: 0 }, { ...dealt, round: 1 })).toEqual(["deal"]);
    expect(soundsBetween({ ...mid, tiles: 28, tricks: 7, over: "round" }, { ...dealt, round: 3 })).toEqual(["deal"]);
    expect(soundsBetween({ ...mid, round: 1 }, { ...dealt, round: 1 })).toEqual(["deal"]);
    expect(soundsBetween({ ...mid, over: "match" }, { ...dealt, round: 0 })).toEqual([]);
  });

  it("puts the sounds of one step in order: the tile, the trick, then the end of the round or of the match, never both", () => {
    const last = { ...mid, tiles: 27, tricks: 6 };
    expect(soundsBetween(last, { ...last, tiles: 28, tricks: 7, over: "round" })).toEqual(["tilePlaced", "trickComplete", "roundWin"]);
    expect(soundsBetween(last, { ...last, tiles: 28, tricks: 7, over: "match" })).toEqual(["tilePlaced", "trickComplete", "matchWin"]);
    expect(soundsBetween({ ...mid, over: "match" }, { ...mid, over: "match" })).toEqual([]);
    expect(soundsBetween({ ...mid, over: "round" }, { ...mid, over: null })).toEqual([]);
  });

  it("is silent at the first moment seen, unless the match is seen from its start", () => {
    expect(soundsBetween(null, { ...mid, over: "round" })).toEqual([]);
    expect(soundsBetween(null, dealt)).toEqual([]);
    expect(soundsBetween(null, { ...dealt, round: 1, fromStart: true })).toEqual(["deal"]);
  });

  it("is silent when more was missed than one go round the table", () => {
    expect(soundsBetween(mid, { ...mid, tiles: 9, tricks: 2 })).toEqual([]);
    expect(soundsBetween(mid, { ...mid, round: 3, tiles: 2 })).toEqual([]);
  });

  it("ticks each of the last three seconds before a start, once each, and not at zero", () => {
    const at = (countdown: number | null): TableMoment => ({ ...dealt, round: 0, countdown });
    expect(soundsBetween(at(4), at(3))).toEqual(["bidClick"]);
    expect(soundsBetween(at(2), at(1))).toEqual(["bidClick"]);
    for (const [before, after] of [[3, 3], [5, 4], [1, 0], [1, null]] as const) expect(soundsBetween(at(before), at(after))).toEqual([]);
  });
});

describe("the sound of the points of a play in All Fives", () => {
  const play = (points: number, more: Partial<TableMoment> = {}) => scoreSound({ ...mid, points: 5 }, { ...mid, tiles: 6, points, ...more });

  it("is the first up to 10, the second up to 20 and the third from 25 on", () => {
    expect([5, 10, 15, 20, 25, 35].map((points) => play(points))).toEqual(["fivesScore1", "fivesScore1", "fivesScore2", "fivesScore2", "fivesScore3", "fivesScore3"]);
  });

  it("is none for a play without points, for a table that has none, and for a round's end", () => {
    expect(play(0)).toBeNull();
    expect(scoreSound(mid, { ...mid, tiles: 6 })).toBeNull();
    const last = { ...mid, points: 20 };
    expect(scoreSound(last, { ...last, over: "round" })).toBeNull();
    expect(soundsBetween(last, { ...last, over: "round" })).toEqual(["roundWin"]);
  });

  it("is heard for the tile that ends the round too, and not for what was missed", () => {
    expect(play(20, { over: "round" })).toBe("fivesScore2");
    expect(play(20, { tiles: 9 })).toBeNull();
    expect(scoreSound(null, { ...mid, points: 20 })).toBeNull();
  });
});

describe("the moment each table shows", () => {
  const game: GameState = createNewGame({ numberOfRounds: 2, playerName: "Marta" });
  const shown = { summary: true, winner: true };

  it("is a game against the computer: the end of a round once its points open, the match's once its winner does", () => {
    expect(spMoment(game, { summary: false, winner: false })).toMatchObject({ round: 1, tiles: 0, tricks: 0, over: null, fromStart: true });
    expect(spMoment({ ...game, phase: "roundEnd" }, { summary: false, winner: false }).over).toBeNull();
    expect(spMoment({ ...game, phase: "roundEnd" }, shown).over).toBe("round");
    // The last round's points come before the winner: the winner has the sound.
    expect(spMoment({ ...game, phase: "roundEnd", currentRound: 2 }, shown).over).toBeNull();
    expect(spMoment({ ...game, phase: "gameEnd", currentRound: 2 }, shown).over).toBe("match");
    // Between a round's points and the next deal the summary is still marked as shown for a moment.
    expect(spMoment({ ...game, currentRound: 2 }, shown).over).toBeNull();
  });

  const view = (input: SeatFrameInput = {}) =>
    cupTableView(seatFrame(input), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
  const played = { playerIndex: 0, tile: { side1: 6, side2: 6 } } as const;

  it("is a room's or a cup's table: no round before its tiles are dealt, its start until anyone is asked for a bid", () => {
    const empty = { handCount: 0 };
    expect(roomMoment(view({ seats: seatsOf({ 0: empty, 1: empty, 2: empty, 3: empty }) })).round).toBe(0);
    expect(roomMoment(view())).toMatchObject({ round: 1, tiles: 0, tricks: 0, over: null, fromStart: true, isCovered: true });
    expect(roomMoment(view({ game: { deadlineAt: 1_010_000, turnId: "t1" } }))).toMatchObject({ fromStart: false, isCovered: false });
    expect(roomMoment(view({ seats: seatsOf({ 1: { bid: 2 } }) })).fromStart).toBe(false);
    expect(roomMoment(view({ game: { currentRound: 2 } })).fromStart).toBe(false);
  });

  it("counts a finished trick's tiles there, and leaves the last round's end to the match's", () => {
    const trick = [played, { ...played, playerIndex: 1 }, { ...played, playerIndex: 2 }, { ...played, playerIndex: 3 }];
    const game = gameOf({ phase: "playing", completedTricks: [trick], trickWinners: [0], currentTrick: [played] });
    expect(roomMoment(view({ game }))).toMatchObject({ tiles: 5, tricks: 1 });
    expect(roomMoment(view({ game: { phase: "roundEnd" } })).over).toBe("round");
    expect(roomMoment(view({ game: { phase: "roundEnd", currentRound: 7 } })).over).toBeNull();
    expect(roomMoment(view({ game: { phase: "gameEnd", currentRound: 7 } })).over).toBe("match");
  });

  it("is a Classic table: the 6-6 that opens round 1 comes with the deal", () => {
    const line = (tiles: number) => Array.from({ length: tiles }, () => ({ left: 6, right: 6 }));
    const scene = (round: number, tiles: number, more: object = {}) => ({ round, view: { line: line(tiles) }, verdict: null, lastRound: false, ...more }) as unknown as TableScene;
    const nothing = { result: false, countdown: null, fromStart: false };
    expect(classicMoment(null, { ...nothing, countdown: 7 })).toMatchObject({ round: 0, tiles: 0, countdown: 7 });
    expect(classicMoment(scene(1, 1), nothing).tiles).toBe(0);
    expect(classicMoment(scene(1, 3), nothing).tiles).toBe(2);
    expect(classicMoment(scene(2, 3), nothing).tiles).toBe(3);
    const verdict = { kind: "out" };
    expect(classicMoment(scene(2, 3, { verdict }), nothing).over).toBe("round");
    expect(classicMoment(scene(2, 3, { verdict, lastRound: true }), nothing).over).toBeNull();
    expect(classicMoment(scene(2, 3, { verdict, lastRound: true }), { ...nothing, result: true }).over).toBe("match");
  });

  it("is an All Fives table: with the points of its newest tile, which Classic's has not", () => {
    const laid = [{ arm: null, near: 5, far: 5, seat: 0 }, { arm: "left", near: 5, far: 1, seat: 1 }, { arm: "right", near: 5, far: 4, seat: 2 }];
    const scene = (tiles: number) => ({ round: 1, view: { laid: laid.slice(0, tiles) }, verdict: null, lastRound: false }) as unknown as FivesScene;
    const points = (tiles: number) => classicMoment(scene(tiles), { result: false, countdown: null, fromStart: true }).points;
    expect([0, 1, 2, 3].map(points)).toEqual([0, 10, 0, 5]);
    expect(spMoment(game, shown).points).toBeUndefined();
  });
});
