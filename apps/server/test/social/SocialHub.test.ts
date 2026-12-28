import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ServerEvent, social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LastSeen } from "../../src/social/LastSeen.js";
import { SocialGateway, type SocialConnection } from "../../src/social/SocialGateway.js";
import { circleOf, SocialHub, type Circle, type Ties } from "../../src/social/SocialHub.js";
import { FriendStore } from "../../src/storage/FriendStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { SwitchStore } from "../../src/storage/SwitchStore.js";
import { SwitchService } from "../../src/switches/SwitchService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds } from "../noAccountIds.js";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const PATIENCE = 30_000;

const PEOPLE = ["ann", "ben", "cid", "dan"] as const;
type Name = (typeof PEOPLE)[number];
const idOf = (name: Name): string => `account-${name}`;
const nameOf = (u: string): string => PEOPLE.find((name) => publicKeyOf(idOf(name)) === u) ?? "somebody";

const FRIEND: Ties = { friend: true, mate: false };
const MATE: Ties = { friend: false, mate: true };
const BOTH: Ties = { friend: true, mate: true };

/** A page on the line. `news()` is what it heard since it was last asked, in short words. */
class Page implements SocialConnection {
  readonly sent: (ServerEvent | social.ServerMessage)[] = [];
  closedWith: number | undefined;
  buffered = 0;
  private read = 0;

  constructor(readonly id: string) {}

  send(message: ServerEvent | social.ServerMessage): void {
    this.sent.push(message);
  }

  close(code?: number): void {
    this.closedWith = code;
  }

  bufferedAmount(): number {
    return this.buffered;
  }

  news(): string[] {
    const heard = this.sent.slice(this.read).filter(({ type }) => type.startsWith("SOCIAL_")) as social.ServerMessage[];
    this.read = this.sent.length;
    return heard.flatMap(inWords);
  }
}

function inWords(message: social.ServerMessage): string[] {
  switch (message.type) {
    case "SOCIAL_STATE":
      return [`online: ${message.online.map(({ u }) => nameOf(u)).sort().join(", ") || "nobody"}${message.unread.friends === 0 ? "" : `, ${message.unread.friends} ask`}`];
    case "SOCIAL_PRESENCE":
      if (message.changes.length === 0) return ["nothing at all"];
      return message.changes.map((one) => {
        const seenAt = one.online || one.seenAt === null ? "" : `, seen after ${(one.seenAt - NOW) / 1_000} s`;
        return `${nameOf(one.u)} ${one.online ? "came" : "went"}${one.friend ? "" : ", no friend"}${seenAt}`;
      });
    case "SOCIAL_FRIEND":
      return [`${nameOf(message.player.u)} ${message.kind}, ${message.waiting} ask`];
    case "SOCIAL_SWITCHES":
      return [`off: ${message.off.join(", ") || "nothing"}`];
    default:
      return [message.type];
  }
}

/** Who knows whom, as a database has it. While `hold` is on, an answer waits; it says what was so when it was asked for. */
class Circles {
  readonly asked: string[] = [];
  readonly broken = new Set<string>();
  private readonly ties = new Map<string, Map<string, Ties>>();
  private gate: Promise<void> | undefined;

  tie(one: Name, other: Name, ties: Ties | undefined): this {
    for (const [a, b] of [[one, other], [other, one]] as const) {
      const known = this.ties.get(idOf(a)) ?? new Map<string, Ties>();
      this.ties.set(idOf(a), known);
      if (ties === undefined) known.delete(idOf(b));
      else known.set(idOf(b), ties);
    }
    return this;
  }

  /** Everything that is asked for from now on is answered only after the call of what this gives. */
  hold(): () => Promise<void> {
    let open = (): void => undefined;
    this.gate = new Promise((resolve) => (open = resolve));
    return async () => {
      this.gate = undefined;
      open();
      await settled();
    };
  }

  readonly of = async (userId: string): Promise<Circle> => {
    this.asked.push(userId);
    const answer = new Map(this.ties.get(userId));
    const isBroken = this.broken.has(userId);
    await this.gate;
    if (isBroken) throw new Error(`no answer for ${userId}`);
    return answer;
  };
}

