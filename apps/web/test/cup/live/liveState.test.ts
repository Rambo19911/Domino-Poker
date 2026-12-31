import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { parseCupFrame, type CupFrame } from "../../../lib/cup/live/frames";
import { EMPTY_LIVE, keepOnly, receive, versions, type LiveState } from "../../../lib/cup/live/liveState";
import { liveCupView } from "../../../lib/cup/live/liveView";

import afterCup from "./frames-after-cup.json";
import guestFrames from "./frames-guest.json";
import heats from "./frames-heats.json";

// Frames recorded from the Docker game server (slice 5a) for a signed-in account
// and a guest, the morning after a cup of nine was paid.

type Json = Record<string, unknown>;

function recorded(frames: readonly unknown[], type: string, topic?: string): Json {
  const found = frames.find((frame) => (frame as Json).type === type && (topic === undefined || (frame as Json).topic === topic));
  if (found === undefined) throw new Error(`no ${type} ${topic ?? ""} was recorded`);
  return structuredClone(found) as Json;
}

function parsed(json: unknown): CupFrame {
  const frame = parseCupFrame(json);
  if (frame === null) throw new Error(`the frame was refused: ${JSON.stringify(json).slice(0, 120)}`);
  return frame;
}

/** The state after every snapshot the signed-in connection was sent. */
function heldAll(): LiveState {
  let state = EMPTY_LIVE;
  for (const topic of ["summary", "race", "me", "stage:0"]) {
    state = receive(state, parsed(recorded(afterCup, "CUP_SNAPSHOT", topic)), 1_000).state;
  }
  return state;
}

/** A delta as the server makes it: `diff` of the topic before and after, from the version held. */
function deltaOf(topic: cup.SharedTopic, before: unknown, after: unknown, from: number, v: number): CupFrame {
  return parsed({ type: "CUP_DELTA", topic, v, from, ops: cup.diff(before, after) });
}

describe("who plays best", () => {
  const best = (lost: number): cup.BestPlayer[] => [{ u: "k1" as cup.BestPlayer["u"], n: "Ann", a: "avatar-01", lost }, { u: "k2" as cup.BestPlayer["u"], n: "Ben", a: "avatar-02", patron: true, lost: 1.5 }];

  it("is held with the cup that is played: not there at first, then as it comes, changes and goes", () => {
    let state = heldAll();
    expect(state.summary!.data.played).not.toHaveProperty("best");
    const told = (list: cup.BestPlayer[] | undefined): unknown => {
      const { v, data } = state.summary!;
      const { best: _before, ...played } = data.played!;
      const after = { ...data, played: { ...played, ...(list === undefined ? {} : { best: list }) } };
      const received = receive(state, deltaOf("summary", data, after, v, v + 1), 2_000);
      expect(received.resync).toBeNull();
      state = received.state;
      return state.summary!.data.played!.best;
    };
    expect(told(best(0.4))).toEqual(best(0.4));
    expect(told(best(0.3))).toEqual(best(0.3));
    expect(told(undefined)).toBeUndefined();
  });
});

