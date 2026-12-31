import { cup, maxIdentifierLength } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { cupGateway } from "../../src/cup/cupGateway.js";
import { CupLive, RING_SIZE, SNAPSHOTS_PER_STEP, type CupLiveDeps } from "../../src/cup/CupLive.js";
import { CUP_SLOW_CLIENT_BYTES } from "../../src/cup/CupTables.js";
import type { PlayersQuery } from "../../src/cup/PostgresCupLiveStore.js";
import { GATEWAY_CLOSE } from "../../src/net/gatewayEvents.js";
import { NetWorld, type Client } from "./netWorld.js";
import { publicKeyOf } from "./keys.js";

/**
 * The live topics behind the real gateway, as a `cup1` client sees them: it
 * says HELLO, subscribes, and reads the frames it is sent. The rows are kept
 * here and changed by the test; the tables are the world's real live tables.
 */

const START = Date.parse("2026-12-19T08:00:00Z");
const CUP_ID = "cup-2026-W51";
const RUNNING: cup.Cup = { ...cup.newCup(Date.parse("2026-12-16T12:00:00Z")), state: "running", rev: 3, seedCommitment: "c0ffee" };
const PEOPLE = ["ann", "ben", "cid", "dan", "eve", "fay", "gus", "hal"];

type Message = cup.LiveServerMessage;
type Snapshot = cup.LiveSnapshotMessage;
type Delta = cup.LiveDeltaMessage;

function table(tableNo: number, people: readonly string[], state: cup.TableFact["state"] = "running"): cup.TableFact {
  const at = (userId: string): cup.SeatFact => ({ userId, publicKey: publicKeyOf(userId), points: 0, exactBids: 0, lastRoundPoints: 0, place: null, advanced: null });
  return { stage: 0, tableNo, state, round: 0, seats: [at(people[0]!), at(people[1]!), at(people[2]!), at(people[3]!)] };
}

/** The rows of a cup of eight in its heats, two tables, one runner-up goes through. */
class Rows {
  current: cup.Cup | undefined = RUNNING;
  played: cup.PlayedFacts = {
    cupId: CUP_ID,
    state: "running",
    stages: [
      { index: 0, rule: "heats", players: 8, tables: 2, lucky: 2, rounds: 3, state: "running", startsAt: START },
      { index: 1, rule: "final", players: 4, tables: 1, lucky: 0, rounds: 40, state: "pending", startsAt: null }
    ],
    tables: [table(1, PEOPLE.slice(0, 4)), table(2, PEOPLE.slice(4))],
    players: PEOPLE.map((userId) => ({ userId, name: `Name of ${userId}`, avatar: "avatar-03", state: "playing" }))
  };
  balances = new Map(PEOPLE.map((userId) => [userId, 1_000]));
  failing = false;
  /** Called as the balances are read: time that passes there passes between the first read of a tick and the last. */
  onBalances = (): void => {};
  /** What was given to the cup in all; ann gave 50 000 of it. */
  donated: cup.DonationAmount | undefined;
  /** How many patrons were asked for, each time they were. */
  readonly patronReads: (number | undefined)[] = [];
  /** The cup that was settled last, if any. */
  last: cup.OverCup | undefined;
  /** How many times the rows were read, and the champions. */
  reads = 0;
  championReads = 0;
  championsLeft = 1;
  readonly asked: PlayersQuery[] = [];

