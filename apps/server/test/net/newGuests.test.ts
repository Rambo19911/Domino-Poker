import type { AddressInfo } from "node:net";

import type { ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { limitNewGuests, REMEMBERED_ADDRESSES } from "../../src/net/newGuests.js";
import { attachWebSocketGateway } from "../../src/net/wsTransport.js";
import type { DurableSessionStore } from "../../src/sessions/DurableSessionStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { publicKeyOf } from "../cup/keys.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { FakeDurableSessionStore } from "../sessions/fakeSessionTable.js";
import { MpClient, MpWorld } from "../update/mpWorld.js";

const SCHOOL = "203.0.113.5";
const ELSEWHERE = "203.0.113.6";
const HOUR_MS = 60 * 60_000;
/** Few, so that a test needs few. */
const PER_HOUR = 3;

const account = (name: string) => ({ userId: name, publicKey: publicKeyOf(name), username: name, avatar: "avatar-01", title: "student" as const });

const resolveAuth = async (token: string) => {
  if (token === "broken") throw new Error("the database is gone");
  return token === "ended" ? undefined : account(token);
};

const openPostgres = async () => {
  const schema = await createTestSchema("new_guests");
  const table = await PostgresStorage.open(schema.url);
  return { table, drop: async () => (await table.close(), schema.drop()) };
};
const drop = async (): Promise<void> => undefined;

describe.each([
  { name: "sessions in memory", open: async () => ({ table: undefined, drop }), available: true },
  { name: "sessions in a table", open: async () => ({ table: new FakeDurableSessionStore(), drop }), available: true },
  { name: "sessions in PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("how many new guests one address may make, $name", ({ open, available }) => {
  describe.runIf(available)("", () => {
    let table: DurableSessionStore | undefined;
    let close: () => Promise<void>;
    let world: MpWorld;
    let pages = 0;

    beforeEach(async () => {
      ({ table, drop: close } = await open());
      world = new MpWorld({
        sessions: table,
        gateway: { newGuestsPerHour: PER_HOUR, resolveAuth }
      });
    });
    afterEach(() => close());

    interface Who {
      readonly from?: string | undefined;
      readonly token?: string | undefined;
      readonly signedIn?: string;
    }

    /** A page says HELLO and goes again once it is answered: what is counted is not who is here at once. */
    async function visit(clientId: string, { from = SCHOOL, token, signedIn }: Who = {}): Promise<MpClient> {
      const page = new MpClient(`page-${(pages += 1)}`, world.gateway, from);
      world.gateway.open(page);
      page.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId, ...(token === undefined ? {} : { reconnectToken: token }), ...(signedIn === undefined ? {} : { authToken: signedIn }) });
      await vi.waitFor(() => expect(page.sent.some(({ type }) => type === "WELCOME" || type === "ERROR")).toBe(true), { interval: 1 });
      world.gateway.close(page);
      return page;
    }
    const isIn = (page: MpClient): boolean => page.last("WELCOME") !== undefined;
    const tokenOf = (page: MpClient): string => page.last("WELCOME")!.reconnectToken;

    /** So many new guests of the school as it may have at once. */
    async function schoolIsFull(): Promise<MpClient[]> {
      const guests: MpClient[] = [];
      for (let at = 0; at < PER_HOUR; at += 1) guests.push(await visit(`pupil-${at}`));
      expect(guests.map(isIn)).toEqual([true, true, true]);
      return guests;
    }

    it("one more is told that there were too many tries, is let go, and leaves nothing behind", async () => {
      await schoolIsFull();
      const refused = await visit("one-more");
      expect(refused.sent).toEqual([{ type: "ERROR", code: "RATE_LIMITED", message: expect.any(String) }]);
      expect(refused.closedWith).toBe(4006);
      expect(await table?.getSession("one-more")).toBeUndefined();
      expect(world.displayIds.get("one-more")).toBeUndefined();
      expect(isIn(await visit("neighbour", { from: ELSEWHERE }))).toBe(true);
    });

    it("whoever was here before is let in, however many have come", async () => {
      const [first] = await schoolIsFull();
      for (let times = 0; times < 5; times += 1) {
        const back = await visit("pupil-0", { token: tokenOf(first!) });
        expect(tokenOf(back)).toBe(tokenOf(first!));
      }
      expect(isIn(await visit("one-more")), "nor does that make room for another").toBe(false);
    });

    it("whoever has an account takes no guest's place, and is let in where too many guests have come", async () => {
      expect(isIn(await visit("phone-0", { signedIn: "ann" }))).toBe(true);
      await schoolIsFull();
      expect(isIn(await visit("phone-1", { signedIn: "ann" }))).toBe(true);
    });

    it("one account may make as many new sessions as an address, wherever from, and another account is not held up by it", async () => {
      for (const from of [SCHOOL, ELSEWHERE, undefined]) expect(isIn(await visit(`phone-${from}`, { signedIn: "ann", from }))).toBe(true);
      expect((await visit("one-more", { signedIn: "ann" })).closedWith).toBe(4006);
      expect(isIn(await visit("other-phone", { signedIn: "bob" }))).toBe(true);
    });

    it("a sign-in that has ended is a guest like any other", async () => {
      await visit("pupil-0", { signedIn: "ended" });
      await visit("pupil-1", { signedIn: "ended" });
      await visit("pupil-2", { signedIn: "ended" });
      expect((await visit("one-more", { signedIn: "ended" })).closedWith).toBe(4006);
    });

    it("the database fails to tell of the account: no session is made, and no guest's place is taken", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      for (let at = 0; at < 5; at += 1) expect((await visit(`phone-${at}`, { signedIn: "broken" })).last("ERROR")?.code).toBe("INTERNAL_ERROR");
      expect(world.displayIds.get("phone-0") ?? (await table?.getSession("phone-0"))).toBeUndefined();
      expect(logged.mock.calls.map(([what]) => what), "once for each HELLO").toEqual(Array.from({ length: 5 }, () => "[gateway] router failed:"));
      logged.mockRestore();
      await schoolIsFull();
    });

    it("two pages of one new browser, signed in, get one session", async () => {
      const both = [0, 1].map(() => new MpClient(`page-${(pages += 1)}`, world.gateway, SCHOOL));
      for (const page of both) {
        world.gateway.open(page);
        page.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: "tabs", authToken: "ann" });
      }
      await vi.waitFor(() => expect(both.every(({ sent }) => sent.length > 0)).toBe(true), { interval: 1 });
      expect(both.map((page) => page.last("WELCOME") !== undefined).sort()).toEqual([false, true]);
    });

    it("lets one more in after each part of the hour, and tries in between cost nothing", async () => {
      await schoolIsFull();
      world.timer.advance(HOUR_MS / PER_HOUR - 1);
      for (let times = 0; times < 5; times += 1) expect(isIn(await visit("one-more"))).toBe(false);
      world.timer.advance(1);
      expect(isIn(await visit("one-more"))).toBe(true);
      expect(isIn(await visit("and-another"))).toBe(false);

      world.timer.advance(10 * HOUR_MS);
      const next = [];
      for (let at = 0; at <= PER_HOUR; at += 1) next.push(isIn(await visit(`next-${at}`)));
      expect(next).toEqual([true, true, true, false]);
    });

    it("the devices of one household with IPv6 count together, those of the next apart", async () => {
      for (const device of ["1", "ab:cd:ef:1", "2:0:0:1"]) expect(isIn(await visit(`at-${device}`, { from: `2001:db8:0:7:${device.includes(":") ? device : `:${device}`}` }))).toBe(true);
      expect(isIn(await visit("one-more", { from: "2001:db8:0:7:ffff::1" }))).toBe(false);
      expect(isIn(await visit("next-door", { from: "2001:db8:0:8::1" }))).toBe(true);
    });
  });
});