/** What waits for an answer has it after this. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

interface WorldOptions {
  readonly circleOf?: (userId: string) => Promise<Circle>;
  readonly asksFor?: (userId: string) => Promise<number>;
  readonly teamWaits?: (userId: string) => Promise<social.TeamUnread | undefined>;
  readonly seen?: (userId: string, at: number) => Promise<void>;
  readonly isSwitchedOn?: () => boolean;
}

/** The hub behind the real gateway, as `index.ts` puts them together. */
function serve({ circleOf, asksFor, teamWaits, seen, isSwitchedOn }: WorldOptions = {}) {
  const clock = new FakeClock(NOW);
  const circles = new Circles();
  const logged: string[] = [];
  const written: string[] = [];
  const pages: Page[] = [];
  const log = (line: string): void => void logged.push(line);
  const keep = async (userId: string, at: number): Promise<void> => void written.push(`${userId.replace("account-", "")} ${(at - NOW) / 1_000}`);
  const hub = new SocialHub({
    circleOf: circleOf ?? circles.of,
    asksFor: asksFor ?? (async () => 0),
    teamWaits,
    lastSeen: new LastSeen({ store: { seen: seen ?? keep }, clock: clock.now, log }),
    clock: clock.now,
    createScheduler: clock.createScheduler,
    log
  });
  const gateway = new SocialGateway({
    clock: clock.now,
    hub,
    isSwitchedOn,
    resolveAuth: async (token) => ({ userId: idOf(token as Name), publicKey: publicKeyOf(idOf(token as Name)), username: token, avatar: "avatar-03", title: "mushroom" })
  });
  return {
    clock,
    circles,
    hub,
    gateway,
    logged,
    written,
    pages,
    /** A page of `name` comes; what it hears at first is in its `news()`. */
    come: async (name: Name): Promise<Page> => {
      const page = new Page(`page-${pages.length + 1}`);
      pages.push(page);
      gateway.open(page);
      gateway.message(page, JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId: page.id, authToken: name }));
      await settled();
      return page;
    },
    go: (page: Page): void => gateway.close(page),
    /** Time goes by, for the clock and for whatever runs now and then. */
    pass: async (ms: number): Promise<void> => {
      clock.advance(ms);
      await vi.advanceTimersByTimeAsync(ms);
      await settled();
    }
  };
}

/** Clears what the pages have heard so far. */
const heardAll = (...pages: readonly Page[]): void => pages.forEach((page) => void page.news());

