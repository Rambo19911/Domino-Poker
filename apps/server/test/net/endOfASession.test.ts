import { afterEach, beforeEach, expect, it } from "vitest";

import { DISPLAY_ID_PATTERN } from "../../src/identity/DisplayIdRegistry.js";
import type { DurableSessionStore } from "../../src/sessions/DurableSessionStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";
import { MpWorld, type MpClient } from "../update/mpWorld.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The table of sessions that all servers share: who keeps their number and token, and when both are free again. */
describeIfPostgres("the session of a guest, on PostgreSQL", () => {
  let schema: TestSchema;
  let sessions: PostgresStorage;
  let world: MpWorld;

  const welcome = (player: MpClient) => player.last("WELCOME")!;
  const kept = async (): Promise<string[]> => (await schema.sql.query<{ id: string }>("SELECT player_id AS id FROM player_sessions ORDER BY 1")).rows.map(({ id }) => id);
  const comesBack = (id: string, before: MpClient, to = world): Promise<MpClient> => to.connect(id, true, welcome(before).reconnectToken);
  /** So many days of the servers, each with its clean-up four times a day. */
  const days = async (count: number, servers = [world]): Promise<void> => {
    for (let quarter = 0; quarter < count * 4; quarter += 1) {
      for (const server of servers) server.timer.advance(DAY / 4);
      for (const server of servers) await server.gateway.endUnusedSessions();
    }
  };
  /** Guests of long ago, as their rows lie in the table: with the first numbers there are. */
  const formerGuests = (count: number, lastUsed: number) =>
    schema.sql.query(
      `INSERT INTO player_sessions (player_id, reconnect_token, display_id, created_at, updated_at)
       SELECT 'former-' || n, 'x', '#' || lpad(n::text, 5, '0'), 0, $2 FROM generate_series(0, $1::int - 1) n`,
      [count, lastUsed]
    );

  beforeEach(async () => {
    schema = await createTestSchema("end_of_a_session");
    sessions = await PostgresStorage.open(schema.url);
    world = new MpWorld({ sessions });
  });
  afterEach(async () => {
    await sessions.close();
    await schema.drop();
  });

  it("is there for thirty days after they went, and then ends; they are greeted as somebody new, without an error", async () => {
    const guest = await world.connect("guest", true);
    world.gateway.close(guest);
    await days(29);
    expect(await kept()).toEqual(["guest"]);
    await days(2);
    expect(await kept()).toEqual([]);

    const back = await comesBack("guest", guest);
    expect(back.all("ERROR")).toEqual([]);
    expect(welcome(back).reconnectToken).not.toBe(welcome(guest).reconnectToken);
    const { room } = await back.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    expect(room.hostDisplayId).toBe(welcome(back).displayId);
    world.gateway.close(back);
    expect(welcome(await comesBack("guest", back))).toMatchObject({ displayId: welcome(back).displayId, reconnectToken: welcome(back).reconnectToken });
  });

  it("gives its number to somebody else once it has ended", async () => {
    await formerGuests(100_000, world.timer.now());
    await days(31);
    expect(await kept()).toEqual([]);
    expect(welcome(await world.connect("guest", true)).displayId).toHaveLength("#00000".length);
  });

  it("stays as long as they are connected, whichever server cleans up, and while they are cut off from their room", async () => {
    const beside = new MpWorld({ sessions });
    const guest = await world.connect("guest", true);
    await days(45, [beside, world]);
    await guest.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    world.gateway.close(guest);
    for (const server of [beside, world]) await server.gateway.endUnusedSessions();
    const back = await comesBack("guest", guest);
    expect(welcome(back)).toMatchObject({ displayId: welcome(guest).displayId, reconnectToken: welcome(guest).reconnectToken });
    expect(back.last("ROOM_JOINED")?.room.hostDisplayId).toBe(welcome(guest).displayId);
  });

  it("stays when they come for a moment now and then", async () => {
    let guest = await world.connect("guest", true);
    const { displayId } = welcome(guest);
    for (let visit = 0; visit < 3; visit += 1) {
      world.gateway.close(guest);
      await days(28);
      guest = await comesBack("guest", guest);
      expect(welcome(guest).displayId).toBe(displayId);
    }
  });

  it("is written down again at most once a day, however often they come", async () => {
    const version = async (): Promise<unknown> => (await schema.sql.query("SELECT xmin::text FROM player_sessions")).rows;
    const guest = await world.connect("guest", true);
    const first = await version();
    for (let visit = 0; visit < 5; visit += 1) await comesBack("guest", guest);
    expect(await version()).toEqual(first);
    world.timer.advance(DAY);
    await comesBack("guest", guest);
    expect(await version()).not.toEqual(first);
  });

  it("does not end for a stranger who does not know its token, nor stay for one", async () => {
    const guest = await world.connect("guest", true);
    world.gateway.close(guest);
    await days(20);
    const stranger = { ...guest, id: "stranger", sent: [] as unknown[], send: (event: unknown) => void stranger.sent.push(event), close: () => undefined };
    world.gateway.open(stranger);
    world.gateway.message(stranger, JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: "guest", reconnectToken: "guessed" }));
    await expect.poll(() => stranger.sent).toMatchObject([{ type: "ERROR", code: "FORBIDDEN" }]);
    expect(await kept()).toEqual(["guest"]);
    await days(11);
    expect(await kept()).toEqual([]);
  });

  it("that ends in the very moment they come back is begun anew", async () => {
    const guest = await world.connect("guest", true);
    const endsThen: DurableSessionStore = Object.assign(Object.create(sessions) as PostgresStorage, {
      getSession: async (playerId: string) => {
        const found = await sessions.getSession(playerId);
        await sessions.deleteSession(playerId);
        return found;
      }
    });
    const beside = new MpWorld({ sessions: endsThen });
    beside.timer.advance(31 * DAY);
    const back = await comesBack("guest", guest, beside);
    expect(back.all("ERROR")).toEqual([]);
    expect(await sessions.getSession("guest")).toMatchObject({ displayId: welcome(back).displayId, reconnectToken: welcome(back).reconnectToken });
  });

  it("ends once with all the others, also when two servers clean up at once and again", async () => {
    await formerGuests(2_500, 0);
    const beside = new MpWorld({ sessions });
    for (const server of [world, beside]) server.timer.advance(31 * DAY);
    const guest = await world.connect("guest", true);
    for (let round = 0; round < 2; round += 1) {
      await Promise.all([world, beside].map((server) => server.gateway.endUnusedSessions()));
      expect(await kept()).toEqual(["guest"]);
    }
    expect(welcome(await comesBack("guest", guest)).displayId).toBe(welcome(guest).displayId);
  });

  it("stays when another server is just writing down that it is in use", async () => {
    await formerGuests(3, 0);
    world.timer.advance(31 * DAY);
    await schema.sql.query("BEGIN");
    await schema.sql.query("UPDATE player_sessions SET updated_at = $1 WHERE player_id = 'former-1'", [world.timer.now()]);
    const ended = world.gateway.endUnusedSessions();
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 1_000))]);
    await schema.sql.query("COMMIT");
    await ended;
    expect(await kept()).toEqual(["former-1"]);
  });

  it("has a longer number when all the short ones are taken, and they are greeted as quickly", async () => {
    await formerGuests(100_000, world.timer.now());
    const guest = await world.connect("guest", true);
    const { displayId } = welcome(guest);
    expect(displayId).toMatch(DISPLAY_ID_PATTERN);
    expect(displayId.length).toBeGreaterThan("#00000".length);
    const { room } = await guest.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    expect(room.seats[0]).toMatchObject({ kind: "human", displayId });
    const { room: full } = await guest.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    expect(new Set(full.seats.map((seat) => seat.displayId)).size).toBe(4);
  });
});
