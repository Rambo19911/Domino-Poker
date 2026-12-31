import type { RoomView, ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GatewayExtension } from "../../src/net/GatewayExtension.js";
import type { DurableSessionStore } from "../../src/sessions/DurableSessionStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { publicKeyOf } from "../cup/keys.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { FakeDurableSessionStore } from "../sessions/fakeSessionTable.js";
import { MpClient, MpWorld } from "../update/mpWorld.js";

/** What the server gives somebody whose connection is lost while others wait for them. */
const GRACE_MS = 60_000;

/** What a HELLO asks the database. */
type Question = "session" | "account" | "ban";

interface Asked {
  answer(): void;
  fail(): void;
}

/** The database answers at once, until the test holds a question: then the test says when, and whether. */
class Answers {
  readonly held = new Set<Question>();
  private readonly waiting: Asked[] = [];

  async to(question: Question): Promise<void> {
    if (!this.held.has(question)) return;
    await new Promise<void>((resolve, reject) => {
      this.waiting.push({ answer: resolve, fail: () => reject(new Error("the database is gone")) });
    });
  }

  /** The next question that is held. */
  async next(): Promise<Asked> {
    await vi.waitFor(() => expect(this.waiting).not.toHaveLength(0), { interval: 1 });
    return this.waiting.shift()!;
  }
}

const openPostgres = async () => {
  const schema = await createTestSchema("closed_while_greeted");
  const table = await PostgresStorage.open(schema.url);
  return { table, drop: async () => (await table.close(), schema.drop()) };
};
const drop = async (): Promise<void> => undefined;

/** `table`, whose answer to who a player was before waits for the test. */
const heldBy = (answers: Answers, table: DurableSessionStore): DurableSessionStore => ({
  getSession: async (playerId) => (await answers.to("session"), table.getSession(playerId)),
  createSessionIfAbsent: (record) => table.createSessionIfAbsent(record),
  deleteSession: (playerId) => table.deleteSession(playerId),
  noteSessionsUsed: (playerIds, now) => table.noteSessionsUsed(playerIds, now),
  deleteSessionsUnusedSince: (lastUsed, limit) => table.deleteSessionsUnusedSince(lastUsed, limit)
});

/** A page that an extension can speak to. */
class Page extends MpClient {
  sendSerialized(payload: string): void {
    this.sent.push(JSON.parse(payload) as ServerEvent);
  }
}