beforeEach(() => {
  // Only what runs now and then stands still: databases answer in their own time.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("who hears that an account is online", () => {
  it("its friends, on every device, and nobody else; and it hears who of them is", async () => {
    const { circles, hub, come } = serve();
    circles.tie("ann", "ben", FRIEND).tie("ann", "cid", FRIEND).tie("ben", "dan", FRIEND);
    const [ben, bensPhone, dan] = [await come("ben"), await come("ben"), await come("dan")];
    heardAll(ben, bensPhone, dan);
    const ann = await come("ann");
    expect(ann.news()).toEqual(["online: ben"]);
    expect([ben.news(), bensPhone.news(), dan.news()]).toEqual([["ann came"], ["ann came"], []]);
    expect(PEOPLE.filter((name) => hub.isOnline(idOf(name)))).toEqual(["ann", "ben", "dan"]);
  });

  it("in the words of the protocol, and by no account's id", async () => {
    const { circles, come, go, pass, pages } = serve();
    circles.tie("ann", "ben", FRIEND);
    const ann = await come("ann");
    const ben = await come("ben");
    go(ben);
    await pass(PATIENCE);
    const u = publicKeyOf(idOf("ben"));
    expect(ann.sent.slice(1)).toEqual([
      { type: "SOCIAL_STATE", now: NOW, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } },
      { type: "SOCIAL_PRESENCE", changes: [{ u, friend: true, online: true, place: null }] },
      { type: "SOCIAL_PRESENCE", changes: [{ u, friend: true, online: false, seenAt: null }] }
    ]);
    expectNoAccountIds(pages.flatMap(({ sent }) => sent).map((message) => ({ what: message.type, text: JSON.stringify(message) })), PEOPLE.map(idOf));
  });

  it("a friend hears that it went 30 s after its last device did, and not before", async () => {
    const { circles, hub, come, go, pass } = serve();
    circles.tie("ann", "ben", FRIEND);
    const [ann, ben, bensPhone] = [await come("ann"), await come("ben"), await come("ben")];
    heardAll(ann);
    go(ben);
    await pass(2 * PATIENCE);
    expect(ann.news()).toEqual([]);

    go(bensPhone);
    await pass(PATIENCE - 1);
    expect([ann.news(), hub.isOnline(idOf("ben"))]).toEqual([[], true]);
    await pass(1);
    expect([ann.news(), hub.isOnline(idOf("ben")), hub.onlineSince(idOf("ben"))]).toEqual([["ben went"], false, undefined]);
    expect((await come("ann")).news()).toEqual(["online: nobody"]);
  });

  it("nobody hears of a page that is loaded anew, and the 30 s begin again with the next going", async () => {
    const { circles, hub, come, go, pass } = serve();
    circles.tie("ann", "ben", FRIEND);
    const ann = await come("ann");
    await pass(MINUTE);
    const before = await come("ben");
    heardAll(ann);
    go(before);
    await pass(PATIENCE - 1);
    const after = await come("ben");
    expect(after.news()).toEqual(["online: ann"]);
    await pass(10_000);
    expect(hub.onlineSince(idOf("ben"))).toBe(NOW + MINUTE);

    go(after);
    await pass(PATIENCE - 1);
    expect(ann.news()).toEqual([]);
    await pass(1);
    expect(ann.news()).toEqual(["ben went"]);
  });

  it("a team mate is no friend, and is told the last visit of who went; a friend is not", async () => {
    const { circles, come, go, pass } = serve();
    circles.tie("ann", "ben", MATE).tie("ann", "cid", BOTH).tie("ann", "dan", FRIEND);
    const [ben, cid, dan] = [await come("ben"), await come("cid"), await come("dan")];
    heardAll(ben, cid, dan);
    const ann = await come("ann");
    await pass(MINUTE);
    go(ann);
    await pass(PATIENCE);
    expect(ben.news()).toEqual(["ann came, no friend", "ann went, no friend, seen after 60 s"]);
    expect(cid.news()).toEqual(["ann came", "ann went, seen after 60 s"]);
    expect(dan.news()).toEqual(["ann came", "ann went"]);
  });

  it("a page that has fallen behind and is closed over it keeps nobody else from hearing", async () => {
    const { circles, come } = serve();
    circles.tie("ann", "ben", FRIEND).tie("ann", "cid", FRIEND);
    const [ben, bensPhone, cid] = [await come("ben"), await come("ben"), await come("cid")];
    heardAll(bensPhone, cid);
    ben.buffered = 1_000_000;
    await come("ann");
    expect(ben.closedWith).toBe(4007);
    expect([bensPhone.news(), cid.news()]).toEqual([["ann came"], ["ann came"]]);
  });

  it("its coming and going ask the database once, whatever is said and however many devices it has", async () => {
    const { circles, hub, come, go, pass } = serve();
    circles.tie("ann", "ben", FRIEND);
    await come("ann");
    const [ben, bensPhone] = [await come("ben"), await come("ben")];
    hub.toUser(idOf("ben"), { type: "SOCIAL_PARCEL" });
    go(ben);
    go(bensPhone);
    await pass(PATIENCE - 1);
    go(await come("ben"));
    await pass(10 * MINUTE);
    expect(circles.asked).toEqual([idOf("ann"), idOf("ben")]);
  });
});

