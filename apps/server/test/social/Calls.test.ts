import { FRIENDS_CONFIG, social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Calls } from "../../src/social/Calls.js";
import type { FriendPerson } from "../../src/storage/FriendStore.js";
import { publicKeyOf } from "../cup/keys.js";
import { expectNoAccountIds } from "../noAccountIds.js";
import { MpClient, MpWorld } from "../update/mpWorld.js";

/** Calls to a table of Domino Poker: the real rooms, and what the pages of who is called hear. Whether the two are friends is asked before. */

const LOOK_MS = 2_000;
const AGAIN_MS = FRIENDS_CONFIG.callSeconds * 1_000;
const PEOPLE = ["ann", "ben", "cid"] as const;
type Name = (typeof PEOPLE)[number];
const personOf = (name: Name): FriendPerson => ({ userId: name, publicKey: publicKeyOf(name), name, avatar: "avatar-01" });

let world: MpWorld;
let calls: Calls;
let mayStart: boolean;
/** Who has a page on the social line. */
let here: Set<string>;
let heard: { readonly to: string; readonly message: social.ServerMessage }[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  world = new MpWorld();
  mayStart = true;
  here = new Set(PEOPLE);
  heard = [];
  calls = new Calls({
    poker: world.rooms,
    sessions: world.gateway,
    hub: { hears: (userId) => here.has(userId), toUser: (to, message) => void (here.has(to) && heard.push({ to, message })) },
    mayStartGame: () => mayStart,
    clock: world.timer.now
  });
});

afterEach(async () => {
  await calls.stop();
  vi.useRealTimers();
  for (const { message } of heard) expect(social.readServerMessage(message)).toEqual(message);
  if (heard.length > 0) expectNoAccountIds(heard.map(({ to, message }) => ({ what: `${message.type} to ${to}`, text: JSON.stringify(message).replaceAll(/"name":"\w+"/gu, "") })), PEOPLE);
});

/** A message a line, since it was last asked. */
const news = (): string[] =>
  heard.splice(0).map(({ to, message }) => {
    if (message.type !== "SOCIAL_CALL") return message.type;
    return `${to}: ${message.player.name} ${message.over ? "no more" : "calls"} to ${message.code}`;
  });
const look = (): Promise<unknown> => vi.advanceTimersByTimeAsync(LOOK_MS);
const call = (who: Name, to: Name, roomId: string) => calls.call(personOf(who), personOf(to), roomId);

/** A room that `host` has made and waits in. */
async function roomOf(host: MpClient, visibility: "public" | "private" = "private") {
  return (await host.ask({ type: "CREATE_ROOM", visibility }, "ROOM_CREATED")).room;
}

describe("a call to a table", () => {
  it.each(["public", "private"] as const)("of a %s room that waits brings its code to who is called, and to nobody else", async (visibility) => {
    const { id, code } = await roomOf(await world.connect("ann"), visibility);
    expect(call("ann", "ben", id)).toBe("called");
    expect(heard).toEqual([{ to: "ben", message: { type: "SOCIAL_CALL", player: { u: publicKeyOf("ann"), name: "ann", avatar: "avatar-01" }, code, over: false } }]);
  });

  it("comes from who sits there alone: not from who looks on, sits elsewhere, or names a room that is not", async () => {
    const [ann, cid] = [await world.connect("ann"), await world.connect("cid")];
    const { id } = await roomOf(ann, "public");
    await cid.ask({ type: "VIEW_ROOM", roomId: id }, "ROOM_VIEW");
    expect(call("cid", "ben", id)).toBe("table_gone");
    await roomOf(cid);
    expect([call("cid", "ben", id), call("ann", "ben", "no-such-room")]).toEqual(["table_gone", "table_gone"]);
    expect(news()).toEqual([]);
  });

  it("may come from everybody who sits there, and a bot's seat is one to be called to", async () => {
    const [ann, cid] = [await world.connect("ann"), await world.connect("cid")];
    const id = await world.room([ann, cid]);
    const { code } = world.rooms.findRoom(id);
    expect([call("ann", "ben", id), call("cid", "ben", id)]).toEqual(["called", "called"]);
    expect(news()).toEqual([`ben: ann calls to ${code}`, `ben: cid calls to ${code}`]);
  });

  it("is refused where no seat is left, once the match is on, and while an update comes", async () => {
    const [ann, ...guests] = [await world.connect("ann"), await world.connect("g1", true), await world.connect("g2", true), await world.connect("g3", true)];
    const full = await world.room([ann, ...guests]);
    expect(call("ann", "ben", full)).toBe("table_gone");
    await ann.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    expect(call("ann", "ben", full)).toBe("table_gone");

    const { id } = await roomOf(await world.connect("cid"));
    mayStart = false;
    expect(call("cid", "ben", id)).toBe("later");
    expect(news()).toEqual([]);
  });

  it("says so when no page hears it, and is not counted then", async () => {
    const { id, code } = await roomOf(await world.connect("ann"));
    here.delete("ben");
    expect(call("ann", "ben", id)).toBe("offline");
    here.add("ben");
    expect(call("ann", "ben", id)).toBe("called");
    expect(news()).toEqual([`ben: ann calls to ${code}`]);
  });

  it("reaches the same friend once in 30 s: again to the same table it is answered alike, to another it waits", async () => {
    const ann = await world.connect("ann");
    const { id, code } = await roomOf(ann);
    expect([call("ann", "ben", id), call("ann", "ben", id), call("ann", "cid", id)]).toEqual(["called", "called", "called"]);
    expect(news()).toEqual([`ben: ann calls to ${code}`, `cid: ann calls to ${code}`]);
    world.timer.advance(AGAIN_MS - 1);
    expect([call("ann", "ben", id), news()]).toEqual(["called", []]);
    world.timer.advance(1);
    expect([call("ann", "ben", id), news()]).toEqual(["called", [`ben: ann calls to ${code}`]]);

    await ann.ask({ type: "DELETE_ROOM" }, "ROOM_LEFT");
    await look();
    const second = await roomOf(ann);
    expect(news()).toEqual([`ben: ann no more to ${code}`, `cid: ann no more to ${code}`]);
    expect([call("ann", "ben", second.id), news()]).toEqual(["too_soon", []]);
    world.timer.advance(AGAIN_MS);
    expect([call("ann", "ben", second.id), news()]).toEqual(["called", [`ben: ann calls to ${second.code}`]]);
  });
});

