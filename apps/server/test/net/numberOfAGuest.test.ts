import type { RoomView } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { displayIdCandidates } from "../../src/identity/DisplayIdRegistry.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import type { MatchStartedRecord } from "../../src/storage/StoragePort.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { MpWorld, type MpClient, type MpWorldOptions } from "../update/mpWorld.js";

/** Two browsers whose number would be the same: whoever comes second has to get another. */
const [FIRST, SECOND] = twoWithOneNumber();

function twoWithOneNumber(): readonly [string, string] {
  const seen = new Map<string, string>();
  for (let nth = 0; ; nth += 1) {
    const id = `guest-${nth}`;
    const number = displayIdCandidates(id)[0]!;
    const before = seen.get(number);
    if (before !== undefined) return [before, id];
    seen.set(number, id);
  }
}

const openPostgres = async () => {
  const schema = await createTestSchema("number_of_a_guest");
  const sessions = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await sessions.close();
    await schema.drop();
  };
  return { sessions, drop };
};

/** With SQLite the numbers are in the server's memory; with PostgreSQL in a table that all servers share. */
describe.each([
  { name: "SQLite", open: async () => ({ sessions: undefined, drop: async () => undefined }), available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("a guest whose first number is another's, on $name", ({ name, open, available }) => {
  describe.runIf(available)("sits under the number they were told", () => {
    let sessions: PostgresStorage | undefined;
    let drop: () => Promise<void>;
    let world: MpWorld;

    const server = (options: MpWorldOptions = {}): MpWorld => new MpWorld({ ...options, sessions });
    const told = (player: MpClient): string => player.last("WELCOME")!.displayId;
    /** What the page looks for to know its seat, and whether it is the host's. */
    const people = ({ seats }: RoomView): string[] => seats.flatMap(({ kind, displayId, isHost }) => (kind === "human" ? [`${displayId}${isHost ? " host" : ""}`] : []));
    const opensRoom = async (player: MpClient): Promise<RoomView> => (await player.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED")).room;
    const leaves = (player: MpClient) => player.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    const comesBack = (to: MpWorld, id: string, before: MpClient): Promise<MpClient> => to.connect(id, true, before.last("WELCOME")!.reconnectToken);

    beforeEach(async () => {
      ({ sessions, drop } = await open());
      world = server();
    });
    afterEach(() => drop());

    it("as the host, and in the list of rooms", async () => {
      const first = await world.connect(FIRST, true);
      const second = await world.connect(SECOND, true);
      expect(told(second)).not.toBe(told(first));
      const room = await opensRoom(second);
      expect(people(room)).toEqual([`${told(second)} host`]);
      expect(room.hostDisplayId).toBe(told(second));
      expect(first.last("LOBBY_STATE")?.rooms.map(({ hostDisplayId }) => hostDisplayId)).toEqual([told(second)]);
    });

    it("in every room they sit in, whoever has left one before", async () => {
      const first = await world.connect(FIRST, true);
      await opensRoom(first);
      await leaves(first);
      const second = await world.connect(SECOND, true);
      expect(told(second)).not.toBe(told(first));
      expect(people(await opensRoom(second))).toEqual([`${told(second)} host`]);
      await leaves(second);
      const room = await opensRoom(first);
      const { room: both } = await second.ask({ type: "JOIN_ROOM", roomId: room.id }, "ROOM_JOINED");
      expect(people(both)).toEqual([`${told(first)} host`, told(second)]);
    });

    it("after a match they left", async () => {
      world.gateway.close(await world.connect(FIRST, true));
      const second = await world.connect(SECOND, true);
      await world.match([await world.connect("host", true), second]);
      await leaves(second);
      expect(people(await opensRoom(second))).toEqual([`${told(second)} host`]);
    });

    it("while they are away, and as they come back to their seat", async () => {
      const first = await world.connect(FIRST, true);
      const second = await world.connect(SECOND, true);
      await opensRoom(second);
      const { room } = await second.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
      const friend = await world.connect("friend", true);
      await friend.ask({ type: "JOIN_ROOM", roomId: room.id }, "ROOM_JOINED");
      world.gateway.close(second);
      expect(first.last("LOBBY_STATE")?.rooms.map(({ hostDisplayId }) => hostDisplayId)).toEqual([told(second)]);
      await leaves(friend);
      const back = await comesBack(world, SECOND, second);
      expect(told(back)).toBe(told(second));
      expect(people(back.last("ROOM_JOINED")!.room)).toEqual([`${told(second)} host`]);
    });

    it("when their connection went while the server still made sure of the room", async () => {
      let ownsIt: () => void = () => undefined;
      let lease: Promise<void> | undefined;
      const matches: MatchStartedRecord[] = [];
      world = server({
        rooms: { onMatchStarted: (match) => matches.push(match) },
        router: { roomOwnership: { ensureOwner: () => lease, release: () => undefined } }
      });
      world.gateway.close(await world.connect(FIRST, true));
      const host = await world.connect("host", true);
      const second = await world.connect(SECOND, true);
      const room = await opensRoom(host);
      lease = new Promise((resolve) => (ownsIt = resolve));
      second.say({ type: "JOIN_ROOM", roomId: room.id });
      world.gateway.close(second);
      ownsIt();
      await expect.poll(() => people(host.last("ROOM_JOINED")?.room ?? room)).toHaveLength(2);
      lease = undefined;
      const back = await comesBack(world, SECOND, second);
      expect(people(back.last("ROOM_JOINED")!.room)).toEqual([`${told(host)} host`, told(back)]);

      await leaves(host);
      await back.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
      expect(back.last("ROOM_JOINED")!.room.hostDisplayId).toBe(told(back));
      await back.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
      expect(matches[0]?.players.find(({ kind }) => kind === "human")?.displayId).toBe(told(back));
    });

    it("but under their name once they have signed in", async () => {
      await world.connect(FIRST, true);
      const second = await world.connect(SECOND);
      expect(told(second)).toBe(SECOND);
      expect(people(await opensRoom(second))).toEqual([`${SECOND} host`]);
    });

    // Two servers share PostgreSQL only; a skipped test of SQLite would be one that no run ever executes.
    if (name === "PostgreSQL") it("on a server started anew and on one beside it, without the other guest there", async () => {
      await world.connect(FIRST, true);
      let second = await world.connect(SECOND, true);
      const number = told(second);
      for (const next of [server(), server()]) {
        second = await comesBack(next, SECOND, second);
        expect(told(second)).toBe(number);
        expect(people(await opensRoom(second))).toEqual([`${number} host`]);
      }
    });
  });
});
