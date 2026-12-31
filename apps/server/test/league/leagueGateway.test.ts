import { describe, expect, it, vi } from "vitest";

import { LeagueGateway } from "../../src/league/leagueGateway.js";
import type { LeagueStanding } from "../../src/league/LeagueTables.js";
import type { LeagueTableView } from "../../src/league/LeagueTable.js";
import { GATEWAY_CLOSE } from "../../src/net/gatewayEvents.js";
import type { ExtensionLink } from "../../src/net/GatewayExtension.js";
import { publicKeyOf } from "../cup/keys.js";
import { dayName, on } from "./leagueWorld.js";
import { NetWorld } from "./netWorld.js";
import { BID, DAY, isPersonsTurn, type PersonsHelp } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000 });

const ANN = "account-of-ann";
const BOB = "account-of-bob";
const TODAY = dayName(0);
const MIDNIGHT = on(1) - 3_600_000;
/** With no table open, only midnight is waited for. */
const NO_TABLE = 1;
const inRoundTwo = ({ currentRound, completedTricks }: LeagueTableView): boolean => currentRound === 2 && completedTricks.length === 3;
const isBotsTurn = (view: LeagueTableView): boolean => view.turnId !== undefined && !isPersonsTurn(view);

describe("who is told of a game of the league", () => {
  it("a page that did not name league1 gets no frame, though its account plays on another device", async () => {
    const world = new NetWorld();
    const old = await world.page(ANN, ["cup1"]);
    const page = await world.seated(ANN);
    old.open();
    await world.play(page, inRoundTwo);

    expect(page.tables().length).toBeGreaterThan(40);
    expect(old.frames()).toEqual([]);
  });

  it("a second device sees the same table, and from then on both are told the same", async () => {
    const world = new NetWorld();
    const first = await world.seated(ANN);
    await world.play(first, inRoundTwo);
    const second = await world.seated(ANN);
    expect(second.frames()).toHaveLength(1);
    expect(second.view()).toEqual(first.view());

    const { length } = first.news();
    await world.play(second);
    expect(second.news().slice(1)).toEqual(first.news().slice(length));
    expect(second.last()).toMatchObject({ type: "LEAGUE_OVER", day: TODAY });
    expect(world.store.runs.size).toBe(1);
  });

  it("a page that has only signed in, one that has left, and other accounts are told nothing of it", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    const idle = await world.page(ANN);
    const left = await world.seated(ANN);
    const other = await world.seated(BOB);
    left.say({ type: "LEAGUE_LEAVE" });
    const { length } = left.frames();
    await world.play(page, inRoundTwo);

    expect(idle.frames()).toEqual([]);
    expect(left.frames()).toHaveLength(length);
    // The bots of Bob's own table have bid, and wait.
    expect(other.view()).toMatchObject({ currentRound: 1, phase: "bidding", currentPlayerIndex: 0 });
  });

  it("the table closes with the last device, however it goes, and waits where it was", async () => {
    const world = new NetWorld();
    const pages = [await world.seated(ANN), await world.seated(ANN)] as const;
    await world.play(pages[0], inRoundTwo);
    pages[0].gone();
    expect(world.clock.pendingTimers()).toBeGreaterThan(NO_TABLE);
    pages[1].say({ type: "LEAGUE_LEAVE" });
    expect(world.clock.pendingTimers()).toBe(NO_TABLE);
    // Told twice, as when the page is closed after it has left.
    pages[1].gone();

    const again = await world.seated(ANN);
    const { hand, currentRound, completedTricks } = pages[1].view();
    expect(again.view()).toMatchObject({ hand, currentRound, completedTricks });
  });

  it("a page that goes while its table is being opened leaves none behind", async () => {
    const world = new NetWorld();
    const page = await world.page(ANN);
    page.open();
    page.gone();
    await world.server.quiet();
    expect(world.clock.pendingTimers()).toBe(NO_TABLE);
    expect(page.frames()).toEqual([]);
  });

  it("a page that leaves and comes back while its table is being opened has it", async () => {
    const world = new NetWorld();
    const page = await world.page(ANN);
    page.open();
    page.say({ type: "LEAGUE_LEAVE" });
    page.open();
    await world.server.quiet();
    expect(world.clock.pendingTimers()).toBeGreaterThan(NO_TABLE);
    await world.play(page, isPersonsTurn);
    expect(isPersonsTurn(page.view())).toBe(true);
  });

  it("a page too far behind is closed to connect again, and the others go on", async () => {
    const world = new NetWorld();
    const [slow, page] = [await world.seated(ANN), await world.seated(ANN)];
    slow.unread = 600 * 1024;
    const { length } = slow.frames();
    await world.play(page, inRoundTwo);
    expect(slow.closedWith).toBe(GATEWAY_CLOSE.resync);
    expect(slow.frames()).toHaveLength(length);
    expect(page.closedWith).toBeUndefined();
  });

  it("the table closes, too, when its last page is closed while it is told what a bot did", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    await world.play(page, isBotsTurn);
    page.unread = 600 * 1024;
    await world.server.tick();
    expect(page.closedWith).toBe(GATEWAY_CLOSE.resync);
    expect(world.clock.pendingTimers()).toBe(NO_TABLE);
    page.unread = 0;

    const again = await world.seated(ANN);
    await world.play(again);
    expect(again.last()).toMatchObject({ type: "LEAGUE_OVER", day: TODAY });
    expect(world.server.logs).toEqual([]);
  });

  it("news that come while a page is being opened are not covered by an older table", async () => {
    const standing = (eventSeq: number): LeagueStanding => ({ status: "playing", day: TODAY, view: { eventSeq } as LeagueTableView });
    const answers: ((standing: LeagueStanding) => void)[] = [];
    const open = (): Promise<LeagueStanding> => new Promise((resolve) => answers.push(resolve));
    const gateway = new LeagueGateway({ service: { open, command: vi.fn(), leave: vi.fn(), isPlaying: () => true }, clock: () => on(0) });
    const seen: number[] = [];
    const send = (payload: string): void => void seen.push(JSON.parse(payload).view.eventSeq);
    const link: ExtensionLink = { connectionId: "c", clientId: "c", userId: ANN, publicKey: undefined, displayId: "Ann", send };
    gateway.message(link, { type: "LEAGUE_OPEN", requestId: "r" });

    answers[0]!(standing(1));
    gateway.tell(ANN, standing(2));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(standing(2));
    await new Promise((resolve) => setImmediate(resolve));
    expect(seen).toEqual([2, 2]);

    gateway.disconnected(link);
    expect(() => gateway.tell(ANN, standing(3))).not.toThrow();
    expect(seen).toHaveLength(2);
  });
});

