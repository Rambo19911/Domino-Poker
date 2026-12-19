import type { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupFormat } from "../../lib/cup/format";
import { parseCupFrame } from "../../lib/cup/live/frames";
import { EMPTY_LIVE, receive, type LiveState } from "../../lib/cup/live/liveState";
import { liveCupView } from "../../lib/cup/live/liveView";
import { cupModel, type CupModel } from "../../lib/cup/model";
import { ownTable } from "../../lib/cup/ownTable";
import { cupTexts } from "../../lib/cup/texts";
import { withTableAction, youBar } from "../../lib/cup/youBar";

import heats from "./live/frames-heats.json";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");

// cup_p1 at table 9 of the heats of a field of 101, seat 1, the autopilot playing
// for it, 17th in the runners-up race: as the server sent it.
function held(): LiveState {
  let state = EMPTY_LIVE;
  for (const frame of heats) {
    const parsed = parseCupFrame(frame);
    if (parsed !== null) state = receive(state, parsed, 1_000).state;
  }
  return state;
}

function modelOf(state: LiveState): CupModel {
  const view = liveCupView(state, true, 1_000);
  if (view === null) throw new Error("the frames tell no cup");
  return cupModel(view, state.summary?.data.played ?? null);
}

/** The state with table 9 changed. */
function atTable(state: LiveState, change: (table: cup.LiveTable) => cup.LiveTable): LiveState {
  const stage = state.stages[0]!;
  const tables = stage.data!.tables.map((table) => (table.no === 9 ? change(table) : table));
  return { ...state, stages: { ...state.stages, 0: { ...stage, data: { ...stage.data!, tables } } } };
}

const doneWith = (fate: cup.Fate) => (table: cup.LiveTable): cup.LiveTable => ({
  ...table,
  st: "done",
  r: 7,
  s: [table.s[0], { p: (table.s[1] as { p: number }).p, pts: 85, pl: 2, f: fate }, table.s[2], table.s[3]]
});

describe("the viewer's own table, from the live topics", () => {
  it("is the table of the account's seat, with the stage's own rounds", () => {
    const state = held();
    expect(ownTable(modelOf(state), state)).toEqual({
      tableNo: 9,
      state: "play",
      round: 1,
      rounds: 7,
      startsAt: state.summary!.data.played!.stages[0]!.startsAt,
      points: 0,
      fate: null,
      autopilot: true,
      race: { place: 17, lucky: 6, live: 26 },
      next: expect.objectContaining({ name: "roundOf", players: 32 })
    });
  });

  it("is none for one who does not play, or while the stage's tables are not held", () => {
    const state = held();
    expect(ownTable(modelOf(state), { ...state, stages: {} })).toBeNull();
    expect(ownTable(modelOf(state), { ...state, me: { ...state.me!, data: { ...state.me!.data, seat: null } } })).toBeNull();
  });

  it("is none once the account's entry is no longer playing, though the seat is still told", () => {
    const state = held();
    const model = modelOf(state);
    expect(ownTable({ ...model, player: { code: "eliminated", stage: model.stages[0]!.stage } }, state)).toBeNull();
  });

  it("is none for a stage or a seat that is not this cup's or not a person's", () => {
    const state = held();
    const model = modelOf(state);
    const stage = state.stages[0]!;
    expect(ownTable(model, { ...state, stages: { 0: { ...stage, data: { ...stage.data!, cupId: "cup-2026-W52" } } } })).toBeNull();
    expect(ownTable(model, atTable(state, (table) => ({ ...table, s: [table.s[0], { p: null, pts: 0 }, table.s[2], table.s[3]] })))).toBeNull();
  });

  it("tells no place in the race from another cup's race, nor without a place of its own", () => {
    const state = held();
    const model = modelOf(state);
    const race = state.race!;
    expect(ownTable(model, { ...state, race: { ...race, data: { ...race.data!, cupId: "cup-2026-W52" } } })?.race).toBeNull();
    const me = state.me!;
    expect(ownTable(model, { ...state, me: { ...me, data: { ...me.data, seat: { ...me.data.seat!, race: null } } } })?.race).toBeNull();
  });
});

