import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { CupLive } from "../../../lib/cup/live/cupLive";
import { fakeConnection } from "../../live/fakeServer";

import afterCup from "./frames-after-cup.json";

type Json = Record<string, unknown>;

function recorded(type: string, topic?: string): Json {
  const found = afterCup.find((frame) => (frame as Json).type === type && (topic === undefined || (frame as Json).topic === topic));
  if (found === undefined) throw new Error(`no ${type} ${topic ?? ""} was recorded`);
  return structuredClone(found) as Json;
}

function world() {
  const server = fakeConnection();
  let timers: (() => void)[] = [];
  const live = new CupLive(server.connection, {
    now: () => 1_000,
    setTimeoutFn: (run) => {
      timers.push(run);
    }
  });
  const runLiveTimers = (): void => {
    const due = timers;
    timers = [];
    due.forEach((run) => run());
  };
  return { ...server, live, runLiveTimers };
}

const TOPICS: cup.LiveTopic[] = ["summary", "race", "me", "stage:0"];

describe("the cup's live topics over the app's connection", () => {
  it("asks for its topics once the server welcomes the socket, and holds what comes", () => {
    const { connection, live, last } = world();
    connection.hold("cup");
    live.follow(TOPICS);
    expect(last().cupSent()).toEqual([]);

    last().up();
    expect(last().cupSent()).toEqual([{ type: "CUP_SUBSCRIBE", topics: TOPICS }]);

    last().emit(recorded("CUP_SNAPSHOT", "summary"));
    last().emit(recorded("CUP_SNAPSHOT", "stage:0"));
    expect(live.getSnapshot().link).toBe("open");
    expect(live.getSnapshot().state.summary?.data.played?.cupId).toBe("cup-2026-W52");
    expect(live.getSnapshot().state.stages[0]?.data?.tables).toHaveLength(3);
  });

  it("after a drop, asks again with the versions it holds, so only what it missed comes back", () => {
    const { connection, live, last, runTimers } = world();
    connection.hold("cup");
    live.follow(TOPICS);
    last().up();
    const summary = recorded("CUP_SNAPSHOT", "summary");
    const stage = recorded("CUP_SNAPSHOT", "stage:0");
    last().emit(summary);
    last().emit(stage);

    last().handlers.onClose(1006);
    expect(live.getSnapshot().link).toBe("lost");
    runTimers();
    last().up();

    expect(last().cupSent()).toEqual([
      { type: "CUP_SUBSCRIBE", topics: TOPICS, have: { summary: summary.v, "stage:0": stage.v } }
    ]);
    expect(live.getSnapshot().state.summary?.v).toBe(summary.v);
  });

  it("asks for a topic whole when a delta does not fit what it holds", () => {
    const { connection, live, last } = world();
    connection.hold("cup");
    live.follow(TOPICS);
    last().up();
    const summary = recorded("CUP_SNAPSHOT", "summary");
    const race = recorded("CUP_SNAPSHOT", "race");
    last().emit(summary);
    last().emit(race);

    last().emit({ type: "CUP_DELTA", topic: "summary", v: (summary.v as number) + 5, from: (summary.v as number) + 3, ops: [] });

    expect(last().cupSent().slice(1)).toEqual([
      { type: "CUP_SUBSCRIBE", topics: ["race", "me", "stage:0"], have: { race: race.v } },
      { type: "CUP_SUBSCRIBE", topics: TOPICS, have: { race: race.v } }
    ]);
  });

  it("follows a new list of topics and lets go of the stage it no longer shows", () => {
    const { connection, live, last } = world();
    connection.hold("cup");
    live.follow(TOPICS);
    last().up();
    last().emit(recorded("CUP_SNAPSHOT", "stage:0"));

    live.follow(["summary", "race", "me", "stage:1"]);
    live.follow(["race", "summary", "stage:1", "me"]);

    expect(live.getSnapshot().state.stages).toEqual({});
    expect(last().cupSent().slice(1)).toEqual([{ type: "CUP_SUBSCRIBE", topics: ["summary", "race", "me", "stage:1"] }]);
  });

  it("sends a rate-limited subscription again a moment later", () => {
    const { connection, live, last, runLiveTimers: runTimers } = world();
    connection.hold("cup");
    live.follow(["summary"]);
    last().up();

    last().emit({ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_RATE_LIMITED" });
    last().emit({ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_RATE_LIMITED" });
    runTimers();

    expect(last().cupSent()).toEqual([
      { type: "CUP_SUBSCRIBE", topics: ["summary"] },
      { type: "CUP_SUBSCRIBE", topics: ["summary"] }
    ]);
  });

  it("answers a list request with the server's page, its refusal, or offline when the socket goes", async () => {
    const { connection, live, last } = world();
    expect(await live.champions()).toEqual({ ok: false, code: "offline" });
    connection.hold("cup");
    last().up();

    const players = live.players({ q: "cup", filter: "out" });
    const asked = last().cupSent().at(-1)!;
    expect(asked).toMatchObject({ type: "CUP_PLAYERS", q: "cup", filter: "out" });
    last().emit({ ...recorded("CUP_PLAYERS_PAGE"), requestId: asked.requestId });
    const page = await players;
    expect(page.ok && page.value.rows.map((row) => row.n)).toContain("cup_p1");

    const champions = live.champions();
    last().emit({ type: "CUP_LIVE_ERROR", requestId: last().cupSent().at(-1)!.requestId, code: "CUP_LIVE_UNAVAILABLE" });
    expect(await champions).toEqual({ ok: false, code: "CUP_LIVE_UNAVAILABLE" });

    const lost = live.champions();
    last().handlers.onClose(1006);
    expect(await lost).toEqual({ ok: false, code: "offline" });
  });

  it("hands the frames of a cup table to the table's listeners, checked, and sends to the table", () => {
    const { connection, live, last } = world();
    connection.hold("cup");
    last().up();
    const heard: unknown[] = [];
    const stop = live.table.subscribe((message) => heard.push(message));

    last().emit({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" });
    last().emit({ type: "CUP_TABLE_REPLY", requestId: 5 });
    stop();
    last().emit({ type: "CUP_TABLE_REPLY", requestId: "r2", ok: false, code: "CUP_TABLE_BAD_REQUEST" });

    expect(heard).toEqual([{ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" }]);
    expect(live.table.send({ type: "CUP_TABLE_UNWATCH", requestId: "u1" })).toBe(true);
    expect(last().cupSent().at(-1)).toEqual({ type: "CUP_TABLE_UNWATCH", requestId: "u1" });
  });

  it("forgets the account's own topic when the account changes", () => {
    const { connection, live, last } = world();
    connection.hold("cup");
    live.follow(TOPICS);
    last().up();
    last().emit(recorded("CUP_SNAPSHOT", "me"));
    expect(live.getSnapshot().state.me).not.toBeNull();

    live.forgetMe();

    expect(live.getSnapshot().state.me).toBeNull();
  });
});