describe("news for an account", () => {
  it("reach every device of whom they are for, and nobody else", async () => {
    const { hub, come } = serve();
    const [ann, annsPhone, ben, cid] = [await come("ann"), await come("ann"), await come("ben"), await come("cid")];
    heardAll(ann, annsPhone, ben, cid);
    hub.toUser(idOf("ann"), { type: "SOCIAL_PARCEL" });
    hub.toUsers([idOf("ann"), idOf("ben"), idOf("dan")], { type: "SOCIAL_TEAM_READ", seq: 3 });
    const both = ["SOCIAL_PARCEL", "SOCIAL_TEAM_READ"];
    expect([ann.news(), annsPhone.news(), ben.news(), cid.news()]).toEqual([both, both, ["SOCIAL_TEAM_READ"], []]);
  });

  it("come after the first message, however long the database takes for that one", async () => {
    const { circles, hub, come } = serve();
    circles.tie("ann", "ben", FRIEND);
    await come("ben");
    const answer = circles.hold();
    const [ann, annsPhone] = [await come("ann"), await come("ann")];
    hub.toUser(idOf("ann"), { type: "SOCIAL_PARCEL" });
    expect([ann.news(), annsPhone.news()]).toEqual([[], []]);
    await answer();
    expect([ann.news(), annsPhone.news()]).toEqual([["online: ben", "SOCIAL_PARCEL"], ["online: ben", "SOCIAL_PARCEL"]]);
  });
});

describe("how many ask to be friends", () => {
  const asks = (player: Name, waiting: number, kind: "asked" | "gone" = "asked"): social.ServerMessage => ({
    type: "SOCIAL_FRIEND",
    kind,
    player: { u: publicKeyOf(idOf(player)), name: player, avatar: "avatar-03" },
    waiting
  });

  it("is in the first message of every device, as it was told last, and the database is asked for it once", async () => {
    const askedFor: string[] = [];
    const { hub, come, go, pass } = serve({ asksFor: async (userId) => (askedFor.push(userId), 2) });
    const ann = await come("ann");
    expect([ann.news(), (await come("ann")).news()]).toEqual([["online: nobody, 2 ask"], ["online: nobody, 2 ask"]]);
    hub.toUser(idOf("ann"), asks("ben", 3));
    hub.circleChanged(idOf("ann"));
    await settled();
    expect([ann.news(), (await come("ann")).news()]).toEqual([["ben asked, 3 ask"], ["online: nobody, 3 ask"]]);
    // Within the 30 s the account never went.
    go(ann);
    hub.toUser(idOf("ann"), asks("ben", 0, "gone"));
    expect((await come("ann")).news()).toEqual(["online: nobody"]);
    await pass(MINUTE);
    expect(askedFor).toEqual([idOf("ann")]);
  });

  it("changes while the first message is being got ready: that one is old then, and what follows it is right", async () => {
    let answer = (_asks: number): void => undefined;
    const { hub, come } = serve({ asksFor: () => new Promise((resolve) => (answer = resolve)) });
    const ann = await come("ann");
    hub.toUser(idOf("ann"), asks("ben", 2));
    answer(1);
    await settled();
    expect([ann.news(), (await come("ann")).news()]).toEqual([["online: nobody, 1 ask", "ben asked, 2 ask"], ["online: nobody, 2 ask"]]);
  });

  it("is asked for again when the database did not give it", async () => {
    let isBroken = true;
    const { logged, come, pass } = serve({
      asksFor: async () => {
        if (isBroken) throw new Error("no answer");
        return 1;
      }
    });
    const ann = await come("ann");
    expect([ann.news(), logged.length]).toEqual([[], 1]);
    isBroken = false;
    await pass(15_000);
    expect(ann.news()).toEqual(["online: nobody, 1 ask"]);
  });
});

describe("what waits in the team", () => {
  const unreadOf = (page: Page): unknown => page.sent.flatMap((message) => ("unread" in message ? [message.unread] : [])).at(-1);
  const others = { letters: 0, requests: 0, friends: 2 };
  const [seen, waits] = [{ type: "SOCIAL_TEAM_READ", seq: 5 } as const, { team: 1, teamRequests: 4 }];

  it("is in the first message beside who asks to be friends; every device that comes later is told what was told last", async () => {
    const { hub, come } = serve({ asksFor: async () => 2, teamWaits: async (userId) => (userId === idOf("ann") ? { team: 3, teamRequests: 1 } : undefined) });
    expect(unreadOf(await come("ann"))).toEqual({ ...others, team: 3, teamRequests: 1 });
    expect(unreadOf(await come("ben"))).toEqual({ ...others, team: 0, teamRequests: 0 });
    hub.toUser(idOf("ann"), { ...seen, unread: waits });
    expect(unreadOf(await come("ann"))).toEqual({ ...others, ...waits });
    hub.toUser(idOf("ann"), seen);
    expect(unreadOf(await come("ann"))).toEqual({ ...others, ...waits });
  });

  it("changes while the first message is being got ready: what follows that one is right", async () => {
    let answer = (_waits: social.TeamUnread): void => undefined;
    const { hub, come } = serve({ asksFor: async () => 2, teamWaits: () => new Promise((resolve) => (answer = resolve)) });
    const ann = await come("ann");
    hub.toUser(idOf("ann"), { ...seen, unread: waits });
    answer({ team: 9, teamRequests: 0 });
    await settled();
    expect(ann.sent.flatMap((message) => ("unread" in message ? [message.unread] : []))).toEqual([{ ...others, team: 9, teamRequests: 0 }, waits]);
    expect(unreadOf(await come("ann"))).toEqual({ ...others, ...waits });
  });
});

