import type { AddressInfo } from "node:net";

import {
  calledFriendSchema,
  claimedFriendSchema,
  foundPlayerSchema,
  friendDeedSchema,
  friendListsSchema,
  FRIENDS_CONFIG,
  INVITE_COINS,
  inviteCodeSchema,
  invitedFriendsSchema,
  STARTING_COINS,
  type FriendLists,
  type PublicKey,
  type social
} from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FriendService } from "../../src/friends/FriendService.js";
import { createFriendHandler } from "../../src/friends/friendRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import type { SocialLink } from "../../src/social/SocialGateway.js";
import { Calls } from "../../src/social/Calls.js";
import { SocialHub } from "../../src/social/SocialHub.js";
import { FriendStore } from "../../src/storage/FriendStore.js";
import { ParcelStore } from "../../src/storage/ParcelStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import type { ScriptRunner } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds, type SentText } from "../noAccountIds.js";

/** Friends over HTTP, and what the pages of both accounts hear of it on the social line. */

const ORIGIN = "http://localhost:3000";
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const { maxFriends, inviteGames, inviteDaysPlayed, claimHours, callSeconds } = FRIENDS_CONFIG;
const ROOM = { id: "room-1", code: "ABCD2345", visibility: "private", hostPlayerId: "ann", createdAt: NOW, expiresAt: NOW + HOUR, numberOfRounds: 7, entryFee: 0, pot: 0 } as const;