describe("a call is over, and is told so once", () => {
  /** ann waits in a private room and has called ben. */
  async function called() {
    const ann = await world.connect("ann");
    const { id, code } = await roomOf(ann);
    expect(call("ann", "ben", id)).toBe("called");
    expect(news()).toEqual([`ben: ann calls to ${code}`]);
    await look();
    expect(news()).toEqual([]);
    return { ann, id, code, gone: [`ben: ann no more to ${code}`] };
  }
  const expectOver = async (gone: readonly string[]): Promise<void> => {
    await look();
    expect(news()).toEqual(gone);
    world.timer.advance(AGAIN_MS);
    await look();
    expect(news()).toEqual([]);
  };

  it("not by itself, however long the room waits", async () => {
    const { ann, gone } = await called();
    world.timer.advance(AGAIN_MS * 3);
    await look();
    expect(news()).toEqual([]);
    await ann.ask({ type: "DELETE_ROOM" }, "ROOM_LEFT");
    await look();
    expect(news()).toEqual(gone);
  });

  it("when the match begins", async () => {
    const { ann, gone } = await called();
    await ann.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    await look();
    expect(news()).toEqual([]);
    await ann.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    await expectOver(gone);
  });

  it("when who called has left, and somebody else keeps the room", async () => {
    const { ann, id, code, gone } = await called();
    const cid = await world.connect("cid");
    await cid.ask({ type: "JOIN_ROOM", roomId: id, code }, "ROOM_JOINED");
    await ann.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    expect(world.rooms.findRoom(id).status).toBe("WAITING");
    await expectOver(gone);
  });

  it("when the room is closed", async () => {
    const { ann, gone } = await called();
    await ann.ask({ type: "DELETE_ROOM" }, "ROOM_LEFT");
    await expectOver(gone);
  });

  it("when who is called sits there: their other pages hear it too", async () => {
    const { id, code, gone } = await called();
    await (await world.connect("ben")).ask({ type: "JOIN_ROOM", roomId: id, code }, "ROOM_JOINED");
    await expectOver(gone);
  });

  it("when people have every seat; and once one is free again, the friend is called anew", async () => {
    const { id, code, gone } = await called();
    for (const guest of ["g1", "g2"]) await (await world.connect(guest, true)).ask({ type: "JOIN_ROOM", roomId: id, code }, "ROOM_JOINED");
    await look();
    expect(news()).toEqual([]);
    const last = await world.connect("g3", true);
    await last.ask({ type: "JOIN_ROOM", roomId: id, code }, "ROOM_JOINED");
    await look();
    expect(news()).toEqual(gone);
    await last.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    expect([call("ann", "ben", id), news()]).toEqual(["too_soon", []]);
    world.timer.advance(AGAIN_MS);
    expect([call("ann", "ben", id), news()]).toEqual(["called", [`ben: ann calls to ${code}`]]);
  });

  it("when an update comes", async () => {
    const { gone } = await called();
    mayStart = false;
    await expectOver(gone);
  });
});
