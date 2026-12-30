import type { RoomView } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { MpClient, MpWorld } from "../update/mpWorld.js";

/** The page offers Start in the list of rooms where the host's name is the one it was told itself (`WELCOME`). */

const openPostgres = async () => {
  const schema = await createTestSchema("name_of_the_host");
  const sessions = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await sessions.close();
    await schema.drop();
  };
  return { sessions, drop };
};

describe.each([
  { name: "SQLite", open: async () => ({ sessions: undefined, drop: async () => undefined }), available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the host is named as they were told and as on their seat, on $name", ({ open, available }) => {
  describe.runIf(available)("in the room and in everybody's list", () => {
    let drop: () => Promise<void>;
    let world: MpWorld;
    let watcher: MpClient;

    const told = (player: MpClient): string => player.last("WELCOME")!.displayId;
    /** The browser `id` over a new connection, with the account of that name or as a guest. */
    const comesAs = async (id: string, account: string | undefined, before?: MpClient): Promise<MpClient> => {
      const client = new MpClient(`conn-${id}-${account ?? "guest"}`, world.gateway);
      world.gateway.open(client);
      const reconnectToken = before?.last("WELCOME")!.reconnectToken;
      await client.ask({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: id, reconnectToken, authToken: account }, "WELCOME");
      return client;
    };
    const fullRoom = async (host: MpClient): Promise<RoomView> => (await host.ask({ type: "CREATE_ROOM", fillWithBots: true }, "ROOM_CREATED")).room;
    const names = ({ hostDisplayId, seats }: RoomView): unknown[] => [hostDisplayId, seats.find(({ isHost }) => isHost)?.displayId];
    const listed = (to: MpClient): unknown[] => to.last("LOBBY_STATE")!.rooms.map(({ hostDisplayId }) => hostDisplayId);
    const expectNamed = (host: MpClient, room: RoomView): void => {
      expect(names(room)).toEqual([told(host), told(host)]);
      expect([listed(host), listed(watcher)]).toEqual([[told(host)], [told(host)]]);
    };

    beforeEach(async () => {
      const opened = await open();
      ({ drop } = opened);
      world = new MpWorld({ sessions: opened.sessions });
      watcher = await comesAs("watcher", undefined);
    });
    afterEach(() => drop());

    it("with an account, and without one", async () => {
      const ann = await comesAs("ann", "AnnaHost");
      expect(told(ann)).toBe("AnnaHost");
      expectNamed(ann, await fullRoom(ann));
      await ann.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
      const guest = await comesAs("guest", undefined);
      expect(told(guest)).toMatch(/^#\d+$/u);
      expectNamed(guest, await fullRoom(guest));
    });

    it("after they sign in, take another name and sign out, and may start all the while", async () => {
      let host = await comesAs("ann", undefined);
      await fullRoom(host);
      for (const account of ["AnnaHost", "AnnaNew", undefined]) {
        host = await comesAs("ann", account, host);
        expectNamed(host, host.last("ROOM_JOINED")!.room);
      }
      await host.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    });

    it("while they are away", async () => {
      const ann = await comesAs("ann", "AnnaHost");
      await fullRoom(ann);
      const ben = await comesAs("ben", "Ben");
      await ben.ask({ type: "JOIN_ROOM", roomId: ann.last("ROOM_CREATED")!.room.id }, "ROOM_JOINED");
      world.gateway.close(ann);
      expect(listed(watcher)).toEqual(["AnnaHost"]);
    });

    it("when the one before them has left", async () => {
      const guest = await comesAs("guest", undefined);
      const { id: roomId } = await fullRoom(guest);
      const ben = await comesAs("ben", "Ben");
      await ben.ask({ type: "JOIN_ROOM", roomId }, "ROOM_JOINED");
      await guest.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
      await expect.poll(() => listed(watcher)).toEqual(["Ben"]);
      expectNamed(ben, ben.sent.flatMap((event) => (event.type === "ROOM_JOINED" || event.type === "ROOM_VIEW" ? [event.room] : [])).at(-1)!);
    });

    it("but only the seat may start: the same account in another browser has the name and no room", async () => {
      const ann = await comesAs("ann", "AnnaHost");
      await fullRoom(ann);
      const elsewhere = await comesAs("ann-elsewhere", "AnnaHost");
      expect(await elsewhere.ask({ type: "START_GAME" }, "ERROR")).toMatchObject({ code: "FORBIDDEN" });
      await ann.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    });
  });
});
