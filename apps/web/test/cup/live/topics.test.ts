import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupTopics, shownStage } from "../../../lib/cup/live/topics";

import STARTED from "./frames-cup-start.json";

function played(): cup.PlayedCup {
  for (const frame of STARTED as { type: string; topic?: string; ops?: { p: unknown[]; v: unknown }[] }[]) {
    const op = frame.type === "CUP_DELTA" && frame.topic === "summary" ? frame.ops?.find((each) => each.p[0] === "played") : undefined;
    if (op !== undefined) return op.v as cup.PlayedCup;
  }
  throw new Error("no played cup was recorded");
}

const withStates = (base: cup.PlayedCup, states: cup.SummaryStage["state"][], current: number | null): cup.PlayedCup => ({
  ...base,
  current,
  stages: base.stages.map((stage, index) => ({ ...stage, state: states[index] ?? "pending" }))
});

describe("which topics the cup follows", () => {
  it("a guest with the arena closed follows the summary alone", () => {
    expect(cupTopics({ signedIn: false, arenaOpen: false, stages: 4, myStage: null })).toEqual(["summary"]);
  });

  it("an account in play follows its own topic and the stage of its table, also with the arena closed", () => {
    expect(cupTopics({ signedIn: true, arenaOpen: false, stages: 4, myStage: 1 })).toEqual(["summary", "me", "stage:1"]);
  });

  it("the open arena follows the race and every stage, the account's own once", () => {
    expect(cupTopics({ signedIn: true, arenaOpen: true, stages: 3, myStage: 1 })).toEqual(["summary", "me", "race", "stage:0", "stage:1", "stage:2"]);
    expect(cupTopics({ signedIn: false, arenaOpen: true, stages: 0, myStage: null })).toEqual(["summary", "race"]);
  });

  it("no stage past the topics the server keeps", () => {
    expect(cupTopics({ signedIn: false, arenaOpen: true, stages: 0, myStage: 16 })).toEqual(["summary", "race"]);
    expect(cupTopics({ signedIn: false, arenaOpen: true, stages: 20, myStage: null })).toHaveLength(cup.MAX_STAGE_TOPICS + 2);
  });
});

describe("which stage the tables show", () => {
  it("nothing before a cup is played", () => {
    expect(shownStage(null, 1)).toBeNull();
    expect(shownStage({ ...played(), stages: [], current: null }, null)).toBeNull();
  });

  it("the stage being played, unless the viewer picked one the cup has", () => {
    const running = withStates(played(), ["complete", "running"], 1);
    expect(shownStage(running, null)).toBe(1);
    expect(shownStage(running, 0)).toBe(0);
    expect(shownStage(running, 9)).toBe(1);
  });

  it("between stages and after the last, the last one begun; before the first, the first", () => {
    expect(shownStage(withStates(played(), ["complete", "pending"], null), null)).toBe(0);
    expect(shownStage(withStates(played(), ["complete", "complete", "complete", "complete"], null), null)).toBe(3);
    expect(shownStage(withStates(played(), ["pending"], null), null)).toBe(0);
  });
});