describe("what a page of the league is answered", () => {
  it("the table says which day it is of and when it ends, and at midnight that it is over", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    expect(page.last()).toMatchObject({ type: "LEAGUE_TABLE", day: TODAY, serverNow: on(0), dayEndsAt: MIDNIGHT });
    await world.server.pass(MIDNIGHT - world.clock.now());
    expect(page.last()).toEqual({ type: "LEAGUE_OVER", day: TODAY });

    page.open();
    await world.server.quiet();
    expect(page.last()).toMatchObject({ type: "LEAGUE_TABLE", day: dayName(1), serverNow: MIDNIGHT, dayEndsAt: MIDNIGHT + 86_400_000 });
  });

  it("a finished game tells its points, on a page that comes later too", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    await world.play(page);
    const run = world.store.run(ANN, TODAY)!;
    if (run.state !== "finished") throw new Error("the run is not finished");
    const over = { type: "LEAGUE_OVER", day: TODAY, points: run.points };
    expect(page.last()).toEqual(over);
    expect((await world.seated(ANN)).frames()).toEqual([over]);
  });

  it("while the league is switched off a page is told so, and one at its table goes on", async () => {
    const world = new NetWorld();
    const seated = await world.seated("ann");
    const page = await world.page("bob");
    world.server.isOn = false;
    const requestId = page.open();
    await world.server.quiet();
    expect(page.frames()).toEqual([{ type: "LEAGUE_ERROR", requestId, code: "switched_off" }]);
    await world.play(seated);
    expect(seated.last()).toMatchObject({ type: "LEAGUE_OVER", points: expect.any(Number) });
  });

  it("a guest and an account that is gone have to sign in", async () => {
    const world = new NetWorld();
    world.store.deleted.add(BOB);
    for (const page of [await world.page(undefined), await world.page(BOB)]) {
      const requestId = page.open();
      await world.server.quiet();
      expect(page.frames()).toEqual([{ type: "LEAGUE_ERROR", requestId, code: "sign_in" }]);
    }
    expect(world.store.runs.size).toBe(0);
  });

  it("while the week before is being closed, that it has to ask again", async () => {
    const world = new NetWorld();
    vi.spyOn(world.store, "join").mockResolvedValue({ status: "counting" });
    const page = await world.page(ANN);
    const requestId = page.open();
    await world.server.quiet();
    expect(page.frames()).toEqual([{ type: "LEAGUE_ERROR", requestId, code: "counting" }]);
  });

  it("while the database is away the same, and the log names only the kind of the failure", async () => {
    const world = new NetWorld();
    world.server.before = () => {
      throw Object.assign(new Error(`could not read ${DAY.seed} of ${ANN}`), { code: "ECONNREFUSED" });
    };
    const page = await world.page(ANN);
    const requestId = page.open();
    await world.server.quiet();
    expect(page.frames()).toEqual([{ type: "LEAGUE_ERROR", requestId, code: "unavailable" }]);
    expect(world.logs).toEqual(["[league] LEAGUE_OPEN failed (Error ECONNREFUSED)"]);

    world.server.before = () => undefined;
    page.open();
    await world.server.quiet();
    expect(page.last()).toMatchObject({ type: "LEAGUE_TABLE" });
  });

  it("a bid or move that does not count is refused to the page that sent it alone, and changes nothing", async () => {
    const world = new NetWorld();
    const [page, other] = [await world.seated(ANN), await world.seated(ANN)];
    await world.play(page, (view) => isPersonsTurn(view) && view.phase === "playing");
    const { rev } = world.store.run(ANN, TODAY)!;
    const { length } = other.frames();
    const view = page.view();
    const [tile] = view.hand;

    const answers = [
      [page.act({ type: "move", tile: tile! }, "turn-1"), "stale_turn"],
      [page.act({ type: "bid", bid: BID }), "refused"]
    ];
    await world.server.quiet();
    expect(page.errors()).toEqual(answers.map(([requestId, code]) => ({ type: "LEAGUE_ERROR", requestId, code })));
    expect(other.frames()).toHaveLength(length);
    expect(world.store.run(ANN, TODAY)!.rev).toBe(rev);
  });

  it("a hint and a press show in the next table on every device, and what there is no more of is refused to who asked", async () => {
    const world = new NetWorld();
    world.server.bought.set(ANN, ["bot.sage.apprentice"]);
    world.server.withEye.add(ANN);
    const [page, other] = [await world.seated(ANN), await world.seated(ANN)];
    await world.play(page, (view) => isPersonsTurn(view) && view.phase === "playing");
    const { turnId } = page.view();
    expect(page.view().ownEye).toBe("ready");
    const ask = async (action: PersonsHelp): Promise<string> => {
      const requestId = page.act(action);
      await world.server.quiet();
      return requestId;
    };

    await ask({ type: "hint" });
    expect(other.view()).toMatchObject({ turnId, hintsUsed: 1, isHinted: true });
    await ask({ type: "eye", seat: 2, back: 6 });
    expect(other.view()).toMatchObject({ turnId, hintsUsed: 1, isHinted: true, ownEye: "spent", eyeTiles: [{ seat: 2 }] });
    expect(other.last()).toEqual(page.last());
    expect(world.store.run(ANN, TODAY)).toMatchObject({ actions: expect.arrayContaining(["e26"]), hints: ["r1t1"] });

    const { length } = other.frames();
    const again = await ask({ type: "eye", seat: 2, back: 0 });
    expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId: again, code: "eye_used" });
    expect(other.frames()).toHaveLength(length);
    await page.takeTurn(() => world.server.quiet());
    const late = page.act({ type: "hint" }, turnId);
    await world.server.quiet();
    expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId: late, code: "stale_turn" });
    await world.play(page, isPersonsTurn);
    const second = await ask({ type: "hint" });
    expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId: second, code: "refused" });
    expect(page.view().isHinted).toBeUndefined();
  });

  it("a press that opens nothing is told why: there is no such back, or no Eye", async () => {
    const world = new NetWorld();
    world.server.withEye.add(ANN);
    for (const [who, code] of [[ANN, "eye_no_such_back"], [BOB, "eye_not_owned"]] as const) {
      const page = await world.seated(who);
      // Nobody has seven tiles any more.
      await world.play(page, (view) => isPersonsTurn(view) && view.completedTricks.length === 1);
      const requestId = page.act({ type: "eye", seat: 2, back: 6 });
      await world.server.quiet();
      expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId, code });
    }
  });

  it("a hint is unavailable while nobody can say what the account has bought, and none is used", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    await world.play(page, (view) => isPersonsTurn(view) && view.phase === "playing");
    vi.spyOn(world.server.bought, "get").mockImplementation(() => {
      throw new Error(`could not read ${ANN}`);
    });
    const requestId = page.act({ type: "hint" });
    await world.server.quiet();
    expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId, code: "unavailable" });
    expect(world.logs).toEqual(["[league] LEAGUE_HINT failed (Error)"]);
    expect(world.store.run(ANN, TODAY)!.hints).toEqual([]);
  });

  it("a bid in the turn of a bot is as late as one for a turn that is over", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    await world.play(page, isBotsTurn);
    const requestId = page.act({ type: "bid", bid: BID });
    await world.server.quiet();
    expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId, code: "stale_turn" });
  });

  it("and so is one while nobody is to move", async () => {
    const world = new NetWorld();
    const page = await world.seated(ANN);
    await world.play(page, ({ phase, turnId }) => phase === "playing" && turnId === undefined);
    const requestId = page.act({ type: "bid", bid: BID }, "turn-1");
    await world.server.quiet();
    expect(page.last()).toEqual({ type: "LEAGUE_ERROR", requestId, code: "stale_turn" });
  });

  it("without a table, that it is closed", async () => {
    const world = new NetWorld();
    const page = await world.page(ANN);
    const requestId = page.act({ type: "bid", bid: BID }, "turn-1");
    await world.server.quiet();
    expect(page.frames()).toEqual([{ type: "LEAGUE_ERROR", requestId, code: "closed" }]);
  });

  it("to what is no message of the league, only that", async () => {
    const world = new NetWorld();
    const page = await world.page(ANN);
    const requestId = "r";
    const nonsense = [
      { type: "LEAGUE_OPEN" },
      { type: "LEAGUE_OPEN", requestId: 7 },
      { type: "LEAGUE_OPEN", requestId: "r".repeat(129) },
      { type: "LEAGUE_NOTHING", requestId },
      { type: "LEAGUE_BID", requestId, turnId: "turn-1", bid: 8 },
      { type: "LEAGUE_MOVE", requestId, turnId: "turn-1", move: { tile: { side1: 7, side2: 0 } } },
      { type: "LEAGUE_OPEN_EYE", requestId, turnId: "turn-1", seat: 4, back: 0 },
      { type: "LEAGUE_OPEN_EYE", requestId, turnId: "turn-1", seat: 1, back: 7 },
      { type: "LEAGUE_HINT", requestId }
    ];
    for (const message of nonsense) page.say(message);
    await world.server.quiet();
    expect(page.frames()).toEqual(nonsense.map((message) => ({ type: "LEAGUE_ERROR", ...(message.requestId === requestId ? { requestId } : {}), code: "bad_request" })));
    expect(world.server.calls).toEqual([]);
  });
});