describe.each([
  { name: "sessions in memory", open: async () => ({ table: undefined, drop }), available: true },
  { name: "sessions in a table", open: async () => ({ table: new FakeDurableSessionStore(), drop }), available: true },
  { name: "sessions in PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("a page closes while its HELLO is being answered, $name", ({ name, open, available }) => {
  describe.runIf(available)("", () => {
    let answers: Answers;
    let table: DurableSessionStore | undefined;
    let close: () => Promise<void>;
    let world: MpWorld;
    let ann: MpClient;
    let ben: MpClient;
    /** What the cup, Classic, the league and the friends are told of the connections. */
    let told: string[];
    let banned: Set<string>;
    let pages = 0;

    beforeEach(async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      ({ table, drop: close } = await open());
      answers = new Answers();
      told = [];
      banned = new Set();
      const extension: GatewayExtension = {
        capability: "ears1",
        messagePrefix: "EARS_",
        maxBufferedBytes: 1_000,
        connected: ({ connectionId }) => void told.push(`${connectionId} came`),
        message: () => undefined,
        disconnected: ({ connectionId }) => void told.push(`${connectionId} left`)
      };
      world = new MpWorld({
        sessions: table && heldBy(answers, table),
        gateway: {
          resolveAuth: async (token) => {
            await answers.to("account");
            return { userId: token, publicKey: publicKeyOf(token), username: token, avatar: "avatar-01", title: "student" };
          },
          isUserBanned: async (userId) => (await answers.to("ban"), banned.has(userId))
        }
      });
      world.gateway.attach(extension);
      [ann, ben] = [await letIn("ann"), await letIn("ben")];
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      await close();
    });

    /** A page of `name` says HELLO; `before` is the page whose session it goes on with. */
    function saysHello(name: string, before?: MpClient): MpClient {
      const page = new Page(`${name}-${(pages += 1)}`, world.gateway);
      world.gateway.open(page);
      const reconnectToken = before?.last("WELCOME")?.reconnectToken;
      page.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: name, authToken: name, capabilities: ["ears1"], ...(reconnectToken === undefined ? {} : { reconnectToken }) });
      return page;
    }

    async function letIn(name: string, before?: MpClient): Promise<MpClient> {
      const page = saysHello(name, before);
      await vi.waitFor(() => expect(page.all("WELCOME")).toHaveLength(1), { interval: 1 });
      return page;
    }

    /** Ben opens the game anew; the database has all but answered: `last` is what it still has to say. */
    async function benAtTheDoor(last: Question = "ban"): Promise<{ page: MpClient; last: Asked }> {
      answers.held.add(last);
      const page = saysHello("ben", ben);
      const asked = await answers.next();
      answers.held.delete(last);
      return { page, last: asked };
    }

    const closes = (page: MpClient): void => world.gateway.close(page);
    const settled = () => new Promise((resolve) => setTimeout(resolve, table instanceof PostgresStorage ? 100 : 5));
    const online = () => [world.gateway.onlineCount(), world.gateway.isOnline("ben")];

    /** Ann's public room, with ben in its second seat. */
    async function roomOfBoth(): Promise<void> {
      const { room } = await ann.ask({ type: "CREATE_ROOM", visibility: "public" }, "ROOM_CREATED");
      await ben.ask({ type: "JOIN_ROOM", code: room.code, seatIndex: 1 }, "ROOM_JOINED");
    }
    const seenByAnn = (): string => ann.last("ROOM_JOINED")!.room.seats.map(({ displayId }: RoomView["seats"][number]) => displayId ?? "-").join(" ");
    /** What ann's table is told of ben's line. */
    const lineOfBen = (): string[] => ann.all("GAME_EVENT").map(({ event }) => event.type).filter((type) => type === "PLAYER_DISCONNECTED" || type === "PLAYER_RESUMED");

    const ENDS: [string, (page: MpClient, last: Asked) => Promise<void> | void][] = [
      ["the old page, then the new one, then the answer comes", (page, last) => (closes(ben), closes(page), last.answer())],
      ["the new page, then the old one, then the answer comes", (page, last) => (closes(page), closes(ben), last.answer())],
      ["the new page, then the answer comes, then the old one", async (page, last) => (closes(page), last.answer(), await settled(), closes(ben))],
      ["the old page, then the new one, then the database fails", (page, last) => (closes(ben), closes(page), last.fail())],
      ["the old page, then the database fails, then the new one", async (page, last) => (closes(ben), last.fail(), await settled(), closes(page))]
    ];

    it.each(ENDS)("both pages of a player go, %s: a room that waits gives the seat away after the minute", async (_order, end) => {
      await roomOfBoth();
      const { page, last } = await benAtTheDoor();
      await end(page, last);
      await settled();
      expect(online()).toEqual([1, false]);
      expect(page.all("WELCOME")).toEqual([]);

      world.timer.advance(GRACE_MS - 1);
      expect(seenByAnn()).toBe("ann ben - -");
      world.timer.advance(1);
      expect(seenByAnn()).toBe("ann - - -");
    });

    it.each(ENDS)("both pages of a player go, %s: the table and whoever else listens hear of it once", async (_order, end) => {
      await world.match([ann, ben]);
      const { page, last } = await benAtTheDoor();
      await end(page, last);
      await settled();
      expect(lineOfBen()).toEqual(["PLAYER_DISCONNECTED"]);
      expect(told.filter((line) => line.startsWith("ben"))).toEqual([`${ben.id} came`, `${ben.id} left`]);
      expect(ann.last("LOBBY_STATE")!.onlineCount).toBe(1);
    });

    it.each<[string, (last: Asked) => void]>([
      ["answers", (last) => last.answer()],
      ["fails", (last) => last.fail()]
    ])("the page that was there before stays and plays on, when the database %s after the new one has gone", async (_what, ends) => {
      await world.match([ann, ben]);
      const { page, last } = await benAtTheDoor();
      closes(page);
      ends(last);
      await settled();
      expect([online(), ben.closedWith, lineOfBen()]).toEqual([[2, true], undefined, []]);
      expect(world.gateway.getUserId("ben")).toBe("ben");
      const back = await letIn("ben", ben);
      expect(back.last("WELCOME")!.reconnectToken, "the session is the one they had").toBe(ben.last("WELCOME")!.reconnectToken);
    });

    it("a page that has gone is told nothing more, also when the answer is that its account is banned", async () => {
      const { page, last } = await benAtTheDoor();
      banned.add("ben");
      closes(page);
      last.answer();
      await settled();
      expect([page.sent, page.closedWith]).toEqual([[], undefined]);
    });

    it("a page that is answered late does not put out the one that has come after it", async () => {
      const early = await benAtTheDoor();
      const late = await letIn("ben", ben);
      early.last.answer();
      await settled();
      expect([ben.closedWith, early.page.closedWith, late.closedWith]).toEqual([4003, 4003, undefined]);
      expect(early.page.all("WELCOME")).toEqual([]);

      closes(early.page);
      closes(ben);
      expect(online()).toEqual([2, true]);
      closes(late);
      expect(online()).toEqual([1, false]);
    });

    it("nobody is online before the answer: the minute of the seat ends as if they had not come, and the session is still theirs", async () => {
      await roomOfBoth();
      closes(ben);
      const { page, last } = await benAtTheDoor();
      expect(online()).toEqual([1, false]);
      world.timer.advance(GRACE_MS);
      expect(seenByAnn()).toBe("ann - - -");

      last.answer();
      await vi.waitFor(() => expect(page.all("WELCOME")).toHaveLength(1), { interval: 1 });
      expect(page.last("WELCOME")!.reconnectToken).toBe(ben.last("WELCOME")!.reconnectToken);
      const stranger = saysHello("ben");
      await vi.waitFor(() => expect(stranger.closedWith).toBe(4004), { interval: 1 });
      expect(online()).toEqual([2, true]);
    });

    it.each<Question>(["account", "ban"])("the database fails to tell of the %s while the page is open: it hears so, is not online, and comes again", async (question) => {
      answers.held.add(question);
      const page = saysHello("cid");
      const asked = await answers.next();
      answers.held.clear();
      asked.fail();
      await vi.waitFor(() => expect(page.all("ERROR").map(({ code }) => code)).toEqual(["INTERNAL_ERROR"]), { interval: 1 });
      expect(world.gateway.onlineCount()).toBe(2);
      page.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: "cid" });
      await vi.waitFor(() => expect(page.all("WELCOME")).toHaveLength(1), { interval: 1 });
      await letIn("cid", page);
      expect(world.gateway.onlineCount()).toBe(3);
    });

    // A session in memory is known at once.
    if (name === "sessions in memory") return;
    it.each<Question>(["account", "ban"])(
      "the page closes before its session is known, then the database fails to tell of the %s: nobody is online, and the browser comes again",
      async (question) => {
        answers.held.add("session").add(question);
        const page = saysHello("cid");
        const first = await answers.next();
        closes(page);
        if (question === "account") {
          // Both were asked at once: the account's answer fails, and the session's comes after it.
          const session = await answers.next();
          first.fail();
          await settled();
          session.answer();
        } else {
          first.answer();
          (await answers.next()).fail();
        }
        answers.held.clear();
        await settled();
        expect([world.gateway.onlineCount(), world.gateway.isOnline("cid")]).toEqual([2, false]);
        await letIn("cid");
      }
    );
  });
});