  deps(): Pick<CupLiveDeps, "store" | "rows" | "balance"> {
    const fail = (): void => {
      if (this.failing) throw Object.assign(new Error("SECRET-IN-MESSAGE ann"), { code: "57P01" });
    };
    return {
      store: {
        currentCup: async () => {
          fail();
          this.reads += 1;
          return this.current;
        },
        field: async () => ({ entries: 8, checkedIn: 8, donated: this.donated }),
        donatedBy: async (_cupId, userIds) => new Map(userIds.filter((userId) => userId === "ann").map((userId) => [userId, cup.donationAmount(50_000)])),
        patrons: async (_cupId, limit) => {
          this.patronReads.push(limit);
          return { count: 9, top: [{ publicKey: publicKeyOf("ann"), name: "Ann", avatar: "avatar-03", amount: 250_000 }] };
        },
        lastSettled: async () => this.last,
        accounts: async (cupId, userIds) =>
          new Map(
            userIds.map((userId): [string, cup.AccountInCup] => [
              userId,
              cupId === CUP_ID
                ? { entry: { attempt: 1, state: "playing" }, payment: undefined, standing: { kind: "playing", stage: 0, tableNo: PEOPLE.indexOf(userId) < 4 ? 1 : 2 }, prize: undefined }
                : { entry: { attempt: 1, state: "finalist" }, payment: undefined, standing: { kind: "finalist", place: 2 }, prize: 110_000 }
            ])
          )
      },
      rows: {
        played: async () => this.played,
        balances: async (userIds) => {
          this.onBalances();
          return new Map([...this.balances].filter(([userId]) => userIds.includes(userId)));
        },
        players: async (query) => {
          fail();
          this.asked.push(query);
          return { rows: [{ u: publicKeyOf("ann"), n: "Name of ann", a: "avatar-03", state: "playing", stage: 0, tableNo: 1, place: null }], next: publicKeyOf("ann") };
        },
        champions: async () => {
          fail();
          this.championReads += 1;
          if (this.championsLeft === 0) {
            return [{ userId: null, row: { ...cup.GONE_PLAYER, cupId: "cup-2026-W50", localStart: "2026-12-12T10:00", timeZone: "Europe/Riga", fieldSize: 9, prize: 220_000 } }];
          }
          return [
            {
              userId: "zed",
              row: { cupId: "cup-2026-W50", localStart: "2026-12-12T10:00", timeZone: "Europe/Riga", fieldSize: 9, u: publicKeyOf("zed"), n: "Zed", a: "avatar-09", prize: 220_000 }
            }
          ];
        },
        championsLeft: async () => this.championsLeft
      },
      balance: async () => 77
    };
  }

  /** Points written for a table that is done. */
  finish(tableNo: number, points: readonly number[]): void {
    this.played = {
      ...this.played,
      tables: this.played.tables.map((row) =>
        row.tableNo !== tableNo
          ? row
          : {
              ...row,
              state: "complete",
              round: 3,
              seats: [0, 1, 2, 3].map((seat) => ({ ...row.seats[seat]!, points: points[seat]!, place: seat + 1 })) as unknown as cup.Four<cup.SeatFact>
            }
      )
    };
  }
}