it("friends and those in the same team are one circle, and who is both is there once", () => {
  expect(circleOf(["ann", "ben"], ["ben", "cid"])).toEqual(new Map([["ann", FRIEND], ["ben", BOTH], ["cid", MATE]]));
  expect(circleOf([], [])).toEqual(new Map());
});

describe("a circle that changes while people are online", () => {
  it("both hear of each other, whichever of them is named, and once", async () => {
    const { circles, hub, come } = serve();
    circles.tie("ann", "cid", FRIEND).tie("ben", "cid", FRIEND);
    const [ann, ben, cid] = [await come("ann"), await come("ben"), await come("cid")];
    heardAll(ann, ben, cid);
    const change = async (ties: Ties | undefined, ...named: readonly Name[]): Promise<string[][]> => {
      circles.tie("ann", "ben", ties);
      named.forEach((name) => hub.circleChanged(idOf(name)));
      await settled();
      return [ann.news(), ben.news()];
    };
    expect(await change(FRIEND, "ann")).toEqual([["ben came"], ["ann came"]]);
    expect(await change(FRIEND, "ann", "ben")).toEqual([[], []]);
    expect(await change(BOTH, "ben")).toEqual([["ben came"], ["ann came"]]);
    // No friends any more, but still in one team: they go on seeing each other.
    expect(await change(MATE, "ann", "ben")).toEqual([["ben came, no friend"], ["ann came, no friend"]]);
    expect(await change(undefined, "ben")).toEqual([["ben went, no friend"], ["ann went, no friend"]]);
    expect(cid.news()).toEqual([]);
  });

  it("one of the two is away as it changes: when they come, both know what is so by then", async () => {
    const { circles, hub, come } = serve();
    circles.tie("ann", "ben", FRIEND);
    const ann = await come("ann");
    circles.tie("ann", "ben", undefined).tie("ann", "cid", FRIEND);
    hub.circleChanged(idOf("ben"));
    hub.circleChanged(idOf("cid"));
    await settled();
    expect(ann.news()).toEqual(["online: nobody"]);
    const [ben, cid] = [await come("ben"), await come("cid")];
    expect([ann.news(), ben.news(), cid.news()]).toEqual([["cid came"], ["online: nobody"], ["online: ann"]]);
  });

  it("one message tells of everybody who is new in it", async () => {
    const { circles, hub, come } = serve();
    const ann = await come("ann");
    for (const name of ["ben", "cid", "dan"] as const) {
      await come(name);
      circles.tie("ann", name, MATE);
    }
    hub.circleChanged(idOf("ann"));
    await settled();
    expect(ann.sent.filter(({ type }) => type === "SOCIAL_PRESENCE")).toHaveLength(1);
    expect(ann.news()).toEqual(["online: nobody", "ben came, no friend", "cid came, no friend", "dan came, no friend"]);
  });

  it("somebody who is no friend any more is not told of a going that was still being waited out", async () => {
    const { circles, hub, come, go, pass } = serve();
    circles.tie("ann", "ben", FRIEND);
    const [ann, ben] = [await come("ann"), await come("ben")];
    heardAll(ann);
    go(ben);
    await pass(10_000);
    circles.tie("ann", "ben", undefined);
    hub.circleChanged(idOf("ann"));
    await settled();
    expect(ann.news()).toEqual(["ben went, no friend"]);
    await pass(PATIENCE);
    expect(ann.news()).toEqual([]);
  });

  it.each([["ann"], ["ben"]] as const)("a friendship that ends while the circle is being read was never there (%s is named)", async (named) => {
    const { circles, hub, come } = serve();
    circles.tie("ann", "ben", FRIEND);
    const ben = await come("ben");
    heardAll(ben);
    const answer = circles.hold();
    const ann = await come("ann");
    circles.tie("ann", "ben", undefined);
    hub.circleChanged(idOf(named));
    await answer();
    expect([ann.news(), ben.news()]).toEqual([["online: nobody"], []]);
  });

  it("an account that is deleted while its circle is being read has not come for anybody", async () => {
    const { circles, hub, gateway, come, pass } = serve();
    circles.tie("ann", "ben", FRIEND).tie("ben", "cid", FRIEND);
    const ben = await come("ben");
    heardAll(ben);
    const answer = circles.hold();
    const [ann] = [await come("ann"), await come("cid")];
    circles.tie("ann", "ben", undefined);
    gateway.disconnectUser(idOf("ann"));
    hub.circleChanged(idOf("ann"));
    await answer();
    await pass(PATIENCE);
    expect(ann.closedWith).toBe(4004);
    expect([ann.news(), ben.news(), hub.isOnline(idOf("ann"))]).toEqual([[], ["cid came"], false]);
  });

  it("two who come at once hear of each other once, whichever circle is read first", async () => {
    const { circles, come } = serve();
    circles.tie("ann", "ben", FRIEND).tie("ben", "cid", FRIEND);
    const cid = await come("cid");
    const answer = circles.hold();
    const [ann, ben] = [await come("ann"), await come("ben")];
    await answer();
    expect([ann.news(), ben.news(), cid.news()]).toEqual([["online: ben"], ["online: ann, cid"], ["online: nobody", "ben came"]]);
  });

  it("who went for good before the circle was read is not told of when it is, but as they come again", async () => {
    const { circles, come, go, pass } = serve();
    circles.tie("ann", "ben", FRIEND).tie("ben", "cid", FRIEND);
    const ben = await come("ben");
    heardAll(ben);
    const answer = circles.hold();
    go(await come("ann"));
    go(await come("cid"));
    await pass(PATIENCE);
    const ann = await come("ann");
    await answer();
    expect([ann.news(), ben.news()]).toEqual([["online: ben"], ["ann came"]]);
  });
});

