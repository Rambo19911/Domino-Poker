import { botLoadout, classic, publicAvatarKey } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { roomView, roomSummary, listOrder, seatOfPlayer, type LiveRoom, type Profiles } from "../../src/classic/classicView.js";
import type { Room } from "../../src/classic/room.js";
import { ANNA, BEN, CARL, FEE, GUEST, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";
import { publicKeyOf } from "../cup/keys.js";

/** What the seated, the viewers and the lobby are shown of a room: checked against the wire's own schema. */

const PROFILES: Profiles = new Map([
  [OWNER.id, { name: "Olga", avatar: "avatar-02", publicKey: publicKeyOf("olga") }],
  [ANNA.id, { name: "Anna", avatar: publicAvatarKey(publicKeyOf("anna"), "custom", 3), publicKey: publicKeyOf("anna") }],
  [BEN.id, { name: "Ben", avatar: "avatar-05", publicKey: publicKeyOf("ben") }],
  [CARL.id, { name: "Carl", avatar: "avatar-07", publicKey: publicKeyOf("carl") }],
  [GUEST.id, { name: "#40213", avatar: null, publicKey: null }]
]);

function live(room: Room): LiveRoom {
  if (room.state === "CLOSED") throw new Error("a closed room has no view");
  return room;
}

function view(room: Room) {
  const shown = roomView(live(room), PROFILES);
  expect(classic.classicServerMessageSchema.parse({ type: "CLASSIC_ROOM", serverNow: 0, room: shown, you: null })).toEqual({
    type: "CLASSIC_ROOM",
    serverNow: 0,
    room: shown,
    you: null
  });
  return shown;
}

/** A bot of the test's room at a seat, dressed for the middle tier as every room's bot is. */
const botAt = (seat: 0 | 1 | 2 | 3, kind: "bot" | "leaverBot" = "bot") => ({ kind, loadout: botLoadout(ROOM_ID, seat, "middle") });

const olga = { kind: "human", name: "Olga", avatar: "avatar-02", publicKey: publicKeyOf("olga"), pending: false, away: false };
const anna = { kind: "human", name: "Anna", avatar: publicAvatarKey(publicKeyOf("anna"), "custom", 3), publicKey: publicKeyOf("anna"), pending: false, away: false };

describe("a room as its seated and viewers see it", () => {
  it("WAITING: who sits where, whose fee is still being taken, and when the room expires", () => {
    const scene = Scene.waiting().sit(ANNA, 1).addBot(2);

    expect(view(scene.room)).toEqual({
      id: ROOM_ID,
      state: "WAITING",
      target: 100,
      entryFee: FEE,
      ownerSeat: 0,
      seats: [olga, { ...anna, pending: true }, botAt(2), { kind: "free" }],
      expiresAt: T0 + 3_600_000
    });
  });

  it("while the owner is away before a match, says until when the room waits for them", () => {
    const scene = Scene.waiting().after(500).disconnect(OWNER);

    expect(view(scene.room)).toMatchObject({ state: "WAITING", ownerAwayUntil: T0 + 500 + 10_000 });
  });

  it("COUNTDOWN and REMATCH: when the match starts", () => {
    expect(view(Scene.countdown().room)).toMatchObject({ state: "COUNTDOWN", startsAt: T0 + 10_000 });
    const rematch = Scene.rematch();
    expect(view(rematch.room)).toMatchObject({ state: "REMATCH", startsAt: rematch.now + 20_000 });
  });

  it("PLAYING: the bank, who is away on autopilot, and the bot that plays for a leaver", () => {
    const scene = Scene.playing().disconnect(ANNA).leave(BEN);

    const shown = view(scene.room);

    expect(shown).toMatchObject({ state: "PLAYING", pot: 4 * FEE, ownerSeat: 0 });
    expect(shown.seats).toEqual([olga, { ...anna, away: true }, botAt(2, "leaverBot"), { kind: "human", name: "Carl", avatar: "avatar-07", publicKey: publicKeyOf("carl"), pending: false, away: false }]);
    expect(shown).not.toHaveProperty("startsAt");
  });

  it("PLAYING after the owner left: no owner seat", () => {
    expect(view(Scene.playing().leave(OWNER).room).ownerSeat).toBeNull();
  });

  it("RESULT: when the owner's time to choose runs out", () => {
    const scene = Scene.result();
    expect(view(scene.room)).toMatchObject({ state: "RESULT", decideBy: scene.now + 30_000 });
  });

  it("RESULT of a match for coins: what each seat was paid and what nobody was; before it, and in a free room, no payout", () => {
    expect(view(Scene.result().room).payout).toEqual({ shares: [140, 60, 0, 0], burned: 0 });
    const alone = Scene.waiting().addBot(1).addBot(2).addBot(3).after(10_000).timer().end([1, 0, 2, 3]);
    expect(view(alone.room).payout).toEqual({ shares: [15, 0, 0, 0], burned: 35 });
    expect(view(Scene.result(0).room)).not.toHaveProperty("payout");
    expect(view(Scene.playing().room)).not.toHaveProperty("payout");
  });

  it("the last result of a match its owner left (J14): a result with no owner's seat and no owner to wait for, the bot still on the seat it played, what it paid, and when the room closes", () => {
    const scene = Scene.lastResult();

    expect(view(scene.room)).toEqual({
      id: ROOM_ID,
      state: "RESULT",
      target: 100,
      entryFee: FEE,
      ownerSeat: null,
      seats: [botAt(0, "leaverBot"), anna, { kind: "human", name: "Ben", avatar: "avatar-05", publicKey: publicKeyOf("ben"), pending: false, away: false }, { kind: "human", name: "Carl", avatar: "avatar-07", publicKey: publicKeyOf("carl"), pending: false, away: false }],
      decideBy: scene.now + 30_000,
      payout: { shares: [0, 140, 60, 0], burned: 0 }
    });
    expect(view(Scene.lastResult(0).room)).not.toHaveProperty("payout");
  });

  it("a guest is shown by their generated name and no avatar; a person never shown is nameless rather than missing", () => {
    const scene = Scene.waiting(0).sit(GUEST, 3).sit({ id: "stranger", registered: true }, 2);
    const shown = view(scene.room);
    expect(shown.seats[3]).toEqual({ kind: "human", name: "#40213", avatar: null, publicKey: null, pending: false, away: false });
    expect(shown.seats[2]).toEqual({ kind: "human", name: "", avatar: null, publicKey: null, pending: false, away: false });
  });

  it("shows what a person and a bot wear to the room, and leaves it out of the list, which goes to everyone in the lobby", () => {
    const loadout = { frame: "frame.gold-casino" };
    const dressed: Profiles = new Map([[OWNER.id, { name: "Olga", avatar: "avatar-02", publicKey: publicKeyOf("olga"), loadout }]]);
    const room = live(Scene.waiting().addBot(1).room);

    expect(roomView(room, dressed).seats.slice(0, 2)).toEqual([{ ...olga, loadout }, botAt(1)]);
    const listed = roomSummary(room, dressed);
    expect(listed).toMatchObject({ owner: { name: "Olga" }, seats: [olga, { kind: "bot" }, {}, {}] });
    expect(JSON.stringify(listed)).not.toContain("loadout");
  });

  it("dresses the bot of a leaver as any other, and the same through the whole of the match", () => {
    const waiting = Scene.waiting().addBot(1).addBot(2).addBot(3);
    const before = view(waiting.room).seats.slice(1);
    expect(before).toEqual([botAt(1), botAt(2), botAt(3)]);
    expect(view(waiting.after(10_000).timer().room).seats.slice(1)).toEqual(before);
    expect(view(Scene.playing().leave(BEN).room).seats[2]).toEqual(botAt(2, "leaverBot"));
  });

  it("tells each receiver their own seat, or none", () => {
    const scene = Scene.waiting().sit(ANNA, 2);
    expect(seatOfPlayer(live(scene.room), OWNER.id)).toBe(0);
    expect(seatOfPlayer(live(scene.room), ANNA.id)).toBe(2);
    expect(seatOfPlayer(live(scene.room), BEN.id)).toBeNull();
    expect(seatOfPlayer(live(Scene.playing().leave(BEN).room), BEN.id)).toBeNull();
  });
});

describe("the room list", () => {
  it("shows each room by its owner, its stakes and its four seats", () => {
    const scene = Scene.waiting().sit(ANNA, 1);

    expect(roomSummary(live(scene.room), PROFILES)).toEqual({
      id: ROOM_ID,
      owner: { name: "Olga", avatar: "avatar-02", publicKey: publicKeyOf("olga") },
      target: 100,
      entryFee: FEE,
      state: "WAITING",
      seats: view(scene.room).seats
    });
  });

  it("names the game of an All Fives room, in the list and in the room; a Classic room names none, as before there were two", () => {
    const { room } = Scene.waiting();
    const fives = live({ ...room, rules: "fives" });

    expect(view(fives)).toEqual({ ...view(room), rules: "fives" });
    expect(roomSummary(fives, PROFILES)).toEqual({ ...roomSummary(live(room), PROFILES), rules: "fives" });
    expect(Object.keys(view(room))).not.toContain("rules");
    expect(Object.keys(roomSummary(live(room), PROFILES))).not.toContain("rules");
  });

  it("lists a room showing its last result as a result, still by the owner who made it", () => {
    const scene = Scene.lastResult();

    const listed = roomSummary(live(scene.room), PROFILES);

    expect(listed).toMatchObject({ owner: { name: "Olga", avatar: "avatar-02" }, state: "RESULT", seats: [{ kind: "leaverBot" }, ...view(scene.room).seats.slice(1)] });
    expect(classic.classicServerMessageSchema.safeParse({ type: "CLASSIC_ROOMS", serverNow: 0, rooms: [listed] }).success).toBe(true);
  });

  it("puts rooms with a free seat first, then the rest; newest first within each", () => {
    const waiting = { room: live(Scene.waiting().room), createdAt: 1 };
    const fullWaiting = { room: live(Scene.waiting().sit(ANNA, 1).sit(BEN, 2).sit(CARL, 3).room), createdAt: 5 };
    const playing = { room: live(Scene.playing().room), createdAt: 3 };
    const newerWaiting = { room: live(Scene.waiting().room), createdAt: 2 };

    const order = [waiting, fullWaiting, playing, newerWaiting].sort(listOrder);

    expect(order).toEqual([newerWaiting, waiting, fullWaiting, playing]);
  });
});