it("of so many addresses the server remembers only the ones it heard of last", () => {
  const mayCome = limitNewGuests(1, () => 0);
  const others = (from: number, to: number) => {
    for (let at = from; at < to; at += 1) mayCome(`10.0.${at >> 8}.${at & 255}`);
  };
  expect([mayCome(SCHOOL), mayCome(ELSEWHERE)]).toEqual([true, true]);
  others(0, REMEMBERED_ADDRESSES - 2);
  expect(mayCome(SCHOOL), "it is still remembered, and heard of again").toBe(false);
  others(REMEMBERED_ADDRESSES - 2, REMEMBERED_ADDRESSES - 1);
  expect([mayCome(SCHOOL), mayCome(ELSEWHERE)]).toEqual([false, true]);
});

describe("where a new guest comes from", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => cleanups.splice(0).forEach((clean) => clean()));

  async function serve(trustProxy: boolean): Promise<number> {
    const server = createHealthHttpServer();
    attachWebSocketGateway(server, new MpWorld({ gateway: { newGuestsPerHour: 1 } }).gateway, { trustProxy });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => server.close());
    return (server.address() as AddressInfo).port;
  }

  /** The first word to a new guest over a real socket: of one behind the proxy, `from`. */
  function firstWord(port: number, clientId: string, from: string): Promise<ServerEvent["type"]> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { "x-forwarded-for": from } });
    cleanups.push(() => socket.close());
    socket.once("open", () => socket.send(JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId })));
    return new Promise((resolve, reject) => {
      socket.once("message", (data) => resolve((JSON.parse(String(data)) as ServerEvent).type));
      socket.once("error", reject);
    });
  }

  it("is what the proxy says", async () => {
    const port = await serve(true);
    expect(await firstWord(port, "a", SCHOOL)).toBe("WELCOME");
    expect(await firstWord(port, "b", SCHOOL)).toBe("ERROR");
    expect(await firstWord(port, "c", ELSEWHERE)).toBe("WELCOME");
  });

  it("is not known on this computer: there is no limit then, and what a stranger says of themselves is not believed", async () => {
    const port = await serve(false);
    for (const clientId of ["a", "b", "c"]) expect(await firstWord(port, clientId, SCHOOL)).toBe("WELCOME");
  });
});