describe("a database that does not answer", () => {
  it("is asked again 15 s later; the others do not wait, and the log names nobody", async () => {
    const { circles, logged, come, pass } = serve();
    circles.tie("ann", "ben", FRIEND);
    circles.broken.add(idOf("ann"));
    const [ann, ben] = [await come("ann"), await come("ben")];
    expect([ann.news(), ben.news()]).toEqual([[], ["online: ann"]]);
    expect(logged).toEqual(["[social] who knows whom could not be read for 1 of those online, and is asked for again (Error)"]);

    circles.broken.clear();
    await pass(15_000);
    expect([ann.news(), ben.news()]).toEqual([["online: ben"], []]);
    await pass(MINUTE);
    expect(circles.asked).toEqual([idOf("ann"), idOf("ben"), idOf("ann")]);
  });

  it("is asked for one account at a time, however many come at once", async () => {
    let [open, most] = [0, 0];
    const { come } = serve({
      circleOf: async () => {
        most = Math.max(most, (open += 1));
        await settled();
        open -= 1;
        return new Map();
      }
    });
    const pages = await Promise.all(PEOPLE.map(come));
    await vi.waitFor(() => expect(pages.map((page) => page.sent.length)).toEqual([2, 2, 2, 2]));
    expect(most).toBe(1);
  });
});

