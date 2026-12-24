import { dayDeal, moveText, solve, type Position } from "@domino-poker/core/pyramid";
import { describe, expect, it } from "vitest";

import { newTable, step, view, type Action, type TableState } from "../../lib/pyramid/table";

/*
 * The bottom row of this day, from the left (positions 21 to 27): 0-0, 4-4, 2-5, 1-3, 0-2, 1-5, 0-5.
 * So 21 goes alone, 22 goes with 24, 23 goes with 27, and 25 and 26 have no partner yet.
 */
const { deal } = dayDeal("day-a");
const start = newTable(deal, 2);

const touch = (at: Position): Action => ({ kind: "touch", at });
const pocket: Action = { kind: "pocket" };
const undo: Action = { kind: "undo" };
const startOver: Action = { kind: "startOver" };
const unpick: Action = { kind: "unpick" };

const after = (actions: readonly Action[], from: TableState = start): TableState => actions.reduce(step, from);

/** 5-6 and 4-5 wait in the pockets, and nothing goes with 0-2, 1-3 or 1-5. */
const DEAD_END = [touch(21), touch(22), pocket, touch(15), touch(22), touch(23), touch(27), touch(16), pocket, touch(10), pocket];

/** The whole deal as a player's touches, by the solver's line. */
const TO_THE_END = solve(deal, 2)!.line.flatMap((move): Action[] => {
  switch (move.kind) {
    case "alone":
      return [touch(move.at)];
    case "park":
      return [touch(move.at), pocket];
    case "pair":
      return [touch(move.at), touch(move.with)];
  }
});

describe("touching tiles", () => {
  it("picks a free tile, shows its partners, and takes both when one of them is touched", () => {
    const picked = view(after([touch(22)]));
    expect(picked).toMatchObject({ picked: 22, partners: [24], happened: [] });

    const taken = after([touch(22), touch(24)]);
    expect(taken.moves).toEqual(["m22+24"]);
    expect(view(taken)).toMatchObject({ picked: null, partners: [], happened: [{ kind: "pair", at: 22, with: 24 }] });
    expect(view(taken).position.left).toHaveLength(26);
  });

  it("picks another tile instead when the two do not go together", () => {
    expect(after([touch(22), touch(23)])).toMatchObject({ picked: 23, moves: [] });
  });

  it("lets go of the picked tile at a second touch, and on unpick", () => {
    expect(after([touch(22), touch(22)])).toMatchObject({ picked: null, moves: [] });
    expect(after([touch(22), unpick])).toMatchObject({ picked: null, moves: [] });
    expect(after([unpick])).toBe(start);
  });

  it("takes 0-0 at one touch, whatever is picked", () => {
    const taken = after([touch(22), touch(21)]);
    expect(taken).toMatchObject({ picked: null, moves: ["t21"] });
    expect(view(taken).happened).toEqual([{ kind: "alone", at: 21 }]);
  });

  it("names the tiles that still lie on a covered one, and keeps what is picked", () => {
    const seen = view(after([touch(21), touch(23), touch(15)]));
    expect(seen).toMatchObject({ picked: 23, covered: { at: 15, by: [22] }, happened: [] });
    expect(view(after([touch(16)])).covered).toEqual({ at: 16, by: [22, 23] });
    expect(view(after([touch(16), touch(23)])).covered).toBeNull();
  });

  it("does nothing where no tile is any more", () => {
    const gone = after([touch(21)]);
    expect(step(gone, touch(21))).toBe(gone);
  });
});

describe("the pockets", () => {
  it("light up the first empty one for a free tile only", () => {
    expect(view(start).ready).toBeNull();
    expect(view(after([touch(25)])).ready).toBe(0);
    expect(view(after([touch(25), pocket, touch(26)])).ready).toBe(1);
    expect(view(after([touch(25), pocket, touch(25)])).ready).toBeNull();
    expect(view(after([touch(25), pocket, touch(26), pocket, touch(24)])).ready).toBeNull();
  });

  it("take the picked tile, which can still go with a partner from there", () => {
    const parked = after([touch(22), pocket]);
    expect(parked).toMatchObject({ picked: null, moves: ["p22"] });
    expect(view(parked)).toMatchObject({ position: { slots: [22, null], parks: 1 }, happened: [{ kind: "park", at: 22 }] });
    expect(view(after([touch(24)], parked)).partners).toEqual([22]);
    expect(after([touch(22), touch(24)], parked).moves).toEqual(["p22", "m22+24"]);
  });

  it("do nothing when nothing is picked, when a parked tile is, and when both are in use", () => {
    expect(step(start, pocket)).toBe(start);
    const again = after([touch(25), pocket, touch(25)]);
    expect(step(again, pocket)).toBe(again);
    const third = after([touch(25), pocket, touch(26), pocket, touch(24)]);
    expect(step(third, pocket)).toBe(third);
  });
});

describe("going back", () => {
  const played = after([touch(21), touch(22), touch(24), touch(25), pocket, touch(26)]);

  it("takes back one move, counts it, and lets go of the picked tile", () => {
    const back = step(played, undo);
    expect(back).toMatchObject({ moves: ["t21", "m22+24"], undos: 1, picked: null });
    expect(view(back)).toMatchObject({ position: { slots: [null, null], parks: 0 }, happened: [{ kind: "undo" }] });
  });

  it("starts over as one undo, after which there is nothing to take back", () => {
    const fresh = step(played, startOver);
    expect(fresh).toMatchObject({ moves: [], undos: 1, picked: null });
    expect(view(fresh).happened).toEqual([{ kind: "undo" }]);
    expect(step(fresh, startOver)).toBe(fresh);
    expect(step(fresh, undo)).toBe(fresh);
  });
});

describe("the end", () => {
  it("says a dead end once, with the move that led there, and undo leads out", () => {
    const stuck = after(DEAD_END);
    expect(view(stuck)).toMatchObject({ position: { status: "stuck" }, happened: [{ kind: "park", at: 10 }, { kind: "stuck" }] });
    expect(view(step(stuck, touch(24)))).toMatchObject({ position: { status: "stuck" }, picked: 24, happened: [] });
    expect(view(step(stuck, undo)).position.status).toBe("playing");
  });

  it("is final once all is cleared", () => {
    const cleared = after(TO_THE_END);
    expect(cleared.moves).toEqual(solve(deal, 2)!.line.map(moveText));
    expect(view(cleared)).toMatchObject({ position: { status: "cleared", left: [], parks: 4 }, happened: [{ kind: "alone", at: 0 }, { kind: "cleared" }] });
    for (const action of [touch(0), pocket, undo, startOver]) {
      expect(step(cleared, action)).toBe(cleared);
    }
  });
});
