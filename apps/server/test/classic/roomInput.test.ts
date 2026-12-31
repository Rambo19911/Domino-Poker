import { describe, expect, it } from "vitest";

import { parseNewRoom, parseRoomEvent } from "../../src/classic/roomInput.js";

/** The boundary: outside data becomes a `NewRoom` or a `RoomEvent` once, or is refused. */

const OWNER = { id: "u-1", registered: true };

describe("parseNewRoom", () => {
  it("takes a registered owner, a target on the wheel and a whole fee from 0", () => {
    expect(parseNewRoom({ id: "r-1", rules: "fives", owner: OWNER, target: 150, fee: 0 })).toEqual({ ok: true, value: { id: "r-1", rules: "fives", owner: OWNER, target: 150, fee: 0 } });
    expect(parseNewRoom({ id: "r-1", rules: "classic", owner: OWNER, target: 50, fee: 1_000_000_000 })).toMatchObject({ ok: true });
    expect(parseNewRoom({ id: "r-1", rules: "classic", owner: OWNER, target: 300, fee: 7 })).toMatchObject({ ok: true });
  });

  it("J20: a guest cannot create a room", () => {
    expect(parseNewRoom({ id: "r-1", rules: "classic", owner: { id: "g-1", registered: false }, target: 100, fee: 0 })).toEqual({ ok: false, error: "guests_cannot_create" });
  });

  it.each([
    ["a target below the wheel", { target: 0 }],
    ["a target above the wheel", { target: 350 }],
    ["a target between the wheel's steps", { target: 120 }],
    ["a fraction of a coin", { fee: 2.5 }],
    ["a negative fee", { fee: -1 }],
    ["a fee above the sanity bound", { fee: 1_000_000_001 }],
    ["an empty room id", { id: "" }],
    ["a game not known", { rules: "muggins" }],
    ["no game", { rules: undefined }],
    ["an empty owner id", { owner: { id: "", registered: true } }]
  ])("refuses %s", (_name, patch) => {
    expect(parseNewRoom({ id: "r-1", rules: "classic", owner: OWNER, target: 100, fee: 10, ...patch })).toEqual({ ok: false, error: "invalid" });
  });
});

describe("parseRoomEvent", () => {
  it("takes every event in its shape", () => {
    const events = [
      { type: "COMMAND", player: OWNER, command: { type: "SIT", seat: 3 } },
      { type: "COMMAND", player: OWNER, command: { type: "ADD_BOT", seat: 0 } },
      { type: "COMMAND", player: OWNER, command: { type: "REMOVE_BOT", seat: 1 } },
      { type: "COMMAND", player: { id: "g", registered: false }, command: { type: "LEAVE" } },
      { type: "COMMAND", player: OWNER, command: { type: "PLAY_AGAIN" } },
      { type: "DISCONNECT", playerId: "u-1" },
      { type: "RECONNECT", playerId: "u-1" },
      { type: "ENTRY_SETTLED", entryId: "r-1:e0:s0", ok: false },
      { type: "TIMER" },
      { type: "MATCH_ENDED", matchId: "r-1:m1", standings: [3, 1, 0, 2], deleted: ["u-1"] },
      { type: "CLOSE", reason: "maintenance" },
      { type: "CLOSE", reason: "admin" }
    ];
    for (const event of events) {
      expect(parseRoomEvent(event)).toEqual({ ok: true, value: event });
    }
  });

  it.each([
    ["a seat outside 0–3", { type: "COMMAND", player: OWNER, command: { type: "SIT", seat: 4 } }],
    ["a seat that is not whole", { type: "COMMAND", player: OWNER, command: { type: "SIT", seat: 0.5 } }],
    ["an unknown command", { type: "COMMAND", player: OWNER, command: { type: "START" } }],
    ["an unknown event", { type: "PASS" }],
    ["standings with a seat twice", { type: "MATCH_ENDED", matchId: "m", standings: [0, 0, 1, 2], deleted: [] }],
    ["standings with three seats", { type: "MATCH_ENDED", matchId: "m", standings: [0, 1, 2], deleted: [] }],
    ["a close for a reason only the room may have", { type: "CLOSE", reason: "owner_left" }],
    ["an empty entry id", { type: "ENTRY_SETTLED", entryId: "", ok: true }],
    ["no event at all", null]
  ])("refuses %s", (_name, input) => {
    expect(parseRoomEvent(input)).toEqual({ ok: false, error: "invalid" });
  });
});