describe("the cup's live topics over the socket", () => {
  let world: NetWorld;
  let rows: Rows;
  let live: CupLive;
  let logged: string[];
  let best: readonly cup.BestPlayer[] | undefined;
  /** The snapshot queue's next steps, run by the test. */
  let steps: (() => void)[];

  beforeEach(() => {
    rows = new Rows();
    logged = [];
    best = undefined;
    steps = [];
    world = new NetWorld({
      startAt: START + 60_000,
      extension: (tables, clock) => {
        live = new CupLive({ ...rows.deps(), tables, best: () => best, clock: clock.now, log: (line) => logged.push(line), defer: (step) => steps.push(step) });
        return cupGateway(tables, live);
      }
    });
  });

  const messages = (client: Client): Message[] =>
    client.frames.map((frame) => JSON.parse(frame) as Message).filter((frame) => ["CUP_SNAPSHOT", "CUP_DELTA", "CUP_PLAYERS_PAGE", "CUP_CHAMPIONS_LIST", "CUP_LIVE_ERROR"].includes(frame.type));
  const snapshots = (client: Client, topic?: cup.LiveTopic): Snapshot[] =>
    messages(client).filter((frame): frame is Snapshot => frame.type === "CUP_SNAPSHOT" && (topic === undefined || frame.topic === topic));
  const deltas = (client: Client, topic?: cup.LiveTopic): Delta[] =>
    messages(client).filter((frame): frame is Delta => frame.type === "CUP_DELTA" && (topic === undefined || frame.topic === topic));

  /** What a client that applies everything it was sent holds of a topic: a snapshot, then each delta from the version it holds. */
  function held(client: Client, topic: cup.LiveTopic, from?: { v: number; data: unknown }): { v: number; data: unknown } | undefined {
    let state = from;
    for (const frame of messages(client)) {
      if (frame.type === "CUP_SNAPSHOT" && frame.topic === topic) {
        state = { v: frame.v, data: frame.data };
      } else if (frame.type === "CUP_DELTA" && frame.topic === topic) {
        expect(state?.v, "a delta from a version the client does not hold").toBe(frame.from);
        state = { v: frame.v, data: cup.applyOps(state!.data, frame.ops) };
      }
    }
    return state;
  }

  async function subscribed(userId: string | undefined, topics: readonly string[], have?: Record<string, number>): Promise<Client> {
    const client = await world.connect(userId);
    client.say({ type: "CUP_SUBSCRIBE", topics, ...(have !== undefined ? { have } : {}) });
    return client;
  }

  /** One second of the server: the tick, and every step of the snapshot queue it asked for. */
  async function second(): Promise<void> {
    world.clock.advance(1_000);
    await live.tick();
    drain();
  }

  function drain(): void {
    while (steps.length > 0) steps.shift()!();
  }

  it("sends a subscribed topic whole, then its changes, and the client's copy is the server's", async () => {
    const ann = await subscribed("ann", ["summary", "stage:0", "race"]);
    expect(snapshots(ann)).toEqual([]);

    await second();
    const [summary] = snapshots(ann, "summary");
    expect(summary?.data).toMatchObject({ cup: { id: CUP_ID, state: "running" }, played: { current: 0, stages: [{ name: "heats", rounds: 3 }, { name: "final" }] } });
    expect(snapshots(ann).map((frame) => frame.topic).sort()).toEqual(["race", "stage:0", "summary"]);
    expect(summary!.now).toBe(world.clock.now());

    rows.finish(1, [50, 40, 30, 20]);
    await second();
    expect(deltas(ann).map((frame) => frame.topic).sort()).toEqual(["race", "stage:0", "summary"]);
    expect(deltas(ann, "stage:0")[0]?.ops).toEqual([{ p: ["tables", 0], v: expect.objectContaining({ no: 1, st: "done" }) }]);

    const late = await subscribed("ben", ["summary", "stage:0", "race"]);
    await second();
    for (const topic of ["summary", "stage:0", "race"] as const) {
      expect(held(ann, topic)).toEqual(held(late, topic));
    }
  });

  it("tells everybody who plays best, a change of it alone, and nothing once nobody is told any more", async () => {
    const [ann, guest] = [await subscribed("ann", ["summary"]), await subscribed(undefined, ["summary"])];
    const seen = (client: Client): unknown => (held(client, "summary")!.data as cup.SummaryTopic).played!.best;
    await second();
    expect(seen(ann)).toBeUndefined();
    best = [{ u: publicKeyOf("ben"), n: "Name of ben", a: "avatar-03", lost: 0.4 }];
    await second();
    expect([seen(ann), seen(guest)]).toEqual([best, best]);
    best = [{ ...best[0]!, lost: 0.3 }];
    await second();
    expect(deltas(ann, "summary").at(-1)!.ops).toEqual([{ p: ["played", "best", 0, "lost"], v: 0.3 }]);
    best = undefined;
    await second();
    expect([seen(ann), seen(guest)]).toEqual([undefined, undefined]);
  });

  it("tells everyone what was donated, and only who gave it what they gave", async () => {
    const [ann, ben] = [await subscribed("ann", ["me", "summary"]), await subscribed("ben", ["me", "summary"])];
    const seen = (client: Client): unknown[] => [
      (held(client, "summary")!.data as cup.SummaryTopic).cup.donated,
      (held(client, "me")!.data as cup.MeTopic).account.donated
    ];
    await second();
    expect([seen(ann), seen(ben)]).toEqual([[undefined, undefined], [undefined, undefined]]);
    // A cup nobody gave to costs no read of its patrons, and says nothing of them.
    expect(rows.patronReads).toEqual([]);
    expect(ann.frames.concat(ben.frames).filter((frame) => frame.includes("patron"))).toEqual([]);

    rows.donated = cup.donationAmount(300_000);
    await second();
    expect([seen(ann), seen(ben)]).toEqual([[300_000, 50_000], [300_000, undefined]]);
    expect((held(ben, "summary")!.data as cup.SummaryTopic).cup.patrons).toEqual({
      count: 9,
      top: [{ publicKey: publicKeyOf("ann"), name: "Ann", avatar: "avatar-03", amount: 250_000 }]
    });
    expect(rows.patronReads).toEqual([cup.TOP_PATRONS]);
  });

  it("sends no topic and no change to a connection that did not name `cup1`", async () => {
    const plain = await world.connect("ann", { cup: false });
    plain.say({ type: "CUP_SUBSCRIBE", topics: ["summary"] });
    await subscribed("ben", ["summary"]);
    await second();
    rows.finish(1, [50, 40, 30, 20]);
    await second();
    expect(messages(plain)).toEqual([]);
  });

  it("sends a topic's changes of one second as one delta, made once for every connection", async () => {
    const ann = await subscribed("ann", ["stage:0"]);
    const ben = await subscribed(undefined, ["stage:0"]);
    await second();
    rows.finish(1, [50, 40, 30, 20]);
    rows.finish(2, [9, 8, 7, 6]);
    await second();
    await second();
    expect(deltas(ann, "stage:0")).toHaveLength(1);
    const sent = (client: Client): string[] => client.frames.filter((frame) => frame.includes('"CUP_DELTA"'));
    expect(sent(ben)).toEqual(sent(ann));
  });

  it("sends a connection that comes back with `have` exactly the deltas it missed, and nothing when it missed none", async () => {
    const ann = await subscribed("ann", ["stage:0", "summary"]);
    // Someone else stays, so the topics go on while ann is away.
    await subscribed(undefined, ["stage:0", "summary"]);
    await second();
    const had = held(ann, "stage:0")!;
    const hadSummary = held(ann, "summary")!;
    ann.drop();
    rows.finish(1, [50, 40, 30, 20]);
    await second();
    rows.finish(2, [9, 8, 7, 6]);
    await second();

    const back = await subscribed("ann", ["stage:0", "summary"], { "stage:0": had.v, summary: hadSummary.v });
    expect(deltas(back, "stage:0").map((frame) => frame.from)).toEqual([had.v, expect.any(Number)]);
    const watcher = await subscribed("ben", ["stage:0", "summary"]);
    await second();
    expect(snapshots(back)).toEqual([]);
    expect(held(back, "stage:0", had)).toEqual(held(watcher, "stage:0"));
    expect(held(back, "summary", hadSummary)).toEqual(held(watcher, "summary"));

    const current = held(watcher, "stage:0")!;
    const upToDate = await subscribed("cid", ["stage:0"], { "stage:0": current.v });
    drain();
    expect(messages(upToDate)).toEqual([]);
  });

  it("sends the topic whole to a connection whose version is not in the ring, or from before a restart", async () => {
    const ann = await subscribed("ann", ["stage:0"]);
    await second();
    const had = held(ann, "stage:0")!;
    for (let round = 1; round <= RING_SIZE + 1; round += 1) {
      rows.played = { ...rows.played, tables: rows.played.tables.map((row) => (row.tableNo === 2 ? { ...row, round } : row)) };
      await second();
    }
    const back = await subscribed("ann", ["stage:0"], { "stage:0": had.v });
    drain();
    expect(deltas(back)).toEqual([]);
    expect(snapshots(back, "stage:0")).toHaveLength(1);

    const stranger = await subscribed("ben", ["stage:0"], { "stage:0": 12 });
    drain();
    expect(snapshots(stranger, "stage:0")).toHaveLength(1);
    // Versions start at the boot instant: one from a server that ran before is never taken for one of this one.
    expect(had.v).toBeGreaterThan((START + 60_000) * 1000);
  });

  it("tells `me` to the account itself and to no one else, and a guest is refused it but sent the rest", async () => {
    const ann = await subscribed("ann", ["me"]);
    const annAgain = await subscribed("ann", ["me"]);
    const eve = await subscribed("eve", ["me"]);
    const guest = await subscribed(undefined, ["me", "summary"]);
    await second();

    const mine = snapshots(ann, "me");
    expect(mine).toHaveLength(1);
    expect(mine[0]?.data).toMatchObject({ status: { phase: "running", player: { code: "playing", tableNo: 1 } }, account: { balance: 1_000 }, seat: { stage: 0, tableNo: 1, seat: 0 } });
    expect(snapshots(annAgain, "me")).toEqual(mine);
    expect(snapshots(eve, "me")[0]?.data).toMatchObject({ seat: { tableNo: 2, seat: 0 } });
    expect(eve.frames.join("")).not.toContain('"seat":{"stage":0,"tableNo":1');
    expect(messages(guest).filter((frame) => frame.type === "CUP_LIVE_ERROR")).toEqual([{ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_SIGN_IN_REQUIRED" }]);
    expect(snapshots(guest, "me")).toEqual([]);
    expect(snapshots(guest, "summary")).toHaveLength(1);

    // `me` is sent whole when it changes, and not when it does not.
    await second();
    expect(snapshots(ann, "me")).toHaveLength(1);
    rows.balances.set("ann", 5);
    await second();
    expect(snapshots(ann, "me").at(-1)?.data).toMatchObject({ account: { balance: 5 } });
    expect(snapshots(eve, "me")).toHaveLength(1);
  });

  it("asks the wallet for the balance of an account that has no balance row yet", async () => {
    rows.balances.delete("ann");
    const ann = await subscribed("ann", ["me"]);
    await second();
    expect(snapshots(ann, "me")[0]?.data).toMatchObject({ account: { balance: 77 } });
  });

  it("stops sending a topic the connection no longer names, and sends one it newly names whole", async () => {
    const ann = await subscribed("ann", ["summary", "stage:0"]);
    await second();
    ann.say({ type: "CUP_SUBSCRIBE", topics: ["stage:0", "stage:1"] });
    drain();
    rows.finish(1, [50, 40, 30, 20]);
    rows.current = { ...RUNNING, rev: 4 };
    await second();
    expect(snapshots(ann, "stage:1")).toEqual([expect.objectContaining({ data: null })]);
    expect(snapshots(ann, "stage:0")).toHaveLength(1);
    expect(deltas(ann, "summary")).toEqual([]);
    expect(deltas(ann, "stage:0")).toHaveLength(1);
  });

  it("sends topics whole to fifty connections at a step, and none of them a delta before its snapshot", async () => {
    await subscribed("ann", ["summary"]);
    await second();
    const many: Client[] = [];
    for (let index = 0; index < SNAPSHOTS_PER_STEP * 2 + 10; index += 1) {
      many.push(await subscribed(undefined, ["stage:0"]));
    }
    expect(many.filter((client) => snapshots(client).length > 0)).toHaveLength(0);
    steps.shift()!();
    expect(many.filter((client) => snapshots(client).length > 0)).toHaveLength(SNAPSHOTS_PER_STEP);
    rows.finish(1, [50, 40, 30, 20]);
    world.clock.advance(1_000);
    await live.tick();
    expect(many.filter((client) => deltas(client).length > 0)).toHaveLength(SNAPSHOTS_PER_STEP);
    drain();
    expect(many.every((client) => snapshots(client, "stage:0").length === 1)).toBe(true);
    const latest = held(many.at(-1)!, "stage:0");
    expect(many.every((client) => JSON.stringify(held(client, "stage:0")) === JSON.stringify(latest))).toBe(true);
  });

  it("closes a connection too far behind, to come back for what it missed", async () => {
    const ann = await subscribed("ann", ["stage:0"]);
    await second();
    ann.buffered = CUP_SLOW_CLIENT_BYTES + 1;
    rows.finish(1, [50, 40, 30, 20]);
    await second();
    expect(ann.closedWith?.code).toBe(GATEWAY_CLOSE.resync);
    expect(deltas(ann)).toEqual([]);
  });

  it("shows a live table's points, marks and watchers over its rows", async () => {
    const key = world.open({ cupId: CUP_ID, stage: 0, tableNo: 2, people: PEOPLE.slice(4), startsIn: 5_000 });
    // A table of another cup on this server is no table of this one.
    world.open({ cupId: "cup-2026-W01", stage: 0, tableNo: 1, people: PEOPLE.slice(0, 4), startsIn: 5_000 });
    const ann = await subscribed("ann", ["stage:0"]);
    await second();
    expect(held(ann, "stage:0")?.data).toMatchObject({ tables: [{ no: 1, st: "play" }, { no: 2, st: "wait", w: 0, r: 0 }] });
    const watcher = await world.connect("zed");
    expect(watcher.watch(key).ok).toBe(true);
    const eve = await world.connect("eve");
    world.clock.advance(5_000);
    await second();
    const shown = held(ann, "stage:0")?.data as cup.StageTopic;
    expect(shown.tables[1]).toMatchObject({ no: 2, st: "play", r: 1, w: 1 });
    expect(shown.tables[1]?.s.map((seat) => (seat.p === null ? null : seat.off))).toEqual([undefined, true, true, true]);
    expect(JSON.stringify(shown)).not.toContain("hand");
    eve.drop();
    await second();
    expect((held(ann, "stage:0")?.data as cup.StageTopic).tables[1]?.s.map((seat) => (seat.p === null ? null : seat.off))).toEqual([true, true, true, true]);
  });

  it("answers a page of players and the champions, and says when they cannot be read without naming anyone", async () => {
    const ann = await world.connect("ann");
    ann.say({ type: "CUP_PLAYERS", requestId: "p1", q: "an", filter: "in", cursor: "ben" });
    ann.say({ type: "CUP_CHAMPIONS", requestId: "c1" });
    const guest = await world.connect(undefined);
    guest.say({ type: "CUP_PLAYERS", requestId: "p2" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(rows.asked).toEqual([
      { q: "an", filter: "in", cursor: "ben", limit: cup.PLAYERS_PAGE_SIZE },
      { q: "", filter: "all", cursor: undefined, limit: cup.PLAYERS_PAGE_SIZE }
    ]);
    expect(messages(ann)).toEqual([
      { type: "CUP_PLAYERS_PAGE", requestId: "p1", rows: [{ u: publicKeyOf("ann"), n: "Name of ann", a: "avatar-03", state: "playing", stage: 0, tableNo: 1, place: null }], next: publicKeyOf("ann") },
      { type: "CUP_CHAMPIONS_LIST", requestId: "c1", rows: [expect.objectContaining({ cupId: "cup-2026-W50", u: publicKeyOf("zed"), prize: 220_000 })] }
    ]);
    expect(messages(guest)).toHaveLength(1);

    rows.failing = true;
    ann.say({ type: "CUP_PLAYERS", requestId: "p3" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(messages(ann).at(-1)).toEqual({ type: "CUP_LIVE_ERROR", requestId: "p3", code: "CUP_LIVE_UNAVAILABLE" });
    await subscribed("ann", ["summary"]);
    await second();
    expect(logged).toEqual(["[cup] live list not read: Error 57P01", "[cup] live topics not refreshed: Error 57P01"]);
  });

  it("refuses a request it cannot read, and more than five a second", async () => {
    const ann = await world.connect("ann");
    ann.say({ type: "CUP_SUBSCRIBE", topics: ["hands"] });
    ann.say({ type: "CUP_PLAYERS", requestId: "p1", filter: "bots" });
    for (let index = 0; index < 4; index += 1) ann.say({ type: "CUP_SUBSCRIBE", topics: ["summary"] });
    const codes = (): (string | undefined)[] => messages(ann).flatMap((frame) => (frame.type === "CUP_LIVE_ERROR" ? [frame.code] : []));
    expect(codes()).toEqual(["CUP_LIVE_BAD_REQUEST", "CUP_LIVE_BAD_REQUEST", "CUP_LIVE_RATE_LIMITED"]);
    expect(messages(ann).find((frame) => frame.type === "CUP_LIVE_ERROR" && frame.code === "CUP_LIVE_BAD_REQUEST")).toEqual({ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_BAD_REQUEST" });
    const errors = messages(ann).filter((frame) => frame.type === "CUP_LIVE_ERROR");
    expect(errors[1]).toEqual({ type: "CUP_LIVE_ERROR", requestId: "p1", code: "CUP_LIVE_BAD_REQUEST" });
    world.clock.advance(200);
    ann.say({ type: "CUP_SUBSCRIBE", topics: ["summary"] });
    expect(codes()).toHaveLength(3);
    world.clock.advance(200);
    ann.say({ type: "CUP_PLAYERS", requestId: "x".repeat(maxIdentifierLength + 1) });
    expect(messages(ann).at(-1)).toEqual({ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_BAD_REQUEST" });
    world.clock.advance(200);
    ann.say({ type: "CUP_PLAYERS", requestId: "" });
    expect(messages(ann).at(-1)).toEqual({ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_BAD_REQUEST" });
  });

  it("reads the rows once however often it is ticked while a tick runs, and sends nothing while no cup is current", async () => {
    const ann = await subscribed("ann", ["summary"]);
    await Promise.all([live.tick(), live.tick(), live.tick()]);
    expect(rows.reads).toBe(1);
    rows.current = undefined;
    rows.played = { ...rows.played, tables: [] };
    await second();
    drain();
    expect(snapshots(ann)).toHaveLength(1);
    expect(deltas(ann)).toEqual([]);
    expect(logged).toEqual([]);
  });

  it("tells an account where it came in the cup that was settled last", async () => {
    rows.last = {
      id: "cup-2026-W50",
      localStart: "2026-12-12T10:00",
      timeZone: "Europe/Riga",
      startsAt: START - 7 * 24 * 3_600_000,
      entryFee: 20_000,
      guarantee: 200_000,
      field: { entries: 9, checkedIn: 9 },
      state: "paid",
      seedCommitment: "aa",
      seed: "bb",
      places: [{ place: 2, publicKey: publicKeyOf("ann"), name: "Name of ann", prize: 110_000 }]
    };
    const ann = await subscribed("ann", ["me", "summary"]);
    await second();
    expect(snapshots(ann, "me")[0]?.data).toMatchObject({ account: { last: { kind: "finalist", place: 2, prize: 110_000 } } });
    expect(snapshots(ann, "summary")[0]?.data).toMatchObject({ last: { id: "cup-2026-W50", state: "paid" } });
  });

  it("sends nothing of a topic the connection gave up before it was sent, and a late snapshot tells the clock of its own second", async () => {
    await subscribed("ben", ["stage:0"]);
    await second();
    const ann = await subscribed("ann", ["stage:0"]);
    ann.say({ type: "CUP_SUBSCRIBE", topics: ["summary"] });
    world.clock.advance(5_000);
    await live.tick();
    drain();
    expect(snapshots(ann).map((frame) => frame.topic)).toEqual(["summary"]);
    expect(snapshots(ann)[0]?.now).toBe(world.clock.now());
  });

  it("tells the clock of the sending to whoever comes back while nothing of theirs has changed, at the version they know", async () => {
    // The phone changed its network: the server still holds the connection it had.
    const before = await subscribed("ann", ["me", "summary"]);
    await second();
    for (let passed = 0; passed < 30; passed += 1) await second();

    const back = await subscribed("ann", ["me", "summary"]);
    drain();
    expect(snapshots(back)).toEqual(snapshots(before).map((frame) => ({ ...frame, now: world.clock.now() })));
    expect(snapshots(back).map((frame) => frame.topic).sort()).toEqual(["me", "summary"]);
  });

  it("tells the clock of the sending also when the rows took long to read", async () => {
    const ann = await subscribed("ann", ["me"]);
    await second();
    rows.balances.set("ann", 5);
    rows.onBalances = () => void world.clock.advance(4_000);
    await second();
    expect(snapshots(ann, "me").at(-1)).toMatchObject({ now: world.clock.now(), data: { account: { balance: 5 } } });
  });

  it("tells the clock of the sending to whoever comes after a time in which nobody followed the cup", async () => {
    const topics = ["me", "summary", "race", "stage:0"] as const;
    const before = await subscribed("ann", topics);
    await second();
    before.drop();
    for (let passed = 0; passed < 3_600; passed += 1) await second();

    const later = await subscribed("ann", topics);
    drain();
    expect(snapshots(later).map((frame) => frame.topic).sort()).toEqual([...topics].sort());
    expect(snapshots(later).map((frame) => frame.now)).toEqual(topics.map(() => world.clock.now()));
  });

  it("reads the champions once until the last cup that is over changes", async () => {
    const ann = await subscribed("ann", ["summary"]);
    await second();
    ann.say({ type: "CUP_CHAMPIONS", requestId: "c1" });
    await new Promise((resolve) => setImmediate(resolve));
    ann.say({ type: "CUP_CHAMPIONS", requestId: "c2" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(rows.championReads).toBe(1);
    rows.last = { id: "cup-2026-W50", localStart: "x", timeZone: "Europe/Riga", startsAt: 1, entryFee: 1, guarantee: 0, field: { entries: 9, checkedIn: 9 }, state: "refunded", seedCommitment: null, seed: null, cancelReason: "below_min_field" };
    await second();
    ann.say({ type: "CUP_CHAMPIONS", requestId: "c3" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(rows.championReads).toBe(2);
    expect(messages(ann).filter((frame) => frame.type === "CUP_CHAMPIONS_LIST")).toHaveLength(3);
  });

  it("reads the champions again once one of them has deleted the account, and tells the old name no more", async () => {
    const guest = await world.connect(undefined);
    guest.say({ type: "CUP_CHAMPIONS", requestId: "c1" });
    await new Promise((resolve) => setImmediate(resolve));
    rows.championsLeft = 0;
    guest.say({ type: "CUP_CHAMPIONS", requestId: "c2" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(rows.championReads).toBe(2);
    const told = messages(guest).map((message) => (message.type === "CUP_CHAMPIONS_LIST" ? message.rows.map((row) => row.n) : message.type));
    expect(told).toEqual([["Zed"], ["—"]]);
  });

  it("says what each champion wears now, though the champions themselves are not read again", async () => {
    let frame = "frame.brushed-steel";
    world = new NetWorld({
      extension: (tables, clock) =>
        cupGateway(tables, new CupLive({ ...rows.deps(), tables, clock: clock.now, listLooks: async (userIds) => new Map(userIds.map((userId) => [userId, { frame }])) }))
    });
    const guest = await world.connect(undefined);
    guest.say({ type: "CUP_CHAMPIONS", requestId: "c1" });
    await new Promise((resolve) => setImmediate(resolve));
    frame = "frame.gold-casino";
    guest.say({ type: "CUP_CHAMPIONS", requestId: "c2" });
    await new Promise((resolve) => setImmediate(resolve));

    const worn = messages(guest).map((message) => (message.type === "CUP_CHAMPIONS_LIST" ? message.rows.map((row) => [row.u, "gone" in row ? row.n : row.loadout]) : message.type));
    expect(worn).toEqual([[[publicKeyOf("zed"), { frame: "frame.brushed-steel" }]], [[publicKeyOf("zed"), { frame: "frame.gold-casino" }]]]);
    expect(rows.championReads).toBe(1);
  });

  it("sends a connection that asked before the first tick each topic once it is built", async () => {
    const ann = await subscribed("ann", ["summary", "me"]);
    drain();
    expect(snapshots(ann)).toEqual([]);
    await second();
    expect(snapshots(ann).map((frame) => frame.topic).sort()).toEqual(["me", "summary"]);
  });

  it("sends a stage that is not drawn, or no longer there, as nothing", async () => {
    const guest = await subscribed(undefined, ["stage:5", "stage:0"]);
    await second();
    expect(snapshots(guest, "stage:5").map((frame) => frame.data)).toEqual([null]);
    expect(snapshots(guest, "stage:0")[0]?.data).not.toBeNull();
    guest.say({ type: "CUP_SUBSCRIBE", topics: ["summary"] });
    rows.played = { ...rows.played, stages: [], tables: [] };
    await second();
    // Sent before the next tick: what the last tick made of a stage nobody follows any more.
    const late = await subscribed(undefined, ["stage:0"]);
    drain();
    expect(snapshots(late, "stage:0").map((frame) => frame.data)).toEqual([null]);
  });

  it("sends `me` as it is now to an account that asks for it again", async () => {
    const ann = await subscribed("ann", ["me"]);
    await second();
    ann.say({ type: "CUP_SUBSCRIBE", topics: ["summary"] });
    rows.balances.set("ann", 2_000);
    await second();
    world.clock.advance(1_000);
    ann.say({ type: "CUP_SUBSCRIBE", topics: ["summary", "me"] });
    drain();
    await second();
    const balances = snapshots(ann, "me").map((frame) => (frame.data as cup.MeTopic).account.balance);
    expect(balances).toEqual([1_000, 2_000]);
  });

  it("marks a live table paused while the server cannot save it, and unmarks it when it can", async () => {
    world.open({ cupId: CUP_ID, stage: 0, tableNo: 2, people: PEOPLE.slice(4), startsIn: 5_000 });
    const ann = await subscribed("ann", ["stage:0"]);
    world.tables.pause(true);
    await second();
    expect((held(ann, "stage:0")?.data as cup.StageTopic).tables.map((table) => table.paused)).toEqual([undefined, true]);
    world.tables.pause(false);
    await second();
    expect((held(ann, "stage:0")?.data as cup.StageTopic).tables.map((table) => table.paused)).toEqual([undefined, undefined]);
  });

  it("reads nothing while nobody is subscribed", async () => {
    await world.connect("ann");
    await second();
    expect(rows.reads).toBe(0);
    const ann = await subscribed("ann", ["summary"]);
    await second();
    expect(rows.reads).toBe(1);
    ann.say({ type: "CUP_SUBSCRIBE", topics: [] });
    await second();
    expect(rows.reads).toBe(1);
    const ben = await subscribed("ben", ["summary"]);
    ben.drop();
    await second();
    expect(rows.reads).toBe(1);
    // `me` is not a guest's to follow: it asked for nothing.
    const guest = await subscribed(undefined, ["me"]);
    await second();
    expect(rows.reads).toBe(1);
    expect(messages(guest)).toEqual([{ type: "CUP_LIVE_ERROR", code: "CUP_LIVE_SIGN_IN_REQUIRED" }]);
  });
});
