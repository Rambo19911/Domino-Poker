import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { INVITE_GRACE_MS } from "../../src/config.js";
import { DEFAULT_ROOM_TTL_MS } from "../../src/rooms/LobbyManager.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { MpWorld, type MpClient } from "../update/mpWorld.js";

const PEOPLE = ["host", "friend", "third", "fourth"] as const;
type Person = (typeof PEOPLE)[number];

const openPostgres = async () => {
  const schema = await createTestSchema("numbers_of_bots");
  const sessions = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await sessions.close();
    await schema.drop();
  };
  return { sessions, drop };
};

/** There are 100 000 numbers for everybody on the server: a bot that keeps its own takes it from somebody who comes later. */
describe.each([
  { name: "SQLite", open: async () => ({ sessions: undefined, drop: async () => undefined }), available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the numbers of the bots beside host and friend, on $name", ({ open, available }) => {
  describe.runIf(available)("are free again", () => {
    let drop: () => Promise<void>;
    let world: MpWorld;
    let people: Record<Person, MpClient>;

    beforeEach(async () => {
      const opened = await open();
      drop = opened.drop;
      world = new MpWorld({ sessions: opened.sessions });
      const [host, friend, third, fourth] = await Promise.all(PEOPLE.map((name) => world.connect(name, true)));
      people = { host: host!, friend: friend!, third: third!, fourth: fourth! };
    });
    afterEach(() => drop());

    const takenByBots = (): number => world.displayIds.size() - PEOPLE.filter((name) => world.displayIds.has(name)).length;
    const leaves = (...names: Person[]) => Promise.all(names.map((name) => people[name].ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT")));
    const passes = (ms: number): void => {
      world.timer.advance(ms);
      world.gateway.sweepExpiredRooms();
    };
    const goAway = (ms: number): void => {
      for (const name of ["host", "friend"] as const) world.gateway.close(people[name]);
      passes(ms);
    };

    it.each<{ how: string; end: (roomId: string) => unknown }>([
      { how: "everybody has left it", end: () => leaves("host", "friend") },
      { how: "the host has deleted it", end: () => people.host.ask({ type: "DELETE_ROOM" }, "ROOM_LEFT") },
      { how: "its hour is over", end: () => passes(DEFAULT_ROOM_TTL_MS) },
      { how: "nobody has come back to it", end: () => goAway(INVITE_GRACE_MS) },
      { how: "the server stops", end: () => world.rooms.cancelAllRooms() },
      {
        how: "people sit where they sat",
        end: async (roomId) => {
          for (const name of ["third", "fourth"] as const) await people[name].ask({ type: "JOIN_ROOM", roomId }, "ROOM_JOINED");
        }
      }
    ])("when a room waits and $how", async ({ end }) => {
      const roomId = await world.room([people.host, people.friend]);
      expect(takenByBots()).toBe(2);
      await end(roomId);
      expect(takenByBots()).toBe(0);
    });

    it.each<{ how: string; end: (roomId: string) => unknown }>([
      { how: "it is played to its end", end: (roomId) => world.timer.runUntil(() => !world.rooms.isOpen(roomId)) },
      { how: "everybody has left it", end: () => leaves("host") },
      { how: "nobody has come back to it", end: () => goAway(60_000) },
      { how: "the server stops", end: () => world.rooms.cancelAllRooms() }
    ])("when a match is on, a bot plays for the friend who left, and $how", async ({ end }) => {
      const roomId = await world.match([people.host, people.friend]);
      await leaves("friend");
      expect(takenByBots()).toBe(3);
      await end(roomId);
      expect(takenByBots()).toBe(0);
    });

    it("but not the one that a person has from their session by then", async () => {
      const roomId = await world.room([people.host]);
      const [, bot] = world.rooms.findRoom(roomId).seats;
      world.displayIds.tell("third", bot!.displayId!);
      await leaves("host");
      passes(0);
      passes(0);
      expect(world.displayIds.get("third")).toBe(bot!.displayId);
      expect(world.displayIds.assign(bot!.playerId!)).not.toBe(bot!.displayId);
    });
  });
});