/** eve and fay are there for `everybodyTold` alone. */
const PEOPLE = ["ann", "ben", "cid", "dan", "eve", "fay"] as const;
type Name = string;
const idOf = (name: Name): string => `account-${name}`;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("friend_routes");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("friends over HTTP on $name", ({ open, available }) => {
  describe.runIf(available)("with the accounts it keeps", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void>;
    let clock: FakeClock;
    let hub: SocialHub;
    /** The one room of the test: who sits in it, and whether it waits. */
    let room: { sits: readonly Name[]; status: "WAITING" | "IN_GAME" };
    let calls: Calls;
    let server: ReturnType<typeof createHealthHttpServer>;
    let isBonusOn: boolean;
    /** For whom something was said to wait, and how much. */
    let laid: string[];
    /** Whose block of whom was said to be new, or over. */
    let blocks: string[];
    /** What happens to the next reading of somebody's lists before its answer is given, once. */
    let beforeLists: (() => Promise<void>) | undefined;
    let logged: string[];
    /** Every answer and every message of the test: none may name an account by its id. */
    let sent: SentText[];
    const names = new Map<string, Name>();

    beforeEach(async () => {
      ({ storage, drop } = await open());
      clock = new FakeClock(NOW);
      isBonusOn = true;
      beforeLists = undefined;
      [logged, sent, laid, blocks] = [[], [], [], []];
      names.clear();
      const log = (line: string): void => void logged.push(line);
      const friends = new FriendStore(storage);
      hub = new SocialHub({
        circleOf: async (userId) => new Map((await friends.friendsOf(userId)).map((friend) => [friend, { friend: true, mate: false }])),
        asksFor: async (userId) => (await friends.list(userId)).asking.length,
        lastSeen: { now: async () => undefined },
        clock: clock.now,
        createScheduler: clock.createScheduler,
        log
      });
      const db: ScriptRunner = {
        runScript: async (script, keep) => {
          const answer = await storage.runScript(script, keep);
          if (Array.isArray(answer) && answer.some((row) => (row as { list?: string }).list !== undefined)) {
            const wait = beforeLists;
            beforeLists = undefined;
            await wait?.();
          }
          return answer;
        }
      };
      room = { sits: ["ann"], status: "WAITING" };
      calls = new Calls({
        poker: {
          hasRoom: (id) => id === ROOM.id,
          findRoom: () => ({ ...ROOM, status: room.status, seats: [0, 1, 2, 3].map((index) => (room.sits[index] === undefined ? { index, kind: "empty" } : { index, kind: "human", playerId: room.sits[index] })) })
        },
        sessions: { getSeatProfile: (who) => ({ publicKey: [...names].find(([, name]) => name === who)![0] as PublicKey, username: who, avatar: "avatar-01", title: "student" }) },
        hub,
        mayStartGame: () => true,
        clock: clock.now
      });
      const service = new FriendService({ db, accounts: storage, games: storage, hub, calls, isBonusOn: () => isBonusOn, onLaid: (bonuses) => bonuses.forEach(({ userId, coins }) => laid.push(`${userId.replace("account-", "")} ${coins}`)), onBlock: (...who) => blocks.push(who.join(" ").replaceAll("account-", "")), clock: clock.now, log });
      const auth = {
        resolveToken: async (token: string) => {
          const user = await storage.getUserById(idOf(token));
          return user && { id: user.id, publicKey: user.publicKey, username: user.username, avatar: user.avatar, avatarVersion: user.updatedAt };
        }
      };
      server = createHealthHttpServer({ apiHandlers: [createFriendHandler({ auth, service, webOrigins: [ORIGIN], clock: clock.now, dev: false, trustProxy: true })] });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      for (const name of PEOPLE) await join(name);
    });

    afterEach(async () => {
      await new Promise((resolve) => server.close(resolve));
      await Promise.all([hub.stop(), calls.stop()]);
      await drop();
      expectNoAccountIds(sent, ["account-"]);
      expect(logged).toEqual([]);
    });

    const join = async (name: Name): Promise<void> => {
      const at = clock.now();
      await storage.createUser({ id: idOf(name), username: name, usernameNorm: name.toLowerCase(), passwordHash: "x", avatar: "avatar-01", createdAt: at, updatedAt: at });
      names.set((await storage.getUserById(idOf(name)))!.publicKey, name);
    };
    const keyOf = async (name: Name): Promise<string> => (await storage.getUserById(idOf(name)))!.publicKey;
    const personOf = async (name: Name) => ({ u: await keyOf(name), name, avatar: "avatar-01" });

    /** `who`: `null` is a guest. */
    const request = async (who: Name | null, method: "GET" | "POST", path: string, body?: unknown, address = "10.0.0.1"): Promise<[status: number, answer: unknown]> => {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
        method,
        headers: { origin: ORIGIN, "x-forwarded-for": address, ...(who === null ? {} : { authorization: `Bearer ${who}` }) },
        ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
      });
      const text = await response.text();
      sent.push({ what: `${method} ${path} to ${who}`, text });
      return [response.status, text === "" ? null : JSON.parse(text)];
    };
    type Deed = "ask" | "accept" | "decline" | "remove" | "block" | "unblock";
    /** What the deed came to, in one word, and whether it was a refusal. */
    const deed = async (who: Name, what: Deed, player: Name): Promise<string> => {
      const key = await keyOf(player);
      const [path, body] = what === "accept" || what === "decline" ? ["answer", { player: key, accept: what === "accept" }] : [what, { player: key }];
      const [status, answer] = (await request(who, "POST", `/friends/${path}`, body)) as [number, { error?: string }];
      if (status === 200) return friendDeedSchema.parse(answer).answer;
      return `${status} ${answer.error}`;
    };
    const befriend = async (one: Name, other: Name): Promise<void> => {
      expect([await deed(one, "ask", other), await deed(other, "accept", one)]).toEqual(["asked", "friends"]);
    };
    const listsOf = async (who: Name): Promise<FriendLists> => friendListsSchema.parse((await request(who, "GET", "/friends"))[1]);
    /** The names on each list that is not empty. */
    const lists = async (who: Name): Promise<Record<string, Name[]>> => {
      const { friends, asked, asking, blocked } = await listsOf(who);
      return Object.fromEntries(Object.entries({ friends, asked, asking, blocked }).flatMap(([list, people]) => (people.length === 0 ? [] : [[list, people.map(({ name }) => name)]])));
    };

    /** A page on the social line; `news()` is what it was told of friends since it was last asked. */
    class Page {
      readonly heard: social.ServerMessage[] = [];
      private read = 0;

      news(): string[] {
        const news = this.heard.slice(this.read).flatMap((message) => (message.type === "SOCIAL_FRIEND" ? [`${names.get(message.player.u)} ${message.kind}, ${message.waiting} ask`] : []));
        this.read = this.heard.length;
        return news;
      }
    }
    /** Somebody opens a page, and has its first message. */
    const come = async (who: Name): Promise<Page> => {
      const page = new Page();
      const { publicKey } = (await storage.getUserById(idOf(who)))!;
      const send = (message: social.ServerMessage): void => {
        page.heard.push(message);
        sent.push({ what: `${message.type} to ${who}`, text: JSON.stringify(message) });
      };
      hub.connected({ id: `page-${sent.length}`, userId: idOf(who), publicKey, name: who, send } satisfies SocialLink);
      await vi.waitFor(() => expect(page.heard).not.toEqual([]));
      return page;
    };
    let last: Page | undefined;
    /** People are told in the order of the deeds: once eve has heard of hers, everybody has heard of all before it. */
    const everybodyTold = async (): Promise<void> => {
      if (last === undefined || !hub.isOnline(idOf("eve"))) last = await come("eve");
      const eve = last;
      const before = eve.heard.length;
      expect(await deed("eve", "block", "fay")).toBe("blocked");
      await vi.waitFor(() => expect(eve.heard.length).toBeGreaterThan(before));
    };
    const newsOf = async (...pages: readonly Page[]): Promise<string[][]> => {
      await everybodyTold();
      return pages.map((page) => page.news());
    };

    describe("from the ask to the end of a friendship", () => {
      it("every step is answered, is on both lists, and every device of both hears it with the number that waits", async () => {
        const [ann, annsPhone, ben, bensPhone] = [await come("ann"), await come("ann"), await come("ben"), await come("ben")];
        /** What each of the four pages heard: the two of one account always the same. */
        const heard = async (): Promise<string[][]> => {
          const [one, two, three, four] = await newsOf(ann, annsPhone, ben, bensPhone);
          expect([two, four]).toEqual([one, three]);
          return [one!, three!];
        };

        expect(await deed("ann", "ask", "ben")).toBe("asked");
        expect(await heard()).toEqual([["ben waits, 0 ask"], ["ann asked, 1 ask"]]);
        expect([await lists("ann"), await lists("ben")]).toEqual([{ asked: ["ben"] }, { asking: ["ann"] }]);

        expect(await deed("ben", "accept", "ann")).toBe("friends");
        expect(await heard()).toEqual([["ben accepted, 0 ask"], ["ann accepted, 0 ask"]]);
        expect([await lists("ann"), await lists("ben")]).toEqual([{ friends: ["ben"] }, { friends: ["ann"] }]);

        expect(await deed("ben", "remove", "ann")).toBe("removed");
        expect(await heard()).toEqual([["ben gone, 0 ask"], ["ann gone, 0 ask"]]);
        expect([await lists("ann"), await lists("ben")]).toEqual([{}, {}]);
      });

      it("an ask that is declined or taken back takes its number with it, and leaves that of the others", async () => {
        const ben = await come("ben");
        await deed("ann", "ask", "ben");
        await deed("cid", "ask", "ben");
        await deed("dan", "ask", "ben");
        expect(await newsOf(ben)).toEqual([["ann asked, 1 ask", "cid asked, 2 ask", "dan asked, 3 ask"]]);
        const cid = await come("cid");
        expect(await deed("ben", "decline", "cid")).toBe("declined");
        expect(await newsOf(ben, cid)).toEqual([["cid gone, 2 ask"], ["ben gone, 0 ask"]]);
        expect(await deed("ann", "remove", "ben")).toBe("removed");
        expect(await newsOf(ben, cid)).toEqual([["ann gone, 1 ask"], []]);
        expect(await lists("ben")).toEqual({ asking: ["dan"] });
        const [state] = (await come("ben")).heard;
        expect(state).toMatchObject({ type: "SOCIAL_STATE", unread: { friends: 1 } });
      });

      it("two who are friends see each other come, and who is no friend any more is not there", async () => {
        const [ann, ben] = [await come("ann"), await come("ben")];
        const seen = (page: Page): unknown[] => page.heard.flatMap((message) => (message.type === "SOCIAL_PRESENCE" ? message.changes.map(({ u, online }) => `${names.get(u)} ${online}`) : []));
        await befriend("ann", "ben");
        await vi.waitFor(() => expect([seen(ann), seen(ben)]).toEqual([["ben true"], ["ann true"]]));
        await deed("ann", "block", "ben");
        await vi.waitFor(() => expect([seen(ann), seen(ben)]).toEqual([["ben true", "ben false"], ["ann true", "ann false"]]));
      });

      it("two asks that cross make friends, whichever comes first, and what both hear last is that", async () => {
        const [ann, ben] = [await come("ann"), await come("ben")];
        for (let round = 0; round < 5; round += 1) {
          const answers = await Promise.all([deed("ann", "ask", "ben"), deed("ben", "ask", "ann")]);
          expect(answers.sort()).toEqual(["asked", "friends"]);
          const [anns, bens] = await newsOf(ann, ben);
          expect([anns!.at(-1), bens!.at(-1)]).toEqual(["ben accepted, 0 ask", "ann accepted, 0 ask"]);
          expect(await deed("ann", "remove", "ben")).toBe("removed");
          await newsOf(ann, ben);
          clock.advance(MINUTE);
        }
      });

      it("the number told last is the newest, however long the database takes for the one before, and no answer waits for it", async () => {
        const ben = await come("ben");
        let release = (): void => undefined;
        beforeLists = () => new Promise((resolve) => (release = resolve));
        expect([await deed("ann", "ask", "ben"), await deed("cid", "ask", "ben")]).toEqual(["asked", "asked"]);
        await vi.waitFor(() => expect(beforeLists).toBeUndefined());
        expect(ben.news()).toEqual([]);
        release();
        expect(await newsOf(ben)).toEqual([["ann asked, 1 ask", "cid asked, 2 ask"]]);
      });

      it("when the database fails, the deed stands, the next news come, and neither log nor answer names anybody", async () => {
        const ben = await come("ben");
        const printed = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const fail = async (): Promise<void> => {
          throw Object.assign(new Error(`no row for ${idOf("ann")}`), { code: "08006" });
        };
        beforeLists = fail;
        expect(await deed("ann", "ask", "ben")).toBe("asked");
        expect(await deed("cid", "ask", "ben")).toBe("asked");
        expect(await newsOf(ben)).toEqual([["cid asked, 2 ask"]]);
        expect(logged.splice(0)).toEqual(["[friends] somebody was not told of a friendship (Error 08006)"]);

        beforeLists = fail;
        expect(await request("ben", "GET", "/friends")).toEqual([500, { error: "internal_error" }]);
        expect(printed.mock.calls).toEqual([["[friends] route failed: Error 08006"]]);
        printed.mockRestore();
        expect(await lists("ben")).toEqual({ asking: ["ann", "cid"] });
      });

      it("a deed done again tells the other one nothing", async () => {
        const ben = await come("ben");
        expect([await deed("ann", "ask", "ben"), await deed("ann", "ask", "ben")]).toEqual(["asked", "asked"]);
        expect(await Promise.all([deed("ben", "accept", "ann"), deed("ben", "accept", "ann")])).toEqual(["friends", "friends"]);
        expect(await deed("ann", "ask", "ben")).toBe("409 already_friends");
        // Else her page may hear of what was done before it came.
        await everybodyTold();
        const ann = await come("ann");
        expect([await deed("ben", "remove", "ann"), await deed("ann", "remove", "ben"), await deed("ann", "accept", "ben")]).toEqual(["removed", "409 gone", "409 gone"]);
        const [bens, anns] = await newsOf(ben, ann);
        expect([bens!.filter((news) => news.includes("asked")), bens!.at(-1), anns]).toEqual([["ann asked, 1 ask"], "ann gone, 0 ask", ["ben gone, 0 ask"]]);
      });
    });

    it("a block and its end are passed on, whoever the two were to each other, and nothing else is", async () => {
      await befriend("ann", "ben");
      expect([await deed("ann", "unblock", "ben"), await deed("ann", "remove", "ben")]).toEqual(["409 gone", "removed"]);
      expect(blocks).toEqual([]);
      expect([await deed("ann", "block", "ben"), await deed("ann", "ask", "ben"), await deed("ann", "unblock", "ben"), await deed("ann", "unblock", "ben")]).toEqual(["blocked", "409 you_blocked", "unblocked", "409 gone"]);
      expect(blocks).toEqual(["ann ben", "ann ben"]);
    });

    describe("somebody who has blocked me", () => {
      /** What `who` is told and reads, with `other` for the one it is about. */
      const inWords = (texts: readonly SentText[], who: Name, other: Name, key: string): string[] =>
        texts.filter(({ what }) => what.endsWith(` to ${who}`)).map(({ what, text }) => `${what}: ${text}`.replaceAll(key, "KEY").replaceAll(other, "OTHER"));

      it("answers like anybody else who does not answer, hears nothing of it, and no number of theirs moves", async () => {
        await deed("ann", "block", "cid");
        await deed("dan", "ask", "ann");
        const [ann, annsPhone] = [await come("ann"), await come("ann")];
        await come("cid");

        /** cid tries everything on `other`; what is said to cid meanwhile, over both ways. */
        const tried = async (other: Name): Promise<string[]> => {
          await everybodyTold();
          const from = sent.length;
          await request("cid", "GET", `/friends/find?name=${other}`);
          await deed("cid", "ask", other);
          await deed("cid", "ask", other);
          await request("cid", "GET", "/friends");
          await deed("cid", "accept", other);
          await deed("cid", "remove", other);
          await deed("cid", "remove", other);
          await deed("cid", "ask", other);
          await everybodyTold();
          await deed("cid", "remove", other);
          await everybodyTold();
          return inWords(sent.slice(from), "cid", other, await keyOf(other)).sort();
        };
        const [blocked, free] = [await tried("ann"), await tried("ben")];
        expect(blocked).toEqual(free);
        expect(blocked.length).toBeGreaterThan(10);

        await deed("cid", "ask", "ann");
        expect(await newsOf(ann, annsPhone)).toEqual([[], []]);
        expect(await lists("ann")).toEqual({ asking: ["dan"], blocked: ["cid"] });
        expect(await lists("cid")).toEqual({ asked: ["ann"] });
        await deed("ben", "ask", "ann");
        expect(await newsOf(ann, annsPhone)).toEqual([["ben asked, 2 ask"], ["ben asked, 2 ask"]]);
        expect((await come("ann")).heard[0]).toMatchObject({ unread: { friends: 2 } });
      });

      it("is told to nobody: it looks like the end of a friendship, a no, or an ask that is taken back", async () => {
        const cid = await come("cid");
        for (const before of [(other: Name) => befriend("cid", other), (other: Name) => deed("cid", "ask", other), (other: Name) => deed(other, "ask", "cid")]) {
          await before("ann");
          await before("ben");
          await newsOf(cid);
          const hears = async (): Promise<string[]> => (await newsOf(cid))[0]!;
          const asksCid = (await lists("ben")).asked !== undefined;
          expect(await deed("ann", "block", "cid")).toBe("blocked");
          const ofTheBlock = await hears();
          await deed("ben", (await lists("ben")).asking === undefined ? "remove" : "decline", "cid");
          expect(ofTheBlock).toEqual([`ann gone, ${asksCid ? 1 : 0} ask`]);
          expect(await hears()).toEqual(["ben gone, 0 ask"]);
          expect(await lists("cid")).toEqual({});
          await deed("ann", "unblock", "cid");
        }
      });

      it("takes the block back: what was asked meanwhile is on the list of every device, with its number, and I hear nothing", async () => {
        await deed("ann", "block", "cid");
        await deed("cid", "ask", "ann");
        const [ann, annsPhone, cid] = [await come("ann"), await come("ann"), await come("cid")];
        expect(await deed("ann", "ask", "cid")).toBe("409 you_blocked");
        expect(await deed("ann", "unblock", "cid")).toBe("unblocked");
        expect(await newsOf(ann, annsPhone, cid)).toEqual([["cid asked, 1 ask"], ["cid asked, 1 ask"], []]);
        expect(await deed("ann", "unblock", "cid")).toBe("409 gone");
        expect(await deed("ann", "accept", "cid")).toBe("friends");
      });
    });

    describe("who may not, and what is not there", () => {
      const POSTS = ["ask", "answer", "remove", "block", "unblock", "claim"];

      it("a guest is let into nothing but the name behind a link", async () => {
        const { code } = await listsOf("ann");
        for (const who of [null, "nobody"]) {
          for (const path of ["/friends", "/friends/invited", "/friends/find?name=ann"]) expect(await request(who, "GET", path)).toEqual([401, { error: "unauthorized" }]);
          for (const path of POSTS) expect(await request(who, "POST", `/friends/${path}`, { player: await keyOf("ann") })).toEqual([401, { error: "unauthorized" }]);
          expect(await request(who, "GET", `/friends/invite/${code}`)).toEqual([200, { player: await personOf("ann") }]);
        }
        expect(await lists("ann")).toEqual({});
      });

      it("nobody is a friend of oneself", async () => {
        const ann = await come("ann");
        for (const what of ["ask", "accept", "decline", "remove", "block", "unblock"] as const) expect(await deed("ann", what, "ann")).toBe("409 yourself");
        expect([await newsOf(ann), await lists("ann")]).toEqual([[[]], {}]);
      });

      it("an account that is not there, and one deleted as it is asked, are both just gone", async () => {
        const nobody = "0123456789abcdef0123456789abcdef";
        for (const path of ["ask", "remove", "block", "unblock"]) expect(await request("ann", "POST", `/friends/${path}`, { player: nobody })).toEqual([409, { error: "gone" }]);
        expect(await request("ann", "POST", "/friends/answer", { player: nobody, accept: true })).toEqual([409, { error: "gone" }]);

        await come("ann");
        for (let round = 0; round < 10; round += 1) {
          await join("gil");
          const player = await keyOf("gil");
          await request("gil", "POST", "/friends/ask", { player: await keyOf("ann") });
          const [deleted, ...answers] = await Promise.all([
            storage.hardDeleteUser(idOf("gil")),
            request("ann", "POST", "/friends/answer", { player, accept: true }),
            request("ben", "POST", "/friends/block", { player }),
            request("gil", "POST", "/friends/block", { player: await keyOf("cid") })
          ]);
          expect(deleted).toBe("deleted");
          for (const [status, answer] of answers) expect([[200, undefined], [409, "gone"], [401, "unauthorized"]]).toContainEqual([status, (answer as { error?: string }).error]);
          expect([await lists("ann"), await lists("ben"), await lists("cid")]).toEqual([{}, {}, {}]);
          clock.advance(MINUTE);
        }
        await everybodyTold();
      });

      it.each([
        ["no body", undefined],
        ["no JSON", "{"],
        ["nobody named", {}],
        ["an account's id", { player: "4c1f7a52-0b1e-4b7e-9a53-1d3a6f0c2b11" }],
        ["a field nobody knows", { player: "0123456789abcdef0123456789abcdef", accept: true, name: "ben" }]
      ])("%s is no deed", async (_what, body) => {
        for (const path of POSTS) expect(await request("ann", "POST", `/friends/${path}`, body)).toEqual([400, { error: "invalid_input" }]);
      });

      it("an answer needs a yes or a no, and a claim a code", async () => {
        expect(await request("ann", "POST", "/friends/answer", { player: await keyOf("ben") })).toEqual([400, { error: "invalid_input" }]);
        for (const code of ["", "abc234", "ABC23", "ABC2345", "ABC10O"]) expect(await request("ann", "POST", "/friends/claim", { code })).toEqual([400, { error: "invalid_input" }]);
      });

      it("other methods and paths are not there; a path that only begins alike is left to others", async () => {
        for (const [method, path] of [["POST", "/friends"], ["GET", "/friends/ask"], ["GET", "/friends/toString"], ["POST", "/friends/invite/ABC234"]] as const) {
          expect(await request("ann", method, path, method === "POST" ? {} : undefined)).toEqual([404, { error: "not_found" }]);
        }
        expect(await request("ann", "GET", "/friendship")).toEqual([404, { error: "Not found" }]);
        const preflight = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/friends/ask`, { method: "OPTIONS", headers: { origin: ORIGIN } });
        expect([preflight.status, preflight.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
      });
    });

    describe("a friend is called to one's table", () => {
      const call = async (who: Name, to: string, body: object = { player: to, room: ROOM.id }): Promise<string> => {
        const [status, answer] = (await request(who, "POST", "/friends/call", body)) as [number, { error?: string }];
        return status === 200 ? calledFriendSchema.parse(answer).answer : `${status} ${answer.error}`;
      };
      const callsTo = ({ heard }: Page): string[] => heard.flatMap((message) => (message.type === "SOCIAL_CALL" ? [`${message.player.name} ${message.code}`] : []));

      it("hears of it on every page they have open, and it is written nowhere", async () => {
        await befriend("ann", "ben");
        const [ann, ben, bensPhone, cid] = [await come("ann"), await come("ben"), await come("ben"), await come("cid")];
        const written = vi.spyOn(storage, "runScript");
        expect(await call("ann", await keyOf("ben"))).toBe("called");
        for (const [script] of written.mock.calls) for (const { sql } of [...(script as Iterable<{ sql: string }>)]) expect(sql).not.toMatch(/INSERT|UPDATE|DELETE/u);
        written.mockRestore();
        expect([ann, ben, bensPhone, cid].map(callsTo)).toEqual([[], ["ann ABCD2345"], ["ann ABCD2345"], []]);
      });

      it("nobody else can be called: a stranger, who has blocked, who was asked and who is not here are answered alike and hear nothing", async () => {
        await befriend("ann", "ben");
        const [ben, cid, dan] = [await come("ben"), await come("cid"), await come("dan")];
        await deed("ann", "ask", "dan");
        expect(await deed("ben", "block", "ann")).toBe("blocked");
        await befriend("ann", "fay");
        const nobody = "0".repeat(32);
        const answers = [];
        for (const key of [await keyOf("ben"), await keyOf("cid"), await keyOf("dan"), await keyOf("fay"), await keyOf("ann"), nobody]) answers.push(await call("ann", key));
        expect(new Set(answers)).toEqual(new Set(["409 offline"]));
        expect([ben, cid, dan].map(callsTo)).toEqual([[], [], []]);
      });

      it("a table one does not sit at, or that waits no more, calls nobody", async () => {
        await befriend("ann", "ben");
        const ben = await come("ben");
        room = { sits: ["cid"], status: "WAITING" };
        expect(await call("ann", await keyOf("ben"))).toBe("409 table_gone");
        room = { sits: ["ann"], status: "IN_GAME" };
        expect(await call("ann", await keyOf("ben"))).toBe("409 table_gone");
        expect(await call("ann", await keyOf("ben"), { player: await keyOf("ben"), room: "another" })).toBe("409 table_gone");
        expect(callsTo(ben)).toEqual([]);
      });

      it(`disturbs a friend once in ${callSeconds} s, and an account asks no more than sixty times a minute`, async () => {
        await befriend("ann", "ben");
        const ben = await come("ben");
        const key = await keyOf("ben");
        for (let n = 0; n < 60; n += 1) expect(await call("ann", key)).toBe("called");
        expect(await call("ann", key)).toBe("429 rate_limited");
        expect(callsTo(ben)).toEqual(["ann ABCD2345"]);
        clock.advance(MINUTE);
        expect([await call("ann", key), callsTo(ben).length]).toEqual(["called", 2]);
      });

      it("takes a player and a room, and nothing else", async () => {
        const player = await keyOf("ben");
        for (const body of [{}, { player }, { room: ROOM.id }, { player, room: "" }, { player, room: "x".repeat(65) }, { player: "ben", room: ROOM.id }, { player, room: ROOM.id, more: 1 }]) expect(await call("ann", "", body)).toBe("400 invalid_input");
        expect((await request(null, "POST", "/friends/call", { player, room: ROOM.id }))[0]).toBe(401);
      });
    });

    describe(`a list of ${maxFriends}`, () => {
      /** Friends of `who` nobody else in the test knows. */
      const fill = async (who: Name, count: number): Promise<void> => {
        const people = Array.from({ length: count }, (_, n) => `${who}${n}`);
        await Promise.all(people.map(join));
        await storage.runScript(friendsAlready(idOf(who), people.map(idOf)), () => true);
      };

      it("takes no 101st, whoever asks or says yes; the ask goes on waiting, and nobody hears of a try", async () => {
        await deed("ben", "ask", "ann");
        await deed("ann", "ask", "cid");
        await fill("ann", maxFriends);
        const [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
        expect([await deed("ann", "accept", "ben"), await deed("ann", "ask", "dan")]).toEqual(["409 own_full", "409 own_full"]);
        expect([await deed("cid", "accept", "ann"), await deed("dan", "ask", "ann")]).toEqual(["409 their_full", "409 their_full"]);
        expect(await newsOf(ann, ben, cid)).toEqual([[], [], []]);
        const { friends, asking, asked } = await listsOf("ann");
        expect([friends.length, asking.map(({ name }) => name), asked.map(({ name }) => name)]).toEqual([maxFriends, ["ben"], ["cid"]]);

        expect(await deed("ann", "remove", "ann0")).toBe("removed");
        expect(await deed("ann", "accept", "ben")).toBe("friends");
        expect((await listsOf("ann")).friends).toHaveLength(maxFriends);
      });

      it("with one place left on each side, reached from both at once, has one more and no two", async () => {
        await fill("ann", maxFriends - 1);
        await fill("ben", maxFriends - 1);
        await deed("cid", "ask", "ann");
        await deed("dan", "ask", "ben");
        await deed("ann", "ask", "ben");
        const answers = await Promise.all([deed("ann", "accept", "cid"), deed("ben", "accept", "ann"), deed("ben", "accept", "dan")]);
        const [anns, bens] = [(await listsOf("ann")).friends.length, (await listsOf("ben")).friends.length];
        expect(answers.filter((answer) => answer === "friends").length).toBeGreaterThan(0);
        expect(answers.filter((answer) => !["friends", "409 own_full", "409 their_full"].includes(answer))).toEqual([]);
        expect(Math.max(anns, bens)).toBe(maxFriends);
      });
    });

    describe("finding somebody", () => {
      const find = (name: string) => request("ann", "GET", `/friends/find?name=${encodeURIComponent(name)}`);

      it("takes the whole name, in whatever case, and tells what others know of them", async () => {
        await join("LunaDeals");
        const luna = { player: await personOf("LunaDeals") };
        for (const name of ["LunaDeals", "lunadeals", " LUNADEALS "]) expect(await find(name)).toEqual([200, luna]);
        for (const name of ["Luna", "LunaDeal", "LunaDeals1", "%", "", "a\0b"]) expect(await find(name)).toEqual([200, { player: null }]);
        expect(await request("ann", "GET", "/friends/find")).toEqual([200, { player: null }]);
        expect(foundPlayerSchema.parse(luna)).toEqual(luna);
      });

      it("shows a picture of their own by the public key", async () => {
        await storage.setUserAvatar({ userId: idOf("ben"), contentType: "image/webp", bytes: new Uint8Array([1]), updatedAt: NOW + 7 });
        const key = await keyOf("ben");
        const ben = { u: key, name: "ben", avatar: `custom:${key}:${NOW + 7}` };
        expect(await find("ben")).toEqual([200, { player: ben }]);
        const [ann, dan] = [await come("ann"), await come("dan")];
        await deed("ann", "ask", "ben");
        await deed("ben", "ask", "dan");
        await everybodyTold();
        const told = [ann, dan].map(({ heard }) => heard.flatMap((message) => (message.type === "SOCIAL_FRIEND" ? [message.player] : [])));
        expect([(await listsOf("ann")).asked, ...told]).toEqual([[ben], [ben], [ben]]);
      });
    });

    describe("how often", () => {
      const TOO_OFTEN = [429, { error: "rate_limited" }];
      const statuses = async (count: number, ask: () => Promise<[number, unknown]>): Promise<number[]> => {
        const all: number[] = [];
        for (let n = 0; n < count; n += 1) all.push((await ask())[0]);
        return all;
      };
      const TEN = Array.from({ length: 10 }, () => 200);

      it("ten names a minute for an account, whether they are found or not", async () => {
        const find = (who: Name) => request(who, "GET", "/friends/find?name=nobody");
        expect(await statuses(10, () => find("ann"))).toEqual(TEN);
        expect([await find("ann"), (await find("ben"))[0]]).toEqual([TOO_OFTEN, 200]);
        clock.advance(MINUTE);
        expect((await find("ann"))[0]).toBe(200);
      });

      it("ten links a minute from one address, whoever asks", async () => {
        const link = (who: Name | null, address?: string) => request(who, "GET", "/friends/invite/ABC234", undefined, address);
        expect(await statuses(10, () => link(null))).toEqual(TEN);
        expect([await link(null), await link("ann"), (await link(null, "10.0.0.2"))[0]]).toEqual([TOO_OFTEN, TOO_OFTEN, 200]);
        clock.advance(MINUTE);
        expect((await link(null))[0]).toBe(200);
      });

      it("ten asks a minute, and sixty an hour of asks and take-backs together: nobody's list can be made to flicker for long", async () => {
        const player = await keyOf("ben");
        const ask = () => request("ann", "POST", "/friends/ask", { player });
        const takeBack = () => request("ann", "POST", "/friends/remove", { player });
        expect(await statuses(10, ask)).toEqual(TEN);
        expect([await ask(), (await takeBack())[0]]).toEqual([TOO_OFTEN, 200]);
        let done = 11;
        for (let minute = 1; minute < 59; minute += 1) {
          clock.advance(MINUTE);
          for (const answer of [await ask(), await takeBack()]) done += answer[0] === 200 ? 1 : 0;
        }
        expect([done, await ask()]).toEqual([60, TOO_OFTEN]);
        clock.advance(2 * MINUTE);
        expect((await ask())[0]).toBe(200);
      });

      it("who is asked by many can answer and block them all", async () => {
        const player = await keyOf("ben");
        expect(new Set(await statuses(100, () => request("ann", "POST", "/friends/answer", { player, accept: false })))).toEqual(new Set([409]));
        expect(new Set(await statuses(100, () => request("ann", "POST", "/friends/block", { player })))).toEqual(new Set([200]));
      });
    });

    describe("the own link", () => {
      const codeOf = async (who: Name): Promise<string> => (await listsOf(who)).code;
      const claim = async (who: Name, code: string): Promise<unknown> => {
        const [status, answer] = await request(who, "POST", "/friends/claim", { code });
        return status === 200 ? answer : `${status} ${(answer as { error: string }).error}`;
      };
      const purse = (who: Name): Promise<number> => new WalletService({ coins: storage, clock: clock.now }).getBalance(idOf(who));
      const waits = async (who: Name): Promise<unknown[]> => (await new ParcelStore(storage).waiting(idOf(who), [], clock.now())).map(({ coins, why }) => [coins, why]);
      const forComing = [[INVITE_COINS.joined, { of: "invitedBy", name: "ann" }]];
      const newcomer = async (who: Name): Promise<void> => {
        clock.advance(1);
        await join(who);
        await purse(who);
      };

      it("has a code of the agreed form, always the same, and tells a name, a picture and nothing else", async () => {
        const code = await codeOf("ann");
        expect(inviteCodeSchema.safeParse(code).success).toBe(true);
        expect(await codeOf("ann")).toBe(code);
        expect(await request(null, "GET", `/friends/invite/${code}`)).toEqual([200, { player: await personOf("ann") }]);
      });

      it("a code of nobody, one of a wrong form and one whose account is gone answer alike", async () => {
        const code = await codeOf("ann");
        await storage.hardDeleteUser(idOf("ann"));
        for (const link of [code, "ABC234", "abc234", "ABC2345", "%00", "a/b", ""]) expect(await request(null, "GET", `/friends/invite/${link}`)).toEqual([200, { player: null }]);
      });

      it("whoever registers by it is a friend at once and has one gift to open, and both hear it", async () => {
        const code = await codeOf("ann");
        const ann = await come("ann");
        await newcomer("gil");
        const gil = await come("gil");
        const answer = await claim("gil", code);
        expect(answer).toEqual({ player: await personOf("ann"), friends: true });
        expect(claimedFriendSchema.parse(answer)).toEqual(answer);
        expect(await newsOf(ann, gil)).toEqual([["gil accepted, 0 ask"], ["ann accepted, 0 ask"]]);
        expect(await claim("gil", code)).toBe("409 already");
        expect([await purse("gil"), await waits("gil"), await lists("gil")]).toEqual([STARTING_COINS, forComing, { friends: ["ann"] }]);
        expect(await newsOf(ann, gil)).toEqual([[], []]);
        expect(laid).toEqual([`gil ${INVITE_COINS.joined}`]);
      });

      it("while the bonus is switched off they are friends all the same, and nothing waits or is written as given", async () => {
        const code = await codeOf("ann");
        const ann = await come("ann");
        await newcomer("gil");
        isBonusOn = false;
        expect(await claim("gil", code)).toEqual({ player: await personOf("ann"), friends: true });
        expect([await purse("gil"), await waits("gil"), await lists("gil")]).toEqual([STARTING_COINS, [], { friends: ["ann"] }]);
        expect(await newsOf(ann)).toEqual([["gil accepted, 0 ask"]]);
        const [, invited] = await request("ann", "GET", "/friends/invited");
        expect(invited).toMatchObject({ invited: [{ player: { name: "gil" }, state: "plays" }] });
        isBonusOn = true;
        expect(await claim("gil", code)).toBe("409 already");
        expect(laid).toEqual([]);
      });

      it("is not one's own, not an old account's, and not nobody's", async () => {
        clock.advance(1);
        const code = await codeOf("ann");
        await newcomer("gil");
        expect([await claim("ann", code), await claim("gil", "ABC234"), await claim("ben", code)]).toEqual(["409 yourself", "409 gone", "409 too_late"]);
        clock.advance(claimHours * HOUR);
        expect(await claim("gil", code)).toBe("409 too_late");
        expect(await lists("ann")).toEqual({});
      });

      it("beside a block the coins come and no friendship, which looks like a full list, and nobody hears of it", async () => {
        const code = await codeOf("ann");
        await newcomer("gil");
        await deed("ann", "block", "gil");
        const [ann, gil] = [await come("ann"), await come("gil")];
        expect(await claim("gil", code)).toEqual({ player: await personOf("ann"), friends: false });
        expect(await newsOf(ann, gil)).toEqual([[], []]);
        expect(await waits("gil")).toEqual(forComing);
      });

      let games = 0;
      /** `who` finishes a game on each of the `days`, the first of them being 0. */
      const play = async (who: Name, mode: "mp" | "sp", days: readonly number[]): Promise<void> => {
        for (const day of days) {
          const how = mode === "sp" ? { difficulty: "hard" as const, durationMs: 300_000 } : {};
          await storage.recordGameResult({ id: `g${(games += 1)}`, userId: idOf(who), mode, placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: NOW + 5 + day * DAY, ...how });
        }
      };
      const invitedBy = async (who: Name) => invitedFriendsSchema.parse((await request(who, "GET", "/friends/invited"))[1]);

      it("tells an invited friend their own marks until they have played enough: five games in one evening leave two of them open", async () => {
        const code = await codeOf("ann");
        await newcomer("gil");
        expect((await invitedBy("gil")).own).toBeNull();
        await claim("gil", code);
        const own = async (): Promise<unknown> => (await invitedBy("gil")).own;
        expect(await own()).toEqual({ games: 0, days: 0, online: false });
        clock.advance(9 * DAY);
        await play("gil", "sp", Array.from({ length: inviteGames }, () => 0));
        expect(await own()).toEqual({ games: inviteGames, days: 1, online: false });
        expect((await invitedBy("ann")).invited).toMatchObject([{ games: inviteGames, days: 1, online: false, state: "plays" }]);
        await play("gil", "mp", [1, 2, 3, 4]);
        expect(await own()).toEqual({ games: inviteGames, days: inviteDaysPlayed, online: true });
        expect((await invitedBy("ann")).own).toBeNull();

        // The promise is the friend's, whatever becomes of who invited them.
        await storage.hardDeleteUser(idOf("ann"));
        expect(await own()).not.toBeNull();
        await storage.runScript(playedEnough(idOf("gil"), null), () => true);
        expect(await own()).toBeNull();
      });

      it("tells how many friends play, also those who wait for a free place and those whose account is gone", async () => {
        const code = await codeOf("ann");
        for (const who of ["gil", "hal", "ian", "joy"]) {
          await newcomer(who);
          await claim(who, code);
        }
        expect((await invitedBy("ann")).played).toBe(0);
        for (const [who, paidAt] of [["gil", NOW], ["hal", null], ["ian", NOW]] as const) await storage.runScript(playedEnough(idOf(who), paidAt), () => true);
        await storage.hardDeleteUser(idOf("ian"));
        const { invited, played } = await invitedBy("ann");
        expect([played, invited.map(({ player }) => player.name)]).toEqual([3, ["gil", "hal", "joy"]]);
        expect((await invitedBy("gil")).played).toBe(0);
      });

      it("tells the inviter how far each friend is, no further than the bonus asks, and nobody else", async () => {
        const code = await codeOf("ann");
        for (const who of ["gil", "hal", "ian", "joy"]) {
          await newcomer(who);
          await claim(who, code);
        }
        clock.advance(9 * DAY);
        await play("hal", "sp", [0, 0, 0, 1, 2, 3, 4, 5]);
        await play("ian", "mp", [0, 0, 0, 0, 1]);
        const invited = async (who: Name): Promise<unknown[]> => (await invitedBy(who)).invited.map(({ player, games: finished, days, online, state }) => [player.name, finished, days, online, state]);
        expect(await invited("ann")).toEqual([
          ["gil", 0, 0, false, "plays"],
          ["hal", inviteGames, inviteDaysPlayed, false, "plays"],
          ["ian", inviteGames, 2, true, "plays"],
          ["joy", 0, 0, false, "plays"]
        ]);

        await storage.hardDeleteUser(idOf("joy"));
        await storage.runScript(playedEnough(idOf("gil"), null), () => true);
        await storage.runScript(playedEnough(idOf("ian"), NOW), () => true);
        expect(await invited("ann")).toEqual([
          ["gil", inviteGames, inviteDaysPlayed, true, "waits"],
          ["hal", inviteGames, inviteDaysPlayed, false, "plays"],
          ["ian", inviteGames, inviteDaysPlayed, true, "paid"]
        ]);
        expect([await invited("gil"), await invited("ben")]).toEqual([[], []]);
      });

      it(`tells of the latest ${maxFriends} who came by it`, async () => {
        const people = Array.from({ length: maxFriends + 1 }, (_, n) => `z${n}`);
        await Promise.all(people.map(join));
        await storage.runScript(cameBy(idOf("ann"), people.map(idOf)), () => true);
        expect((await invitedBy("ann")).invited.map(({ player }) => player.name)).toEqual(people.slice(1));
      });
    });
  });
});

/** Friendships straight into the table; `userId` comes before all of `others`. */
function* friendsAlready(userId: string, others: readonly string[]) {
  for (const other of others) {
    yield { sql: `INSERT INTO friendships (user_a, user_b, asked_by, state, created_at, accepted_at) VALUES (@1, @2, @1, 'friends', 1, 1)`, values: [userId, other] };
  }
}

/** Invitations straight into the table, one after the other. */
function* cameBy(inviterId: string, invited: readonly string[]) {
  for (const [n, invitedId] of invited.entries()) {
    yield { sql: `INSERT INTO referrals (invited_id, inviter_id, created_at) VALUES (@1, @2, @3)`, values: [invitedId, inviterId, n] };
  }
}

/** The row of an invited account that has played enough, as the payment writes it. */
function* playedEnough(invitedId: string, paidAt: number | null) {
  yield { sql: `UPDATE referrals SET played_at = @2, paid_at = @3 WHERE invited_id = @1`, values: [invitedId, NOW, paidAt] };
}