describe("reading the cup's live frames", () => {
  it("takes every frame the server sent, and the lists with their rows", () => {
    for (const frame of afterCup) {
      expect(parseCupFrame(frame), JSON.stringify(frame).slice(0, 60)).not.toBeNull();
    }
    const players = parsed(recorded(afterCup, "CUP_PLAYERS_PAGE"));
    expect(players).toMatchObject({ kind: "players", requestId: "players-1", next: null });
    expect(players.kind === "players" && players.rows.map((row) => row.n)).toContain("cup_owner");
    expect(parsed(recorded(guestFrames, "CUP_LIVE_ERROR"))).toEqual({ kind: "error", requestId: null, code: "CUP_LIVE_SIGN_IN_REQUIRED" });
  });

  it("refuses a table whose seat points past the stage's players, and a topic it does not know", () => {
    const stage = recorded(afterCup, "CUP_SNAPSHOT", "stage:0");
    const data = stage.data as { players: unknown[]; tables: { s: { p: number | null }[] }[] };
    data.tables[0]!.s[0]!.p = data.players.length;
    expect(parseCupFrame(stage)).toBeNull();

    expect(parseCupFrame({ ...recorded(afterCup, "CUP_SNAPSHOT", "race"), topic: "stage:16" })).toBeNull();
    expect(parseCupFrame({ ...recorded(afterCup, "CUP_SNAPSHOT", "race"), topic: "races" })).toBeNull();
  });

  it("refuses what the screens could not draw: each field checked where the frame comes in", () => {
    /** A recorded frame with the value at `path` changed. */
    const corrupt = (frames: readonly unknown[], type: string, topic: string | undefined, path: readonly (string | number)[], change: (old: unknown) => unknown) => {
      const frame = recorded(frames, type, topic);
      let at: unknown = frame;
      for (const key of path.slice(0, -1)) at = (at as Record<string | number, unknown>)[key];
      const last = path.at(-1)!;
      const parent = at as Record<string | number, unknown>;
      parent[last] = change(parent[last]);
      return frame;
    };
    const refused = [
      { type: "CUP_DELTA", topic: "me", v: 2, from: 1, ops: [] },
      { ...recorded(afterCup, "CUP_SNAPSHOT", "stage:0"), topic: "stage:16" },
      corrupt(afterCup, "CUP_SNAPSHOT", "stage:0", ["data", "tables", 0, "s"], (seats) => (seats as unknown[]).slice(0, 3)),
      corrupt(afterCup, "CUP_SNAPSHOT", "stage:0", ["data", "tables", 0, "s", 0, "f"], () => "maybe"),
      corrupt(afterCup, "CUP_SNAPSHOT", "stage:0", ["data", "tables", 0, "st"], () => "sleeping"),
      corrupt(afterCup, "CUP_SNAPSHOT", "summary", ["data", "played", "stages", 0, "state"], () => "paused"),
      corrupt(afterCup, "CUP_SNAPSHOT", "summary", ["data", "played"], () => ({ cupId: 7 })),
      corrupt(afterCup, "CUP_SNAPSHOT", "summary", ["data", "played", "best"], () => null),
      corrupt(afterCup, "CUP_SNAPSHOT", "summary", ["data", "played", "best"], () => [{ u: "k", n: "Ann", a: "avatar-01" }]),
      corrupt(afterCup, "CUP_SNAPSHOT", "summary", ["data", "played", "best"], () => [{ u: "k", n: 7, a: "avatar-01", lost: 0.4 }]),
      corrupt(heats, "CUP_SNAPSHOT", "me", ["data", "seat", "race"], () => "17"),
      corrupt(afterCup, "CUP_PLAYERS_PAGE", undefined, ["rows", 0, "state"], () => "lost"),
      corrupt(afterCup, "CUP_CHAMPIONS_LIST", undefined, ["rows", 0, "prize"], () => "lots")
    ];
    for (const frame of refused) {
      expect(parseCupFrame(frame), JSON.stringify(frame).slice(0, 90)).toBeNull();
    }
  });

  it("reads a table's frame as the table's, for the table screen to come", () => {
    expect(parseCupFrame({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" })).toEqual({
      kind: "table",
      message: { type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    });
    expect(parseCupFrame({ type: "CUP_SOMETHING_NEW" })).toBeNull();
  });
});

describe("holding the cup's live topics", () => {
  it("holds each snapshot with its version, and counts the server's clock from the latest", () => {
    const state = heldAll();
    const summary = recorded(afterCup, "CUP_SNAPSHOT", "summary");

    expect(state.summary?.v).toBe(summary.v);
    expect(state.summary?.data.played?.stages.map((stage) => stage.rounds)).toEqual([7, 6]);
    expect(state.race?.data?.lucky).toBe(1);
    expect(state.me?.data.account.balance).toBe(60_000);
    expect(state.stages[0]?.data?.tables).toHaveLength(3);
    expect(state.offset).toBe((recorded(afterCup, "CUP_SNAPSHOT", "stage:0").now as number) - 1_000);
    expect(versions(state)).toEqual({
      summary: summary.v,
      race: recorded(afterCup, "CUP_SNAPSHOT", "race").v,
      "stage:0": recorded(afterCup, "CUP_SNAPSHOT", "stage:0").v
    });
  });

  it("applies a delta made from the version it holds, and leaves what did not change the same object", () => {
    const state = heldAll();
    const before = state.stages[0]!;
    const after = { ...before.data!, tables: before.data!.tables.map((table, index) => (index === 1 ? { ...table, w: 4 } : table)) };

    const next = receive(state, deltaOf("stage:0", before.data, after, before.v, before.v + 10), 2_000);

    expect(next.resync).toBeNull();
    expect(next.state.stages[0]?.v).toBe(before.v + 10);
    expect(next.state.stages[0]?.data?.tables[1]?.w).toBe(4);
    expect(next.state.stages[0]?.data?.tables[0]).toBe(before.data!.tables[0]);
    expect(next.state.stages[0]?.data?.players).toBe(before.data!.players);
    expect(next.state.summary).toBe(state.summary);
  });

  it("does not apply a delta made from a version it does not hold: it asks for the topic again", () => {
    const state = heldAll();
    const before = state.summary!;
    const after = { ...before.data, played: { ...before.data.played!, stillIn: 3 } };

    const next = receive(state, deltaOf("summary", before.data, after, before.v - 1, before.v + 1), 2_000);

    expect(next.resync).toBe("summary");
    expect(next.state).toBe(state);
  });

  it("asks again for a topic a delta would leave undrawable, and keeps what it had", () => {
    const state = heldAll();
    const race = state.race!;
    const broken = parsed({ type: "CUP_DELTA", topic: "race", v: race.v + 1, from: race.v, ops: [{ p: ["rows", 0, "pts"], v: "many" }] });

    const next = receive(state, broken, 2_000);

    expect(next.resync).toBe("race");
    expect(next.state.race).toBe(race);
  });

  it("ignores a delta of a topic it does not hold", () => {
    const state = heldAll();
    const next = receive(state, parsed({ type: "CUP_DELTA", topic: "stage:1", v: 9, from: 8, ops: [] }), 2_000);
    expect(next).toEqual({ state, resync: null });
  });

  it("is a guest's when the server will not send `me`, and an account's again once it does", () => {
    const state = heldAll();
    const guest = receive(state, parsed(recorded(guestFrames, "CUP_LIVE_ERROR")), 2_000).state;
    expect(guest.guest).toBe(true);
    expect(guest.me).toBeNull();

    const back = receive(guest, parsed(recorded(afterCup, "CUP_SNAPSHOT", "me")), 3_000).state;
    expect(back.guest).toBe(false);
    expect(back.me?.data.account.balance).toBe(60_000);
  });

  it("lets go of what is no longer followed", () => {
    const kept = keepOnly(heldAll(), ["summary", "me"]);
    expect(kept.stages).toEqual({});
    expect(kept.race).toBeNull();
    expect(kept.summary).not.toBeNull();
    expect(kept.me).not.toBeNull();

    const raceOnly = keepOnly(heldAll(), ["race"]);
    expect(raceOnly.race).not.toBeNull();
    expect(raceOnly.summary).toBeNull();
    expect(raceOnly.me).toBeNull();
  });
});

describe("the cup as GET /cup/current would tell it, from the topics", () => {
  it("on the server's clock, with the last cup and the account's part", () => {
    const state = heldAll();
    const view = liveCupView(state, true, 5_000);
    expect(view?.now).toBe(5_000 + state.offset!);
    expect(view?.last).toEqual(state.summary!.data.last);
    expect(view?.me).toEqual(state.me!.data.account);
  });
});