describe("when an account was last here", () => {
  it("is written as its last device goes, and every five minutes while one is there", async () => {
    const { written, come, go, pass } = serve();
    const [ann, annsPhone] = [await come("ann"), await come("ann")];
    await come("ben");
    await pass(MINUTE);
    go(ann);
    await settled();
    expect(written).toEqual([]);
    go(annsPhone);
    await settled();
    expect(written).toEqual(["ann 60"]);

    // It comes and goes within a minute: written again, though it was written a moment ago.
    await pass(10_000);
    go(await come("ann"));
    await settled();
    expect(written.splice(0)).toEqual(["ann 60", "ann 70"]);

    await pass(5 * MINUTE);
    expect(written.splice(0)).toEqual(["ben 370"]);
    await pass(5 * MINUTE);
    expect(written).toEqual(["ben 670"]);
  });

  it("is not written again for what they ask of the server in the five minutes after, and is for whom the five minutes are over", async () => {
    let minute = 0;
    const kept: string[] = [];
    const lastSeen = new LastSeen({
      store: { seen: async (userId, at) => void kept.push(`${userId} ${at / MINUTE}`) },
      clock: () => minute * MINUTE,
      log: () => undefined
    });
    lastSeen.saw("ann");
    minute = 1;
    lastSeen.saw("ben");
    minute = 4;
    await lastSeen.now(["ann"]);
    minute = 7;
    lastSeen.saw("ann");
    lastSeen.saw("ben");
    expect(kept).toEqual(["ann 0", "ben 1", "ann 4", "ben 7"]);
  });

  it("is written for many a few at a time, and one that fails keeps nobody from it", async () => {
    let [open, most] = [0, 0];
    const kept: string[] = [];
    const logged: string[] = [];
    const lastSeen = new LastSeen({
      store: {
        seen: async (userId) => {
          most = Math.max(most, (open += 1));
          await settled();
          open -= 1;
          if (userId === "account-3") throw new Error(`no row for ${userId}`);
          kept.push(userId);
        }
      },
      clock: () => NOW,
      log: (line) => logged.push(line)
    });
    const many = Array.from({ length: 11 }, (_, at) => `account-${at}`);
    await Promise.all([lastSeen.now(many.slice(0, 6)), lastSeen.now(many.slice(6))]);
    expect(kept.sort()).toEqual(many.filter((userId) => userId !== "account-3").sort());
    expect(most).toBe(4);
    expect(logged).toEqual(["[social] when an account was last here was not kept (Error)"]);
  });
});

