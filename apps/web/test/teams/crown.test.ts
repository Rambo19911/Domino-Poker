import type { social } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { newLeaderIn, readWithOwn } from "../../lib/teams/crown";
import { NOW, person } from "./answers";

type Line = social.TeamLine;
const who = (name: string) => ({ u: person(name).u, name });
const [ANN, BEN, CID] = [who("Ann"), who("Ben"), who("Cid")];
const says = (seq: number, name: string): Line => ({ seq, at: NOW, kind: "text", author: person(name), text: "Hello" });
const leads = (seq: number, player: typeof ANN, by: typeof ANN | null): Line => ({ seq, at: NOW, kind: "leader", player, by });
const founds = (seq: number, player: typeof ANN): Line => ({ seq, at: NOW, kind: "created", player });
const after = (seq: number) => (line: Line) => line.seq > seq;

describe("a new leader in the lines", () => {
  it("is told with who handed the team over", () => {
    expect(newLeaderIn([says(1, "Ann"), leads(2, BEN, ANN), says(3, "Ben")], after(1))).toEqual({ from: ANN.u, to: BEN.u, by: ANN.u, seq: 2 });
  });

  it("is none in what was read, and where nobody else leads", () => {
    expect(newLeaderIn([leads(2, BEN, ANN), says(3, "Ben")], after(2))).toBeNull();
    expect(newLeaderIn([], after(0))).toBeNull();
  });

  it("of several is the last one, and comes from whoever led before all of them", () => {
    expect(newLeaderIn([leads(2, BEN, ANN), leads(3, CID, BEN)], after(1))).toEqual({ from: ANN.u, to: CID.u, by: BEN.u, seq: 3 });
  });

  it("whom the game chose comes after whoever led by what is kept, or after nobody one knows", () => {
    const chosen = leads(9, CID, null);
    expect(newLeaderIn([founds(1, ANN), chosen], after(5))).toMatchObject({ from: ANN.u, by: null });
    expect(newLeaderIn([founds(1, ANN), leads(4, BEN, ANN), says(5, "Ann"), chosen], after(5))).toMatchObject({ from: BEN.u });
    expect(newLeaderIn([says(5, "Ann"), chosen], after(5))).toMatchObject({ from: null, to: CID.u });
  });
});

describe("what is read together with the reader's own lines", () => {
  it("goes on over those that follow with a new leader among them, up to the first of somebody else", () => {
    const lines = [says(1, "Ann"), leads(2, BEN, ANN), says(3, "Ben"), says(4, "Cid"), says(5, "Ben")];
    expect(readWithOwn(lines, 1, BEN.u)).toBe(3);
    // Words of one's own alone are nothing to tell the server of.
    expect(readWithOwn(lines, 4, BEN.u)).toBe(4);
    expect(readWithOwn(lines, 1, CID.u)).toBe(1);
    expect(readWithOwn(lines, 5, BEN.u)).toBe(5);
    expect(readWithOwn(lines, 1, undefined)).toBe(1);
  });
});
