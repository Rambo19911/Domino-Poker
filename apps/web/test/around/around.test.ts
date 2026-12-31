import type { cup, league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { aroundCup, aroundLeague } from "../../lib/around/around";
import { EMPTY_LIVE, receive, type LiveState } from "../../lib/cup/live/liveState";
import { parseCupFrame } from "../../lib/cup/live/frames";
import { playedFrames } from "../cup/played";
import { viewOf } from "../cup/views";
import { groupOf, NOT_DRAWN, personRow } from "../league/answers";
import { keyOf } from "../publicKey";

const BEST: readonly cup.BestPlayer[] = [["Nora", 0.5], ["Otis", 0.5], ["Pips", 2]].map(([n, lost]) => ({ u: keyOf(String(n)), n: String(n), a: "avatar-05", lost: Number(lost) }));
const AT = { cupId: viewOf().cup.id, stage: 0 };

/** What the page holds once the server has told of a cup with so many players; `waiting`: tables that have not begun. */
function liveOf(field: number, done: number, { waiting = 0, best }: { readonly waiting?: number; readonly best?: readonly cup.BestPlayer[] } = {}): LiveState {
  return playedFrames({ field, drawn: 1, done }, viewOf({ state: "running" }).cup).reduce<LiveState>((state, frame) => {
    const data = structuredClone(frame.data) as { played?: object; tables?: { st: string }[] } | null;
    if (frame.topic === "summary" && best !== undefined) Object.assign(data!.played!, { best });
    if (frame.topic === "stage:0") data!.tables!.slice(done, done + waiting).forEach((table) => (table.st = "wait"));
    return receive(state, parseCupFrame({ ...frame, data })!, 0).state;
  }, EMPTY_LIVE);
}
const numbers = (around: { readonly counts: readonly { readonly is: string; readonly count: number }[] | null } | null) => around?.counts?.map(({ is, count }) => [is, count]);

describe("around a table of the cup", () => {
  it("are the tables of its stage: those that play, are done and wait", () => {
    expect(numbers(aroundCup(liveOf(160, 9, { waiting: 4 }), AT))).toEqual([["play", 27], ["done", 9], ["wait", 4]]);
    expect(numbers(aroundCup(liveOf(8, 0), AT))).toEqual([["play", 2], ["done", 0], ["wait", 0]]);
  });

  it("is no other table where the stage has one", () => {
    expect(aroundCup(liveOf(4, 0), AT)).toEqual({ counts: null, best: [] });
  });

  it("has who gave away the least with the longest bar, and says no number of it", () => {
    const { best } = aroundCup(liveOf(160, 0, { best: BEST }), AT)!;
    expect(best).toEqual([
      { key: keyOf("Nora"), name: "Nora", avatar: "avatar-05", length: 1 },
      { key: keyOf("Otis"), name: "Otis", avatar: "avatar-05", length: 1 },
      { key: keyOf("Pips"), name: "Pips", avatar: "avatar-05", length: 0.5 }
    ]);
  });

  it("is not known before the stage has been told, nor from another cup", () => {
    expect(aroundCup(EMPTY_LIVE, AT)).toBeNull();
    expect(aroundCup(liveOf(160, 0), { ...AT, stage: 1 })).toBeNull();
    expect(aroundCup(liveOf(160, 0), { ...AT, cupId: "cup-2027-W01" })).toBeNull();
  });

  it("names nobody of another cup than the table's", () => {
    const live = liveOf(160, 0, { best: BEST });
    const { summary } = live;
    const other = { ...live, summary: { ...summary!, data: { ...summary!.data, played: { ...summary!.data.played!, cupId: "cup-2027-W01" } } } };
    expect(aroundCup(other, AT)!.best).toEqual([]);
  });
});

describe("around the league's table", () => {
  const group = (...rows: league.LeagueRow[]): league.LeagueGroupTable => ({ ...NOT_DRAWN, rows });
  const me = personRow("Marta", 3, 300, { isMe: true, today: { state: "notPlayed" } });

  it("are the others of the group: how many have played today, and how many not", () => {
    // Every seventh of the 23 has not; neither has Marta, who is not counted, nor are the bots.
    expect(numbers(aroundLeague(groupOf(23)))).toEqual([["played", 19], ["notPlayed", 3]]);
  });

  it("are the first three people of the week, no bot among them", () => {
    expect(aroundLeague(groupOf(23))!.best.map(({ name, points, length }) => [name, points, length])).toEqual([
      ["NoraBlanc", 521, 1],
      ["Long_Name_Of_20_Char", 505, 505 / 521],
      ["TileWhisperer", 489, 489 / 521]
    ]);
  });

  it("stay as they were up to yesterday when the server tells what today has brought", () => {
    const before = group(personRow("Ann", 1, 320), personRow("Bob", 2, 310), me);
    const counted = (points: number): league.LeagueRow["today"] => ({ state: "counted", points });
    const after = group(personRow("Marta", 1, 460, { isMe: true, today: counted(160) }), personRow("Bob", 2, 450, { today: counted(140) }), personRow("Ann", 3, 320, { today: { state: "counting" } }));
    const names = (table: league.LeagueGroupTable) => aroundLeague(table)!.best.map(({ name, points }) => [name, points]);
    expect(names(before)).toEqual([["Ann", 320], ["Bob", 310], ["Marta", 300]]);
    expect(names(after)).toEqual(names(before));
    expect(numbers(aroundLeague(after))).toEqual([["played", 2], ["notPlayed", 0]]);
  });

  it("names nobody on the first day of a week, when nobody has points", () => {
    expect(aroundLeague(group(personRow("Ann", 1, 0), { ...me, points: 0 }))!.best).toEqual([]);
  });

  it("counts nobody where the player is alone, and is not known before the group is drawn", () => {
    expect(aroundLeague(group(me))!.counts).toBeNull();
    expect(aroundLeague(NOT_DRAWN)).toBeNull();
  });
});
