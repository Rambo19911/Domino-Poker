import type { cup, SeatGift } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { openPurses, PURSE_START } from "../reactions/purses.js";
import { isOver, NetWorld, type Client } from "./netWorld.js";
import { FOUR, type TableOptions } from "./tableWorld.js";

/** Gifts at a cup table, over sockets and real wallets: who pays, who is told, and that the cup does not notice. */

const ESPRESSO = { giftId: "gift.espresso", count: 1 };
const NONE = [undefined, undefined, undefined, undefined];

/** A table with its four people connected and one more account that watches it. */
async function seated(table: TableOptions = {}) {
  const purses = await openPurses([...FOUR, "eve"]);
  const world = new NetWorld({ purse: purses });
  purses.clock = world.clock.now;
  const people = (await world.connectAll(FOUR)) as [Client, Client, Client, Client];
  const [eve] = (await world.connectAll(["eve"])) as [Client];
  const key = world.open(table);
  expect(eve.watch(key).ok).toBe(true);
  const [ann, ben] = people;
  return { world, purses, people, ann, ben, eve, key };
}

const giftsIn = (view: { readonly seats: readonly { readonly gift?: SeatGift | undefined }[] }): (SeatGift | undefined)[] => view.seats.map((seat) => seat.gift);
const answered = async (client: Client, ...answers: string[]): Promise<void> => vi.waitFor(() => expect(client.answers()).toEqual(answers));

/** Among the answers to its moves. */
const accepted = async (client: Client, requestId: string): Promise<void> => vi.waitFor(() => expect(client.replies().find((reply) => reply.requestId === requestId)?.ok).toBe(true));

describe("gifts at a cup table", () => {
  it("every seat and everyone who watches is told, then the sender is answered; the next table each is sent has it beside the seat", async () => {
    const { world, purses, people, ann, eve, key } = await seated();
    ann.give(key, 1, 1, "gift.rose", "g1");
    await answered(ann, "ok");

    for (const client of [...people, eve]) {
      expect(client.cupFrames().filter((frame) => frame.type === "CUP_TABLE_GIFT")).toEqual([{ type: "CUP_TABLE_GIFT", ...key, fromSeat: 0, toSeat: 1, giftId: "gift.rose" }]);
    }
    expect(ann.cupFrames().slice(-2).map((frame) => frame.type)).toEqual(["CUP_TABLE_GIFT", "CUP_TABLE_REPLY"]);
    const v = ann.table()!.v;
    world.clock.runUntil(() => ann.table()!.v > v);
    const rose = [undefined, { giftId: "gift.rose", count: 1 }, undefined, undefined];
    for (const client of people) expect(giftsIn(client.table()!.view)).toEqual(rose);
    expect(giftsIn(eve.watched()!.view)).toEqual(rose);
    expect(await purses.balances()).toEqual([PURSE_START - 1_500, PURSE_START, PURSE_START, PURSE_START, PURSE_START]);
  });

  it("the same gift asked for again is one gift: answered ok, paid once, told once; with another content it is a mismatch", async () => {
    const { world, purses, ann, ben, key } = await seated();
    ann.give(key, 1, 1, "gift.espresso", "g1");
    ann.give(key, 1, 1, "gift.espresso", "g1");
    ann.give(key, 1, 1, "gift.espresso", "g2");
    await answered(ann, "ok", "ok", "ok");
    world.clock.advance(60_000);
    ann.give(key, 1, 1);
    await answered(ann, "ok", "ok", "ok", "ok");
    ann.give(key, 1, 2);
    await answered(ann, "ok", "ok", "ok", "ok", "gift_mismatch");
    expect(ben.gifts()).toEqual(["0>1 gift.espresso"]);
    expect((await purses.balances()).slice(0, 3)).toEqual([PURSE_START - 500, PURSE_START, PURSE_START]);
  });

  it("too few coins and a second one within ten seconds are refused and cost nothing", async () => {
    const { purses, ann, key } = await seated();
    ann.give(key, 1, 1, "gift.crown");
    await answered(ann, "insufficient_coins");
    ann.give(key, 1, 1);
    await answered(ann, "insufficient_coins", "ok");
    ann.give(key, 2, 1);
    await answered(ann, "insufficient_coins", "ok", "gift_rate_limited");
    expect((await purses.balances())[0]).toBe(PURSE_START - 500);
  });

  it("not from a guest or who watches, nor to oneself, nor before the match or after it; a bot may be given one", async () => {
    const { world, purses, people, ann, eve, key } = await seated({ startsIn: 60_000, rounds: 1, people: ["ann", "ben", "cid", null] });
    const guest = await world.connect(undefined);
    ann.give(key, 1, 1);
    world.clock.advance(60_000);
    eve.give(key, 1, 1);
    guest.give(key, 1, 1);
    ann.give(key, 1, 0);
    expect([ann.answers(), eve.answers(), guest.answers()]).toEqual([["CUP_TABLE_NOT_SEATED", "CUP_TABLE_BAD_REQUEST"], ["ok", "CUP_TABLE_NOT_SEATED"], ["CUP_TABLE_SIGN_IN_REQUIRED"]]);
    ann.give(key, 1, 3);
    await vi.waitFor(() => expect(eve.gifts()).toEqual(["0>3 gift.espresso"]));
    world.play(people, () => isOver(ann));
    ann.give(key, 1, 3);
    expect(ann.answers().at(-1)).toBe("CUP_TABLE_NOT_SEATED");
    expect(giftsIn(ann.table()!.view)).toEqual(NONE);
    expect(await purses.balances()).toEqual([PURSE_START - 500, PURSE_START, PURSE_START, PURSE_START, PURSE_START]);
  });

  it("whoever joins during the round sees it, and it is gone as the round's result is shown", async () => {
    const { world, people, ann, eve, key } = await seated();
    ann.give(key, 1, 1);
    await answered(ann, "ok");
    const [late] = (await world.connectAll(["fay"])) as [Client];
    late.watch(key);
    expect([late.gifts(), giftsIn(late.watched()!.view)[1]]).toEqual([[], ESPRESSO]);
    world.play(people, () => ann.table()!.view.moment.kind === "round_result");
    for (const view of [ann.table()!.view, eve.watched()!.view]) expect(giftsIn(view)).toEqual(NONE);
  });

  it("one given between two rounds stays through the next, whatever else the table says meanwhile", async () => {
    const { world, people, ann, ben, key } = await seated();
    world.play(people, () => ann.table()!.view.moment.kind === "round_result");
    ann.give(key, 1, 2, "gift.espresso", "between");
    await accepted(ann, "between");
    ben.drop();
    expect(giftsIn(ann.table()!.view)[2]).toEqual(ESPRESSO);
    world.play(people, () => ann.table()!.view.game.currentRound === 2 && ann.table()!.view.moment.kind === "play");
    expect(giftsIn(ann.table()!.view)[2]).toEqual(ESPRESSO);
    world.play(people, () => ann.table()!.view.moment.kind === "round_result");
    expect(giftsIn(ann.table()!.view)).toEqual(NONE);
  });

  it("a payment that failed is told to the sender alone; the server's log says so, the cup's own lines do not, and it may be sent again at once", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { world, purses, ann, eve, key } = await seated();
    purses.before = () => Promise.reject(new Error("SECRET-IN-MESSAGE"));
    ann.give(key, 1, 1);
    await answered(ann, "gift_rate_limited");
    expect(said.mock.calls).toEqual([[`[cup] table ${key.cupId}/${key.stage}/${key.tableNo}: a gift failed (Error)`]]);
    expect(world.logged).toEqual([]);
    said.mockRestore();
    purses.before = async () => undefined;
    ann.give(key, 1, 1);
    await answered(ann, "gift_rate_limited", "ok");
    expect(eve.gifts()).toEqual(["0>1 gift.espresso"]);
  });
});