describe("how often an account may ask", () => {
  it("five openings at once, then one in five seconds, on all its devices together", async () => {
    const world = new NetWorld();
    const [one, other, bob] = [await world.page(ANN), await world.page(ANN), await world.page(BOB)];
    const codesOf = (page: typeof one): string[] => page.errors().map(({ code }) => code);
    for (let n = 0; n < 3; n += 1) one.open();
    for (let n = 0; n < 3; n += 1) other.open();
    await world.server.quiet();
    expect([codesOf(one), codesOf(other)]).toEqual([[], ["rate_limited"]]);

    // Neither a new connection nor somebody else who comes gives the account more.
    for (const page of [one, other]) page.gone();
    await world.server.pass(4_999);
    bob.open();
    const again = await world.page(ANN);
    again.open();
    await world.server.quiet();
    expect([codesOf(bob), codesOf(again)]).toEqual([[], ["rate_limited"]]);
    await world.server.pass(1);
    again.open();
    again.open();
    await world.server.quiet();
    expect(codesOf(again)).toEqual(["rate_limited", "rate_limited"]);
    expect(again.tables().length).toBeGreaterThan(0);
  });

  it("five hints at once, then one in two seconds, on all its devices together", async () => {
    const world = new NetWorld();
    const pages = [await world.page(ANN), await world.page(ANN)] as const;
    const limited = (): number => pages.flatMap((page) => page.errors()).filter(({ code }) => code === "rate_limited").length;
    for (let n = 0; n < 3; n += 1) for (const page of pages) page.act({ type: "hint" }, "turn-1");
    await world.server.quiet();
    expect(limited()).toBe(1);

    // All else the account sends is full again by then: somebody who comes does not make the server forget the hints.
    await world.server.pass(1_999);
    (await world.page(BOB)).act({ type: "hint" }, "turn-1");
    pages[0].act({ type: "hint" }, "turn-1");
    await world.server.quiet();
    expect(limited()).toBe(2);
    await world.server.pass(1);
    pages[1].act({ type: "hint" }, "turn-1");
    await world.server.quiet();
    expect(limited()).toBe(2);
  });

  it("sixty messages at once, then twenty in a second, on all its devices together", async () => {
    const world = new NetWorld();
    const pages = [await world.page(ANN), await world.page(ANN)] as const;
    for (let n = 0; n < 35; n += 1) for (const page of pages) page.act({ type: "bid", bid: BID }, "turn-1");
    await world.server.quiet();
    const limited = (): number => pages.flatMap((page) => page.errors()).filter(({ code }) => code === "rate_limited").length;
    expect(limited()).toBe(10);

    const bob = await world.page(BOB);
    bob.act({ type: "bid", bid: BID }, "turn-1");
    pages[0].act({ type: "bid", bid: BID }, "turn-1");
    await world.server.quiet();
    expect([limited(), bob.last()]).toEqual([11, expect.objectContaining({ code: "closed" })]);

    world.clock.advance(1_000);
    for (let n = 0; n < 25; n += 1) pages[0].act({ type: "bid", bid: BID }, "turn-1");
    await world.server.quiet();
    expect(limited()).toBe(16);
  });
});

describe("who is at a game of the league, for the places of friends", () => {
  it("is each account once from its opening to the end of the game, for as long as a device is at the table", async () => {
    const world = new NetWorld();
    await world.page(ANN);
    expect(world.extension.playing()).toEqual([]);
    const pages = [await world.seated(ANN), await world.seated(ANN)] as const;
    const bob = await world.seated(BOB);
    expect(world.extension.playing()).toEqual([ANN, BOB].map(publicKeyOf));
    bob.gone();
    pages[0].say({ type: "LEAGUE_LEAVE" });
    expect(world.extension.playing()).toEqual([publicKeyOf(ANN)]);
    await world.play(pages[1]);
    // The page still shows the end of it.
    expect(world.extension.playing()).toEqual([]);
  });
});