describe("the server stops", () => {
  it("everybody there is written, and it waits also for who has just gone", async () => {
    const waiting: (() => void)[] = [];
    const written: string[] = [];
    const { hub, clock, come, go } = serve({
      seen: (userId) => new Promise((resolve) => waiting.push(() => (written.push(userId), resolve())))
    });
    const ann = await come("ann");
    await come("ben");
    go(ann);
    let stopped = false;
    const stopping = hub.stop().then(() => (stopped = true));
    for (const count of [1, 2]) {
      await settled();
      expect([waiting.length, stopped]).toEqual([count, false]);
      waiting.at(-1)!();
    }
    await stopping;
    expect(written).toEqual([idOf("ann"), idOf("ben")]);
    expect([clock.pendingTimers(), vi.getTimerCount()]).toEqual([0, 0]);
  });

  it("while a circle is read: it waits for the answer, asks for no other, and nobody hears any more", async () => {
    const { circles, written, hub, come, go, pass } = serve();
    circles.tie("ann", "ben", FRIEND);
    const ben = await come("ben");
    heardAll(ben);
    const answer = circles.hold();
    const [ann] = [await come("ann"), await come("cid")];
    let stopped = false;
    const stopping = hub.stop().then(() => (stopped = true));
    await settled();
    expect([written, stopped]).toEqual([["ben 0", "ann 0", "cid 0"], false]);
    await answer();
    await stopping;
    go(ann);
    await pass(10 * MINUTE);
    expect(circles.asked).toEqual([idOf("ben"), idOf("ann")]);
    expect([ann.news(), ben.news(), written.length]).toEqual([[], [], 3]);
  });
});

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
const openSqlite = async () => {
  const dir = mkdtempSync(join(tmpdir(), "social-hub-"));
  const storage = new SqliteStorage({ filename: join(dir, "game.sqlite") });
  const drop = async () => {
    await storage.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { storage, drop };
};
const openPostgres = async () => {
  const schema = await createTestSchema("social_hub");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("on $name", ({ open, available }) => {
  describe.runIf(available)("with the friends and the switches it keeps", () => {
    let storage: SqliteStorage | PostgresStorage;
    let friends: FriendStore;
    let drop: () => Promise<void>;

    beforeEach(async () => {
      ({ storage, drop } = await open());
      friends = new FriendStore(storage);
      for (const name of PEOPLE) {
        await storage.createUser({ id: idOf(name), username: name, usernameNorm: name, passwordHash: "x", avatar: "avatar-01", createdAt: NOW, updatedAt: NOW });
      }
    });

    afterEach(() => drop());

    const circleOf = async (userId: string): Promise<Circle> => new Map((await friends.friendsOf(userId)).map((friend) => [friend, FRIEND]));
    const befriend = async (one: Name, other: Name): Promise<void> => {
      await friends.ask(idOf(one), idOf(other), NOW);
      await friends.ask(idOf(other), idOf(one), NOW);
    };
    /** All of them have their first message, and so know who of the others is here. */
    const greeted = (...pages: readonly Page[]): Promise<void> =>
      vi.waitFor(() => expect(pages.filter(({ sent }) => !sent.some(({ type }) => type === "SOCIAL_STATE"))).toEqual([]));

    it("who is blocked hears what they would hear of the end of a friendship, and a stranger who is blocked hears nothing", async () => {
      await befriend("ann", "ben");
      await befriend("ann", "cid");
      await friends.ask(idOf("dan"), idOf("ann"), NOW);
      const { hub, come } = serve({ circleOf });
      const [ann, ben, cid, dan] = [await come("ann"), await come("ben"), await come("cid"), await come("dan")];
      await greeted(ann, ben, cid, dan);
      heardAll(ben, cid, dan);

      const hears = (page: Page, ...words: readonly string[]): Promise<void> => vi.waitFor(() => expect(page.news()).toEqual(words));
      await friends.remove(idOf("ann"), idOf("ben"), NOW);
      hub.circleChanged(idOf("ann"));
      await hears(ben, "ann went, no friend");
      await friends.block(idOf("ann"), idOf("cid"), NOW);
      hub.circleChanged(idOf("ann"));
      await hears(cid, "ann went, no friend");
      await friends.block(idOf("ann"), idOf("dan"), NOW);
      hub.circleChanged(idOf("ann"));
      await befriend("ann", "ben");
      hub.circleChanged(idOf("ben"));
      await hears(ben, "ann came");
      expect([cid.news(), dan.news()]).toEqual([[], []]);
    });

    it("the friends of an account that is deleted see it go at once", async () => {
      await befriend("ann", "ben");
      const { hub, gateway, come } = serve({ circleOf });
      const [ann, ben] = [await come("ann"), await come("ben")];
      await greeted(ann, ben);
      heardAll(ann, ben);
      expect(await storage.hardDeleteUser(idOf("ann"))).toBe("deleted");
      gateway.disconnectUser(idOf("ann"));
      hub.circleChanged(idOf("ann"));
      await vi.waitFor(() => expect(ben.news()).toEqual(["ann went, no friend"]));
    });

    it("a switch that is turned reaches every open page, and one that turns the line off closes it after", async () => {
      const switches = new SwitchService({ store: new SwitchStore(storage), clock: () => NOW, log: () => undefined });
      await switches.start();
      const { hub, gateway, circles, written, come, pass } = serve({ isSwitchedOn: () => switches.isOn("social") });
      switches.onChange((off) => {
        hub.switched(off);
        if (off.includes("social")) gateway.switchOff();
      });
      circles.tie("ann", "ben", FRIEND);
      const ann = await come("ann");
      await switches.set("inviteBonus", false, "a try", {});
      expect(ann.news()).toEqual(["online: nobody", "off: inviteBonus"]);

      // ben is still connecting: his circle is being read.
      const answer = circles.hold();
      const ben = await come("ben");
      await switches.set("social", false, "a try", {});
      const words = "off: social, inviteBonus";
      expect([ann.news(), ann.closedWith, ben.news(), ben.closedWith]).toEqual([[words], 4008, [words], 4008]);
      await answer();
      await pass(PATIENCE);
      expect([ann.news(), ben.news(), written]).toEqual([[], [], ["ann 0", "ben 0"]]);
      expect([hub.isOnline(idOf("ann")), hub.isOnline(idOf("ben"))]).toEqual([false, false]);
      expect((await come("cid")).closedWith).toBe(4008);
      await switches.stop();
    });
  });
});