describe("the bar at the viewer's own table", () => {
  it("while it plays: the round of the stage's rounds, and that the autopilot plays the seat", () => {
    const state = held();
    const model = modelOf(state);
    expect(youBar(model, t, f, ownTable(model, state))).toMatchObject({
      tone: "good",
      title: "Your match is on",
      line: "Heats, table 9: round 1 of 7. The autopilot plays your seat until you are back.",
      fact: { label: "Table", value: "9" }
    });
  });

  it("before play starts: the table is ready, and play starts at the stage's start", () => {
    const state = atTable(held(), (table) => ({ ...table, st: "wait" }));
    const model = modelOf(state);
    expect(youBar(model, t, f, ownTable(model, state))).toMatchObject({
      line: "Heats, table 9. Your table is ready.",
      countdown: { until: state.summary!.data.played!.stages[0]!.startsAt, label: "Play starts in" }
    });
  });

  it("once it is done and the viewer goes through: the next stage", () => {
    const state = atTable(held(), doneWith("through"));
    const model = modelOf(state);
    expect(youBar(model, t, f, ownTable(model, state))).toMatchObject({
      tone: "good",
      title: "You're through",
      line: "Next: Round of 32. Your table opens by itself once every table of this stage is done."
    });
  });

  it("once it is done and the viewer is in the race: the place, and that it can change while tables play", () => {
    const state = atTable(held(), doneWith("race"));
    const model = modelOf(state);
    expect(youBar(model, t, f, ownTable(model, state))).toMatchObject({
      title: "You're in the runners-up race",
      line: "You're 17th: the first 6 go through. Tables of the heats are still playing, so places can change."
    });
  });

  it("once the heats' last table is done, the race's places are final: no word of change", () => {
    const state = atTable(held(), doneWith("race"));
    const race = state.race!;
    const over = { ...state, race: { ...race, data: { ...race.data!, tablesDone: race.data!.tables } } };
    const model = modelOf(over);
    expect(youBar(model, t, f, ownTable(model, over)).line).toBe("You're 17th: the first 6 go through.");
  });

  it("says that only the first goes through when the race lets one through, and counts them when it lets more", () => {
    const state = atTable(held(), doneWith("race"));
    const model = modelOf(state);
    const table = ownTable(model, state)!;
    const lineWith = (lucky: number) => youBar(model, t, f, { ...table, race: { place: 2, lucky, live: 0 } }).line;
    expect(lineWith(1)).toBe("You're 2nd: only the first goes through.");
    expect(lineWith(3)).toBe("You're 2nd: the first 3 go through.");
  });

  it("tells where the viewer goes only once the table is done", () => {
    const state = atTable(held(), (table) => ({ ...doneWith("through")(table), st: "play" }));
    const model = modelOf(state);
    expect(youBar(model, t, f, ownTable(model, state)).title).toBe("Your match is on");
  });
  it("once it is done and the viewer is out: out, without waiting for the stage's end", () => {
    const state = atTable(held(), doneWith("out"));
    const model = modelOf(state);
    expect(youBar(model, t, f, ownTable(model, state))).toMatchObject({
      tone: "out",
      title: "You're out of this week's challenge",
      line: "Thanks for playing. You can follow the rest of the challenge here."
    });
  });

  it("on a phone the table's number says it plays; once the table is done a word says where the viewer stands", () => {
    const shortOf = (state: LiveState): string | null => {
      const model = modelOf(state);
      return youBar(model, t, f, ownTable(model, state)).short;
    };
    expect(shortOf(held())).toBeNull();
    expect(shortOf(atTable(held(), (table) => ({ ...table, st: "wait" })))).toBeNull();
    expect(shortOf(atTable(held(), doneWith("through")))).toBe("Through");
    expect(shortOf(atTable(held(), doneWith("race")))).toBe("Runners-up race");
    expect(shortOf(atTable(held(), doneWith("out")))).toBe("Out");
  });

  it("says what it said before when it knows no table", () => {
    const state = held();
    const model = modelOf(state);
    expect(youBar(model, t, f, null)).toEqual(youBar(model, t, f));
    expect(youBar(model, t, f).line).toBe("Heats, table 9. Table winners advance, plus the 6 best runners-up. 3 bots fill the empty seats.");
  });
});

describe("the way to the viewer's own table from the bar", () => {
  it("is the bar's one action while the table is live here and not shown", () => {
    const state = held();
    const model = modelOf(state);
    const bar = youBar(model, t, f, ownTable(model, state));
    expect(withTableAction(bar, true, t)).toEqual({ ...bar, action: { kind: "table", label: "Go to my table", quiet: false } });
    expect(withTableAction(bar, false, t)).toBe(bar);
  });
});