describe("the cup does not notice a gift", () => {
  it("the table says nothing, and its version and its timers stay", async () => {
    const { world, people, ann, ben, eve, key } = await seated();
    world.clock.runUntil(() => ann.table()!.view.game.deadlineAt !== undefined);
    const state = (): unknown => ({
      v: ann.table()!.v,
      tables: people.map((client) => client.tables().length),
      publics: eve.publics().length,
      timers: world.clock.pendingTimers(),
      next: world.clock.nextFireAt()
    });
    const before = state();
    ann.give(key, 1, 1);
    ben.give(key, 2, 0);
    await answered(ann, "ok");
    await answered(ben, "ok");
    expect(state()).toEqual(before);
  });

  it("a move is not held up by a payment, and one that ends after the table is gone is shown to nobody", async () => {
    const { world, purses, people, ann, eve, key } = await seated();
    let pay = (): void => undefined;
    const open = new Promise<void>((resolve) => (pay = resolve));
    purses.before = () => open;
    ann.give(key, 1, 1, "gift.espresso", "late");
    world.play(people, () => ann.table()!.view.game.completedTricks.length > 0);
    world.tables.dispose(key);
    pay();
    await vi.waitFor(() => expect(ann.replies().at(-1)).toEqual({ type: "CUP_TABLE_REPLY", requestId: "late", ok: true }));
    expect(eve.gifts()).toEqual([]);
    expect((await purses.balances())[0]).toBe(PURSE_START - 500);
  });

  it("a table rebuilt after a crash shows none of the gifts from before it, and takes new ones", async () => {
    const { world, people, ann, ben, key } = await seated();
    ann.give(key, 1, 1);
    await answered(ann, "ok");
    world.play(people, () => world.sink.checkpoints.length === 1);
    world.tables.dispose(key);
    world.clock.advance(1);
    world.restore(world.sink.checkpoints[0]!, { dealAttempt: 1 });
    ann.give(key, 1, 1, "gift.espresso", "again");
    await accepted(ann, "again");
    expect(giftsIn(ann.table()!.view)).toEqual(NONE);
    ben.give(key, 2, 0, "gift.espresso", "new");
    await accepted(ben, "new");
    const v = ann.table()!.v;
    world.clock.runUntil(() => ann.table()!.v > v);
    expect(giftsIn(ann.table()!.view)[0]).toEqual(ESPRESSO);
    expect(ben.gifts()).toEqual(["0>1 gift.espresso", "1>0 gift.espresso"]);
  });

  it("a match with gifts in it is the same match: every table message but for the gifts, the checkpoints, the result and its tie keys", async () => {
    const played = async (giving: boolean): Promise<unknown> => {
      const { world, people, ann, ben, eve, key } = await seated();
      if (giving) {
        ann.give(key, 1, 1);
        ben.give(key, 2, 3);
        await vi.waitFor(() => expect(eve.gifts()).toHaveLength(2));
      }
      world.play(people, () => isOver(ann));
      const bare = <T extends cup.SeatTableMessage | cup.PublicTableMessage>(message: T) => ({ ...message, view: { ...message.view, seats: message.view.seats.map(({ gift: _gift, ...seat }) => seat) } });
      return {
        told: [...people.map((client) => client.tables().map(bare)), eve.publics().map(bare)],
        checkpoints: world.sink.checkpoints,
        results: world.sink.results,
        now: world.clock.now(),
        logged: world.logged
      };
    };
    const quiet = await played(false);
    expect(await played(true)).toEqual(quiet);
    expect(JSON.stringify(quiet)).not.toContain("gift");
  });
});
