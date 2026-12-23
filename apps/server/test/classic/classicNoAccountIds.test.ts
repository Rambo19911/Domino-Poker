import { randomUUID } from "node:crypto";

import { publicAvatarKey } from "@domino-poker/shared";
import { expect, it, vi } from "vitest";

import { publicKeyOf } from "../cup/keys.js";
import { expectNoAccountIds, framesTo } from "../noAccountIds.js";
import { openPurses } from "../reactions/purses.js";
import { ClassicWorld } from "./classicWorld.js";

// Plays a whole game: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000 });

/** Classic Domino's room list, rooms, table and chat, played through the real gateway. */

it("nobody at a Classic room, looking at it or in its lobby is sent an account id; a person's seat has their key, a guest's and a bot's have none", async () => {
  const ids = Array.from({ length: 5 }, () => randomUUID());
  const [ann, ben, , , eve] = ids as [string, string, string, string, string];
  const world = new ClassicWorld({
    tables: "live",
    purse: await openPurses(ids),
    usernames: new Map(ids.map((id, index) => [id, `Player ${index}`])),
    avatars: new Map(ids.map((id) => [id, publicAvatarKey(publicKeyOf(id), "custom", 5)]))
  });
  const [host, friend, , leaver, spectator] = (await world.connectAll(ids)) as [Awaited<ReturnType<typeof world.connect>>, ...Awaited<ReturnType<typeof world.connectAll>>];
  const guest = await world.connect(undefined);
  const lobby = await world.connect(undefined);
  const stranger = await world.connect(eve);
  for (const listener of [lobby, stranger]) listener.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
  const roomId = await world.roomOf(host, 0);
  friend!.sit(roomId, 1);
  guest.sit(roomId, 2);
  leaver!.sit(roomId, 3);
  spectator!.view(roomId);
  await world.settle();
  host.chat(roomId, "good luck");
  spectator!.chat(roomId, "have fun");
  await world.advance(5_000);

  const keyAt = (frame: typeof host, seat: number): unknown => {
    const shown = frame.room()!.room.seats[seat]!;
    return shown.kind === "human" ? shown.publicKey : shown.kind;
  };
  for (const client of [host, guest, spectator!]) {
    expect([0, 1, 2].map((seat) => keyAt(client, seat))).toEqual([publicKeyOf(ann), publicKeyOf(ben), null]);
  }
  await world.runUntil(() => host.table() !== undefined);
  host.react(roomId, "🙂");
  guest.react(roomId, "😎");
  host.give(roomId, 1, 1);
  await vi.waitFor(() => expect(spectator!.gifts()).toEqual(["0>1 gift.espresso"]));
  expect(guest.room()!.room.seats[1]).toMatchObject({ publicKey: publicKeyOf(ben), gift: { giftId: "gift.espresso", count: 1 } });
  leaver!.leave(roomId);
  await world.settle();
  expect(keyAt(spectator!, 3)).toBe("leaverBot");
  await world.playOut(roomId, [host, friend!, guest], () => host.table()?.table.phase.kind === "matchOver");

  const listed = lobby.lists().flatMap((list) => list.rooms);
  expect(listed.some((room) => room.owner.publicKey === publicKeyOf(ann) && room.seats[1]!.kind === "human" && room.seats[1]!.publicKey === publicKeyOf(ben))).toBe(true);
  for (const client of [host, spectator!]) expect(client.reactions()).toEqual(["0 🙂", "2 😎"]);
  expect(host.lines().map((line) => line.text)).toEqual(["good luck", "have fun"]);
  expect(host.lines().map((line) => line.author.publicKey)).toEqual([publicKeyOf(ann), publicKeyOf(eve)]);
  expectNoAccountIds(
    [host, friend!, guest, leaver!, spectator!, lobby, stranger].flatMap((client) => framesTo(client.id, client.frames)),
    ids
  );
});
