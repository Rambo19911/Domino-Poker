import type { AddressInfo } from "node:net";

import { league, publicAvatarKey, type ListLook } from "@domino-poker/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { LeaguePages } from "../../src/league/LeaguePages.js";
import { mountLeague } from "../../src/league/mountLeague.js";
import { createLeagueHandler } from "../../src/league/leagueRoutes.js";
import { RatingRecorder } from "../../src/league/RatingRecorder.js";
import type { ExtensionLink } from "../../src/net/GatewayExtension.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { dayName, LeagueWorld, on, WEEK } from "./leagueWorld.js";
import { PACE } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const { base, serverBotBase } = league.LEAGUE_CONFIG;
const DAY_MS = 86_400_000;
const [TODAY, TUESDAY] = [2, 1];

let world: LeagueWorld;
let server: ReturnType<typeof createHealthHttpServer>;
let now: number;
let isOn: boolean;
let looks: ReadonlyMap<string, ListLook>;
/** Every answer of a test, as it was sent. */
let sent: string[];

/** What the pages of the league read, over HTTP and from the real store. The token is the account's id. */
describeIfPostgres("the league over HTTP (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    const ratings = new RatingRecorder({ store: world.stores[0], clock: () => now });
    const pages = new LeaguePages({ store: world.stores[0], ratings, listLooks: async () => looks, isOn: () => isOn, clock: () => now });
    const auth = { resolveToken: async (token: string) => ({ id: token }) as never };
    server = createHealthHttpServer({ apiHandlers: [createLeagueHandler({ auth, pages, webOrigins: [], clock: () => now, dev: false, trustProxy: false })] });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterAll(async () => {
    server.close();
    await world.close();
  });
  beforeEach(async () => {
    await world.clear();
    [now, isOn, looks, sent] = [on(TODAY), true, new Map(), []];
  });
  /** No test ends with an account's id, a seed or the dealers in any answer it was given. */
  afterEach(async () => {
    const secrets = await world.rows(
      `SELECT id AS secret FROM users UNION ALL SELECT id FROM league_groups UNION ALL SELECT seed FROM league_groups
       UNION ALL SELECT seed FROM league_days UNION ALL SELECT dealers FROM league_days`
    );
    for (const { secret } of secrets) for (const text of sent) expect(text).not.toContain(String(secret));
  });

  /** Accounts whose names do not hold their ids: those must be in no answer. */
  const nameOf = (id: string): string => id.replace("id-", "").toUpperCase();
  const accounts = async (ids: readonly string[]): Promise<void> => {
    await world.accounts(ids);
    await world.rows("UPDATE users SET username = UPPER(REPLACE(id, 'id-', ''))");
  };
  const players = async (levels: Readonly<Record<string, number>>): Promise<void> => {
    await world.players(levels);
    await world.rows("UPDATE users SET username = UPPER(REPLACE(id, 'id-', ''))");
  };
  const ask = async (who: string, path: string, body?: unknown): Promise<{ readonly status: number; readonly body: unknown }> => {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/league/${path}`, {
      headers: { authorization: `Bearer ${who}` },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })
    });
    const text = await response.text();
    sent.push(text);
    return { status: response.status, body: JSON.parse(text) };
  };
  /** The answer, which holds nothing that its schema does not name. */
  async function read<T>(schema: { parse(value: unknown): T }, who: string, path: string): Promise<T> {
    const { status, body } = await ask(who, path);
    expect(status).toBe(200);
    expect(schema.parse(body)).toEqual(body);
    return body as T;
  }
  const me = async (who: string) => {
    const mine = await read(league.myLeagueSchema, who, "me");
    if (mine.status !== "open") throw new Error("the week is being counted");
    return mine;
  };
  const group = async (who: string) => (await read(league.leagueGroupSchema, who, "group")).rows;
  const keyOf = async (id: string): Promise<string> => String((await world.rows("SELECT public_key FROM users WHERE id = $1", [id]))[0]!.public_key);
  const card = async (who: string, id: string) => read(league.leaguePlayerSchema, who, `player/${await keyOf(id)}`);
  const saw = async (who: string, week: string) => ask(who, "seen", { week });
  /** What the group's bots had on a day. */
  const bots = async (day: number, results: object): Promise<void> => void (await world.rows("UPDATE league_days SET bots = $2 WHERE day = $1", [dayName(day), JSON.stringify(results)]));
  /** Each row in a few words. */
  const told = (rows: readonly league.LeagueRow[]): readonly unknown[] =>
    rows.map((row) => [row.kind === "bot" ? row.bot : row.player.name, row.kind === "bot" ? null : row.place, row.today.state === "counted" ? row.today.points : row.today.state, row.points]);
  const closeWeeks = async (at: number): Promise<void> => {
    for (let closing = await world.stores[0].closeWeek(at); closing.status !== "nothing"; closing = await world.stores[0].closeWeek(at)) expect(closing.status).toBe("closed");
  };

  describeIfPostgres("before the own game of today is over", () => {
    /** Ann played on Tuesday; Bob and Eve have also finished today; all bots are done. */
    beforeEach(async () => {
      await accounts(["id-ann", "id-bob", "id-eve", "id-zed"]);
      for (const [who, points] of [["id-ann", 40], ["id-bob", 50], ["id-eve", 45]] as const) await world.play(who, TUESDAY, points);
      await world.play("id-bob", TODAY, 12);
      await world.play("id-eve", TODAY, 99);
      await world.start("id-zed", TODAY);
      await bots(TUESDAY, { medium: 30, hard: 35, epic: 60 });
      await bots(TODAY, { medium: 31, hard: 47, epic: -8 });
    });
    /** All that Ann can ask about the league, as it is sent. */
    const everything = async (): Promise<readonly string[]> => {
      const from = sent.length;
      const people = await Promise.all(["id-ann", "id-bob", "id-eve", "id-zed"].map(keyOf));
      for (const path of ["me", "group", ...people.map((key) => `player/${key}`)]) await ask("id-ann", path);
      return sent.slice(from);
    };
    /** Other results of today, other tiles and other dealers. */
    const anotherToday = async (): Promise<void> => {
      await world.rows("UPDATE league_runs SET points = 210 - points, actions = '[\"b7\"]', hints = '[\"r1t1\"]', finished_at = finished_at + 5 WHERE day = $1 AND state = 'finished' AND user_id <> 'id-ann'", [dayName(TODAY)]);
      await world.rows("UPDATE league_days SET seed = md5(seed) || md5(seed), dealers = '[3,0,1,2,3,0,1]', bots = '{\"medium\":77}' WHERE day = $1", [dayName(TODAY)]);
      await world.rows("UPDATE league_groups SET seed = md5(seed) || md5(seed)");
    };

    it.each([
      ["not begun", async () => undefined],
      ["begun", async () => void (await world.start("id-ann", TODAY))]
    ])("%s: whatever the others and the bots had, every answer is the same to the last sign", async (_what, begin) => {
      await begin();
      const before = await everything();
      await anotherToday();
      expect(await everything()).toEqual(before);

      // The comparison finds it when there is something to find.
      await world.play("id-ann", TODAY, 10);
      const after = await everything();
      expect(after).not.toEqual(before);
      await anotherToday();
      expect(await everything()).not.toEqual(after);
    });

    it("the others of today are turned tiles, and are in no sum, place or order", async () => {
      expect(told(await group("id-ann"))).toEqual([
        ["epic", null, "hidden", base + 30],
        ["BOB", 1, "hidden", base + 20],
        ["EVE", 2, "hidden", base + 15],
        ["ANN", 3, "notPlayed", base + 10],
        ["hard", null, "hidden", base + 5],
        ["medium", null, "hidden", base],
        ["ZED", 4, "notPlayed", 0]
      ]);
      expect((await me("id-ann")).standing).toEqual({ place: 3, people: 4 });
    });

    it("once it is over all of today is told", async () => {
      await world.play("id-ann", TODAY, 61);
      expect(told(await group("id-ann"))).toEqual([
        ["EVE", 1, base + 68, 2 * base + 83],
        ["ANN", 2, base + 30, 2 * base + 40],
        ["hard", null, base + 16, 2 * base + 21],
        ["BOB", 3, base - 19, 2 * base + 1],
        ["medium", null, base, 2 * base],
        ["epic", null, base - 39, 2 * base - 9],
        ["ZED", 4, "notPlayed", 0]
      ]);
    });

    it("the day after everybody reads it, whoever has not played", async () => {
      now = on(TODAY + 1);
      const rows = await group("id-zed");
      expect(told(rows).slice(0, 1)).toEqual([["EVE", 1, "notPlayed", 2 * base + 83]]);
    });
  });

  describeIfPostgres("the own week", () => {
    it("of who has never played: the first level, the game of today, no group, and nothing is written by asking", async () => {
      await accounts(["id-new"]);
      const before = await world.books();
      expect(await me("id-new")).toEqual({
        status: "open",
        serverNow: now,
        week: WEEK,
        weekEndsAt: on(7) - 3_600_000,
        today: dayName(TODAY),
        dayEndsAt: on(TODAY + 1) - 3_600_000,
        level: 1,
        bestLevel: 1,
        points: 0,
        bestWeek: null,
        standing: null,
        up: { at: 150, missing: 150, isLimited: false },
        stay: null,
        days: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day: dayName(day), state: day < TODAY ? "missed" : day === TODAY ? "open" : "ahead" })),
        prize: { done: 0, days: 5, earned: 0, whole: 5_000 },
        closed: null
      });
      expect(await group("id-new")).toEqual([]);
      expect(await world.books()).toEqual(before);
    });

    it("tells each day: counted by the club bot of the own level, by the server's own bot, still counting, and the round that waits", async () => {
      await players({ "id-ann": 6 });
      for (const [day, points] of [[0, 41], [1, -20], [2, 7]] as const) await world.play("id-ann", day, points);
      await bots(0, { medium: 1, hard: 2, epic: 48 });
      await bots(1, { server: 15 });
      const counting = await me("id-ann");
      expect(counting.days.slice(0, 3)).toEqual([
        { day: dayName(0), state: "counted", points: base - 7, sum: { base, mine: 41, bot: "epic", club: 48 } },
        { day: dayName(1), state: "counted", points: serverBotBase - 35, sum: null },
        { day: dayName(2), state: "counting", mine: 7 }
      ]);
      const points = base - 7 + serverBotBase - 35;
      expect(counting).toMatchObject({ points, level: 6, up: { at: 800, missing: 800 - points }, stay: { at: 550, missing: 550 - points }, prize: { done: 3, days: 5, earned: 18_000, whole: 30_000 } });
      expect(told(await group("id-ann")).find((row) => (row as unknown[])[0] === "ANN")).toEqual(["ANN", 1, "counting", points]);

      now = on(3);
      const { rev } = await world.start("id-ann", 3);
      const acts = Array.from({ length: 2 * 32 + 3 }, () => "b0");
      await world.stores[0].saveRun({ userId: "id-ann", day: dayName(3), rev, actions: [...acts, "e10", "e20"], hints: [] });
      expect((await me("id-ann")).days[3]).toEqual({ day: dayName(3), state: "playing", round: 3 });
      now = on(4);
      expect((await me("id-ann")).days[3]).toEqual({ day: dayName(3), state: "missed" });
    });

    it("switched off: no game can be begun, one that has begun waits, and one that is over is read", async () => {
      await accounts(["id-ann", "id-bob", "id-eve"]);
      await world.start("id-bob", TODAY);
      await world.play("id-eve", TODAY, 5);
      isOn = false;
      const today = async (who: string) => (await me(who)).days[TODAY]!.state;
      expect([await today("id-ann"), await today("id-bob"), await today("id-eve")]).toEqual(["off", "playing", "counting"]);
    });

    it("has enough points to go up: nothing is missing, and in a group of 20 only the best five go", async () => {
      const people = Array.from({ length: 20 }, (_, n) => `id-p${String(n).padStart(2, "0")}`);
      await accounts(people);
      for (const [n, who] of people.entries()) await world.play(who, TODAY, 100 - n);
      await bots(TODAY, { medium: 0, hard: 0, epic: 0 });

      expect((await me("id-p19")).up).toEqual({ at: 150, missing: 0, isLimited: true });
      const rows = await group("id-p19");
      expect(rows.filter((row) => row.kind === "person" && row.goesUp).map((row) => row.kind === "person" && row.player.name)).toEqual(people.slice(0, 5).map(nameOf));
      expect(rows.filter((row) => row.kind === "person" && row.isMe)).toMatchObject([{ place: 20, player: { name: "P19" } }]);
    });

    it("while the week before is not closed nobody's level is told, and the group is empty", async () => {
      await accounts(["id-ann", "id-new"]);
      await world.play("id-ann", 6, 10);
      now = on(7);
      for (const who of ["id-ann", "id-new"]) {
        expect(await read(league.myLeagueSchema, who, "me")).toEqual({ status: "counting" });
        expect(await group(who)).toEqual([]);
      }
    });
  });

  it("the rows name people as others may see them, with what they wear", async () => {
    await accounts(["id-ann", "id-bob"]);
    await world.start("id-ann", TODAY);
    await world.start("id-bob", TODAY);
    looks = new Map([["id-bob", { frame: "frame.gold-casino" } as ListLook]]);
    const [ann, bob] = (await group("id-ann")).filter((row) => row.kind === "person");
    expect(ann).toEqual({ kind: "person", player: { u: await keyOf("id-ann"), name: "ANN", avatar: publicAvatarKey((await keyOf("id-ann")) as never, "avatar-01", 1) }, level: 1, place: 1, isMe: true, goesUp: false, today: { state: "notPlayed" }, points: 0 });
    expect(bob).toMatchObject({ isMe: false, loadout: { frame: "frame.gold-casino" } });
  });

  describeIfPostgres("a week that is over", () => {
    /** Ann plays so many days with 100 points each, against Medium's 50; Bob one day with 0. */
    async function playWeek(days: number, bob = true): Promise<void> {
      for (let day = 0; day < days; day += 1) await world.play("id-ann", day, 100);
      if (bob) await world.play("id-bob", 0, 0);
      await world.botsPlay({ medium: 50, hard: 50, epic: 50 });
      await closeWeeks(on(7));
      now = on(7);
    }

    it("is told until a page says that it was shown, on whatever device; what is not closed can not be seen ahead", async () => {
      await players({ "id-ann": 3, "id-bob": 3 });
      await playWeek(4);
      const mine = await me("id-ann");
      expect(mine).toMatchObject({ week: "20270118", level: 4, bestLevel: 4, bestWeek: 4 * (base + 50), points: 0, standing: null });
      expect(mine.closed).toEqual({
        week: WEEK,
        result: {
          week: WEEK, level: 3, newLevel: 4, outcome: "up", place: 1, people: 2, hasWon: true, points: 4 * (base + 50), isBest: false,
          prize: { done: 4, days: 5, earned: 12_000, whole: 15_000 }, topWeeks: 0, rating: { now: 1_020, change: 20 }
        },
        away: null
      });
      expect((await me("id-bob")).closed!.result).toMatchObject({ newLevel: 2, outcome: "down", place: 2, hasWon: false, prize: { done: 1, earned: 3_000 }, rating: { now: 980, change: -20 } });

      for (const early of ["20270118", "20990101"]) expect(await saw("id-ann", early)).toEqual({ status: 200, body: { read: true } });
      expect((await me("id-ann")).closed).toEqual(mine.closed);
      expect(await saw("id-ann", WEEK)).toEqual({ status: 200, body: { read: true } });
      expect((await me("id-ann")).closed).toBeNull();
      expect(await saw("id-ann", "20270104")).toEqual({ status: 200, body: { read: true } });
      expect((await me("id-ann")).closed).toBeNull();
      expect((await me("id-bob")).closed).not.toBeNull();
    });

    it("the sixth of a large group with enough points reads that only the best go up", async () => {
      const people = Array.from({ length: 20 }, (_, n) => `id-p${String(n).padStart(2, "0")}`);
      await accounts(people);
      for (const [n, who] of people.entries()) await world.play(who, 0, 100 - n);
      await world.botsPlay({ medium: 0 });
      await closeWeeks(on(7));
      now = on(7);
      const outcomes = [];
      for (const who of ["id-p04", "id-p05"]) outcomes.push((await me(who)).closed!.result!.outcome);
      expect(outcomes).toEqual(["up", "heldBack"]);
    });

    it("ended on the highest level: the first time is known from every later one", async () => {
      await players({ "id-ann": 9, "id-bob": 1 });
      await playWeek(7);
      expect((await me("id-ann")).closed!.result).toMatchObject({ newLevel: 10, topWeeks: 1, isBest: false });
      for (let day = 7; day < 14; day += 1) await world.play("id-ann", day, 110);
      await world.botsPlay({ medium: 50, hard: 50, epic: 50 });
      await closeWeeks(on(14));
      now = on(14);
      const mine = await me("id-ann");
      expect(mine).toMatchObject({ level: 10, up: null, stay: { at: 850 } });
      // Alone in the group: nobody was beaten, and nothing moves the rating.
      expect(mine.closed!.result).toMatchObject({ level: 10, newLevel: 10, outcome: "stayed", people: 1, hasWon: false, topWeeks: 2, isBest: true, rating: { change: 0 } });
    });

    /** Weeks go by in which only Bob plays. */
    async function weeksWithoutAnn(from: number, to: number): Promise<void> {
      for (let week = from; week <= to; week += 1) {
        await world.play("id-bob", 7 * week, 0);
        await world.botsPlay({ medium: 50, hard: 50, epic: 50 });
        await closeWeeks(on(7 * week + 7));
      }
      now = on(7 * to + 7);
    }

    it("four weeks away are one sentence: from which level to which, and only what was not seen of it", async () => {
      await players({ "id-ann": 7, "id-bob": 1 });
      await playWeek(5);
      expect((await me("id-ann")).level).toBe(8);
      await weeksWithoutAnn(1, 4);
      const mine = await me("id-ann");
      expect(mine).toMatchObject({ level: 6, bestLevel: 8, closed: { week: "20270208", result: { week: WEEK, newLevel: 8 }, away: { weeks: 4, from: 8, to: 6 } } });

      await saw("id-ann", WEEK);
      expect((await me("id-ann")).closed).toEqual({ week: "20270208", result: null, away: { weeks: 4, from: 8, to: 6 } });
      await saw("id-ann", "20270118");
      expect((await me("id-ann")).closed).toEqual({ week: "20270208", result: null, away: { weeks: 3, from: 7, to: 6 } });
      // The later weeks have cost nothing any more. A page that was slow to say what it has shown brings nothing back.
      await saw("id-ann", "20270125");
      await saw("id-ann", WEEK);
      expect((await me("id-ann")).closed).toBeNull();
    });

    it("weeks in which the league could not be played are no absence", async () => {
      await players({ "id-ann": 7, "id-bob": 1 });
      await playWeek(5);
      await saw("id-ann", WEEK);
      await world.stores[0].markOff(on(7), on(8));
      await weeksWithoutAnn(1, 2);
      expect((await me("id-ann")).closed).toEqual({ week: "20270125", result: null, away: { weeks: 1, from: 8, to: 7 } });
    });
  });

  it("the league as the server mounts it goes by the switch at its table and in its answers", async () => {
    await accounts(["id-ann"]);
    const time = new FakeClock(now);
    const mounted = mountLeague({ databaseUrl: world.url, clock: time.now, createScheduler: time.createScheduler, pace: PACE, botsWait: () => undefined, isOn: () => isOn, listLooks: async () => looks })!;
    const heard: string[] = [];
    const key = publicKeyOf("id-ann");
    const link = { userId: "id-ann", publicKey: key, clientId: "device", send: (text: string) => void heard.push(text) } as unknown as ExtensionLink;
    const answerTo = async (requestId: string): Promise<unknown> => {
      const { length } = heard;
      mounted.extension.message(link, { type: "LEAGUE_OPEN", requestId });
      await vi.waitFor(() => expect(heard.length).toBeGreaterThan(length));
      return JSON.parse(heard.at(-1)!);
    };
    const today = async () => {
      const mine = await mounted.pages.mine("id-ann");
      return mine.status === "open" && mine.days[TODAY]!.state;
    };

    isOn = false;
    expect([await answerTo("one"), await today()]).toEqual([{ type: "LEAGUE_ERROR", requestId: "one", code: "switched_off" }, "off"]);
    expect(await world.rows("SELECT * FROM league_entries")).toEqual([]);
    isOn = true;
    expect(await today()).toBe("open");
    expect(await answerTo("two")).toMatchObject({ type: "LEAGUE_TABLE" });
    expect(mounted.playing()).toEqual([key]);
    isOn = false;
    // Her game goes on, but her friends are not told of a part of the game that is off.
    expect(mounted.playing()).toEqual([]);
    expect([await answerTo("three"), await today()]).toMatchObject([{ type: "LEAGUE_TABLE" }, "playing"]);
    looks = new Map([["id-ann", { frame: "frame.gold-casino" } as ListLook]]);
    expect((await mounted.pages.group("id-ann")).rows).toContainEqual(expect.objectContaining({ loadout: { frame: "frame.gold-casino" } }));
    await mounted.stop();
  });

  it("a game tells who played in it what it has moved, and somebody else the same as one that never was", async () => {
    const four = ["id-ann", "id-bob", "id-eve", "id-zed"];
    await accounts([...four, "id-new"]);
    const [match, unknown] = ["5c9f1f8e-0f0e-4c57-9d0f-6f1f4c0a7b11", "0d1f3c52-7a6b-4c1d-8e2f-9a0b1c2d3e4f"];
    await world.stores[0].countGame({ matchId: match, endedAt: now, seats: four.map((userId, nr) => ({ userId, place: nr + 1 })) });

    const moved = async (who: string, id: string) => (await read(league.gameRatingSchema, who, `rating?match=${id}`)).rating;
    expect(await moved("id-ann", match)).toEqual({ now: 1_006, change: 6 });
    expect(await moved("id-zed", match)).toEqual({ now: 994, change: -6 });
    expect(await ask("id-new", `rating?match=${match}`)).toEqual(await ask("id-new", `rating?match=${unknown}`));
    expect(await moved("id-new", match)).toBeNull();
    expect(await card("id-new", "id-ann")).toEqual({ league: null, rating: { now: 1_006, weeks: [{ week: WEEK, rating: 1_006 }] } });
  });

  describeIfPostgres("what everybody may know of a player", () => {
    it("the level, the best one, and the rating with its line of twelve weeks", async () => {
      await players({ "id-ann": 3, "id-bob": 1 });
      await accounts(["id-new"]);
      await world.rows("UPDATE league_players SET best_level = 5 WHERE user_id = 'id-ann'");
      const mondays = [90, 11, 10, 3, 0].map((back) => league.weekOf(on(0) - back * 7 * DAY_MS));
      for (const [n, week] of mondays.entries()) await world.rows("INSERT INTO rating_weeks (user_id, week, before, online, league) VALUES ('id-ann', $1, $2, 4000, 90000)", [week, 1_000 + n]);

      expect(await card("id-bob", "id-ann")).toEqual({
        league: { level: 3, bestLevel: 5 },
        rating: { now: 1_044, weeks: mondays.slice(1).map((week, n) => ({ week, rating: 1_041 + n })) }
      });
      expect(await card("id-bob", "id-bob")).toEqual({ league: { level: 1, bestLevel: 1 }, rating: null });
      expect(await card("id-bob", "id-new")).toEqual({ league: null, rating: null });
    });

    it("the rating of who keeps their statistics private is told to nobody but themselves; their level stays", async () => {
      await players({ "id-ann": 3, "id-bob": 1 });
      await world.rows("INSERT INTO rating_weeks (user_id, week, before, online, league) VALUES ('id-ann', $1, 1000, 4000, 0), ('id-bob', $1, 1000, -4000, 0)", [WEEK]);
      const [level, rating] = [{ level: 3, bestLevel: 3 }, { now: 1_004, weeks: [{ week: WEEK, rating: 1_004 }] }];
      for (const publicStats of [true, false, true]) {
        await world.storage.putProfileChoice("id-ann", { publicStats, showcase: null });
        expect(await card("id-bob", "id-ann")).toEqual({ league: level, rating: publicStats ? rating : null });
        expect(await card("id-ann", "id-ann")).toEqual({ league: level, rating });
        expect(await card("id-ann", "id-bob")).toMatchObject({ rating: { now: 996 } });
      }
    });

    it("a key that nobody has, and what is none, is not found", async () => {
      await accounts(["id-ann"]);
      for (const key of ["0".repeat(32), "id-ann", "", "x/y"]) expect(await ask("id-ann", `player/${key}`)).toEqual({ status: 404, body: { error: "not_found" } });
    });
  });
});
