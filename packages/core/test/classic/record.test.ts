import { describe, expect, it } from "vitest";

import {
  applyClassicCommand,
  legalPlays,
  playText,
  readRecord,
  startClassicMatch,
  type ClassicSetup,
  type ClassicState
} from "../../src/classic";
import { tile } from "./fixtures";

interface PlayedMatch {
  readonly setup: ClassicSetup;
  readonly text: string;
  readonly place: number;
  readonly points: number;
  readonly botPlays: number;
  /** Where in the text a play begins whose tile fits one end only. */
  readonly fitsOneEnd: number;
}

function begin(setup: ClassicSetup): ClassicState {
  const started = startClassicMatch(setup);
  if (!started.ok) throw new Error("expected start");
  return started.state;
}

/** Plays a match to its end, all four seats, with choices that differ from turn to turn. */
function playMatch(setup: ClassicSetup): PlayedMatch {
  let state = begin(setup);
  let text = "";
  let botPlays = 0;
  let fitsOneEnd = -1;
  while (state.phase.kind !== "matchOver") {
    if (state.phase.kind === "roundOver") {
      state = applyClassicCommand(state, { type: "NEXT_ROUND" }).state;
      continue;
    }
    const { hands, line, turn } = state.phase;
    const legal = legalPlays(hands[turn], line);
    const chosen = legal[(state.turnId * 7) % legal.length]!;
    if (line.tiles.length > 0 && legal.filter((play) => play.tile === chosen.tile).length === 1) {
      fitsOneEnd = text.length;
    }
    text += playText(chosen);
    botPlays += turn === 0 ? 0 : 1;
    state = applyClassicCommand(state, { type: "PLAY", seat: turn, turnId: state.turnId, ...chosen }).state;
  }
  return { setup, text, place: state.phase.standings.indexOf(0) + 1, points: state.totals[0], botPlays, fitsOneEnd };
}

const MATCHES = Array.from({ length: 20 }, (_, i) => playMatch({ seed: `record-${i}`, target: 50 * (1 + (i % 4)) }));

const refused = (why: string) => ({ ok: false, why });

function withOtherEnd(text: string, at: number): string {
  const other = text[at + 2] === "L" ? "R" : "L";
  return text.slice(0, at + 2) + other + text.slice(at + 3);
}

describe("playText", () => {
  it("writes the two numbers of the tile and the end", () => {
    expect(playText({ tile: tile("6-6"), end: "left" })).toBe("66L");
    expect(playText({ tile: tile("1-5"), end: "right" })).toBe("15R");
  });
});

describe("readRecord", () => {
  it("gives back the place, the points and the bots' plays of 20 matches", () => {
    for (const { setup, text, place, points, botPlays } of MATCHES) {
      expect(readRecord(setup, text)).toEqual({ ok: true, place, points, botPlays });
    }
    expect(new Set(MATCHES.map((match) => match.place))).toEqual(new Set([1, 2, 3, 4]));
  });

  it("refuses a match with one play less", () => {
    for (const { setup, text } of MATCHES) {
      expect(readRecord(setup, text.slice(0, -3))).toEqual(refused("not_finished"));
    }
  });

  it("refuses a match with one play more", () => {
    for (const { setup, text } of MATCHES) {
      expect(readRecord(setup, `${text}00L`)).toEqual(refused("plays_after_end"));
    }
  });

  it("refuses the plays of another seed", () => {
    for (const { setup, text } of MATCHES) {
      expect(readRecord({ ...setup, seed: "another" }, text)).toEqual(refused("illegal_play"));
    }
  });

  it("refuses a tile moved to the end it does not fit", () => {
    for (const { setup, text, fitsOneEnd } of MATCHES) {
      expect(readRecord(setup, withOtherEnd(text, fitsOneEnd))).toEqual(refused("illegal_play"));
    }
  });

  it("refuses a text that is not written as plays", () => {
    const { setup, text } = MATCHES[0]!;
    const broken = ["", `X${text.slice(1)}`, `7${text.slice(1)}`, `${text}\n`, ` ${text}`, text.slice(0, -1), text.toLowerCase()];
    for (const one of broken) {
      expect(readRecord(setup, one), JSON.stringify(one)).toEqual(refused("malformed"));
    }
  });

  it("reads up to 1000 plays and no more", () => {
    const { setup } = MATCHES[0]!;
    expect(readRecord(setup, "00L".repeat(1000))).toEqual(refused("illegal_play"));
    expect(readRecord(setup, "00L".repeat(1001))).toEqual(refused("malformed"));
  });

  it("refuses a match that can not begin", () => {
    expect(readRecord({ seed: "", target: 100 }, "66L")).toEqual(refused("setup"));
    expect(readRecord({ seed: "record", target: 70 }, "66L")).toEqual(refused("setup"));
  });
});
