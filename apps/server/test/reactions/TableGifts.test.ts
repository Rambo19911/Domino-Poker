import type { GiftId, SeatGift } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GiftTill } from "../../src/reactions/GiftTill.js";
import { TableGifts, type GiftSender } from "../../src/reactions/TableGifts.js";
import type { Spend, SpendResult } from "../../src/storage/CoinStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";

/** Gifts at one table, whatever the game: paid from real wallets, with a fault put between the wallet and the table where a test needs one. */

const START = 5_000;
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let storage: SqliteStorage;
let wallet: WalletService;
let now: number;

beforeEach(async () => {
  now = 1_000;
  storage = new SqliteStorage({ filename: ":memory:" });
  wallet = new WalletService({ coins: storage, clock: () => now });
  for (const id of ["ann", "ben"]) {
    await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    await wallet.getBalance(id);
  }
});

afterEach(() => storage.close());

type Pay = (userId: string, spend: Spend) => Promise<SpendResult>;

function table({ spend = (userId, what) => wallet.spend(userId, what), till = new GiftTill({ spend }), name = "room-1" }: { spend?: Pay; till?: GiftTill; name?: string } = {}) {
  const gifts = new TableGifts(till, name, now);
  const match = { on: true };
  const from = (userId: string | undefined, seat: number | undefined): GiftSender => ({ userId, seatNow: () => (match.on ? seat : undefined), matchOn: () => match.on });
  const give = async (n: number, giftId: GiftId = "gift.espresso", toSeat: 0 | 1 | 2 | 3 = 2, sender = from("ann", 0)) =>
    gifts.send(sender, { toSeat, giftId, uuid: uuid(n) }, now);
  const shown = (): (SeatGift | undefined)[] => [0, 1, 2, 3].map((seat) => gifts.at(seat));
  return { gifts, match, from, give, shown, till };
}

const refused = (error: string) => ({ ok: false, error });
const given = (giftId: GiftId, balance: number, audience: string) => ({ ok: true, gift: { fromSeat: 0, toSeat: 2, giftId }, balance, audience });

describe("a gift at a table", () => {
  it("is paid at the list's price, told to the table, and shown beside the seat it is for", async () => {
    const { give, shown } = table();
    expect(await give(1, "gift.rose")).toEqual(given("gift.rose", START - 1_500, "table"));
    expect(shown()).toEqual([undefined, undefined, { giftId: "gift.rose", count: 1 }, undefined]);
    expect([await wallet.getBalance("ann"), await wallet.getBalance("ben")]).toEqual([START - 1_500, START]);
  });

  it("asked for again with its uuid it succeeds, costs nothing more, and only the sender is told", async () => {
    const { give, shown } = table();
    await give(1);
    for (const at of [1_001, 9_000, 60_000]) {
      now = at;
      expect(await give(1)).toEqual(given("gift.espresso", START - 500, "sender"));
    }
    expect(shown()[2]).toEqual({ giftId: "gift.espresso", count: 1 });
    expect(await wallet.getBalance("ann")).toBe(START - 500);
  });

  it("asked for many times at once it is paid and shown once", async () => {
    const { give, shown } = table();
    const verdicts = await Promise.all(Array.from({ length: 8 }, () => give(1)));
    expect(verdicts.map((verdict) => verdict.ok && verdict.audience).sort()).toEqual([...Array<string>(7).fill("sender"), "table"]);
    expect([shown()[2]?.count, await wallet.getBalance("ann")]).toEqual([1, START - 500]);
  });

  it("its uuid with another gift or for another seat is a mismatch, and changes nothing", async () => {
    const { give, shown } = table();
    await give(1);
    now += 10_000;
    expect(await give(1, "gift.clover")).toEqual(refused("gift_mismatch"));
    expect(await give(1, "gift.espresso", 3)).toEqual(refused("gift_mismatch"));
    expect(shown()).toEqual([undefined, undefined, { giftId: "gift.espresso", count: 1 }, undefined]);
    expect(await wallet.getBalance("ann")).toBe(START - 500);
  });

  it("nor is it good at another table: one payment is one gift", async () => {
    const first = table();
    await first.give(1);
    now += 10_000;
    const second = table({ name: "room-2", till: first.till });
    expect(await second.give(1)).toEqual(refused("gift_mismatch"));
    expect(second.shown()[2]).toBeUndefined();
  });

  it("the last one is shown, with how many the seat was given in the round", async () => {
    const { give, from, shown } = table();
    await give(1, "gift.rose");
    await give(2, "gift.espresso", 2, from("ben", 1));
    expect(shown()[2]).toEqual({ giftId: "gift.espresso", count: 2 });
  });
});

describe("what is refused before anything is paid", () => {
  it("a guest, one without a seat, and a gift to oneself", async () => {
    const asked: string[] = [];
    const { give, from } = table({ spend: async (userId) => (asked.push(userId), { status: "insufficient_coins" }) });
    expect(await give(1, "gift.rose", 2, from(undefined, 0))).toEqual(refused("account_needed"));
    expect(await give(1, "gift.rose", 2, from("ann", undefined))).toEqual(refused("not_playing"));
    expect(await give(1, "gift.rose", 0)).toEqual(refused("own_seat"));
    expect(asked).toEqual([]);
  });

  it("a second gift within ten seconds, from any table the account is at", async () => {
    const first = table();
    const second = table({ name: "room-2", till: first.till });
    await first.give(1);
    now += 9_999;
    expect(await first.give(2)).toEqual(refused("gift_rate_limited"));
    expect(await second.give(3)).toEqual(refused("gift_rate_limited"));
    expect(await second.give(4, "gift.espresso", 2, second.from("ben", 0))).toMatchObject({ ok: true });
    now += 1;
    expect(await second.give(3)).toMatchObject({ ok: true });
    expect(await wallet.getBalance("ann")).toBe(START - 1_000);
  });

  it("a second gift while the first is being paid", async () => {
    const { give } = table();
    const verdicts = await Promise.all([give(1), give(2)]);
    expect(verdicts).toEqual([given("gift.espresso", START - 500, "table"), refused("gift_rate_limited")]);
  });
});

describe("a refusal by the wallet is no trap", () => {
  it("too few coins take nothing, and a cheaper gift may be sent at once", async () => {
    const { give, shown } = table();
    expect(await give(1, "gift.crown")).toEqual(refused("insufficient_coins"));
    expect(shown()[2]).toBeUndefined();
    expect(await give(2)).toMatchObject({ ok: true, balance: START - 500 });
  });

  it("a wallet that cannot be asked rejects, and the same request may be sent at once", async () => {
    let broken = true;
    const { give } = table({ spend: async (userId, what) => (broken ? Promise.reject(new Error("no database")) : wallet.spend(userId, what)) });
    await expect(give(1)).rejects.toThrow("no database");
    broken = false;
    expect(await give(1)).toEqual(given("gift.espresso", START - 500, "table"));
  });

  it("paid, but the answer was lost: the same request is shown to the table then, once, and costs nothing more", async () => {
    let lost = true;
    const { give, shown } = table({
      spend: async (userId, what) => {
        const paid = await wallet.spend(userId, what);
        if (lost) throw new Error("connection lost after the commit");
        return paid;
      }
    });
    await expect(give(1)).rejects.toThrow("connection lost");
    expect(shown()[2]).toBeUndefined();
    lost = false;
    now += 3_000;
    expect(await give(1)).toEqual(given("gift.espresso", START - 500, "table"));
    expect(await give(1)).toEqual(given("gift.espresso", START - 500, "sender"));
    expect(shown()[2]).toEqual({ giftId: "gift.espresso", count: 1 });
  });

  it("a table built again after a crash does not show again what was paid before it", async () => {
    const before = table();
    await before.give(1);
    now += 1;
    const after = table();
    expect(await after.give(1)).toEqual(given("gift.espresso", START - 500, "sender"));
    expect(after.shown()[2]).toBeUndefined();
  });
});

describe("while the gift is being paid", () => {
  /** A table whose wallet waits for `go`. */
  function slow() {
    let go = (): void => undefined;
    const open = new Promise<void>((resolve) => (go = resolve));
    return { ...table({ spend: async (userId, what) => (await open, wallet.spend(userId, what)) }), go: () => go() };
  }

  it("the round ends: the gift is shown in the next one", async () => {
    const { gifts, give, shown, go } = slow();
    const sent = give(1);
    gifts.roundOver(1);
    go();
    expect(await sent).toMatchObject({ ok: true, audience: "table" });
    expect(shown()[2]).toEqual({ giftId: "gift.espresso", count: 1 });
  });

  it("the sender leaves: the gift they paid for is shown all the same", async () => {
    const { gifts, go } = slow();
    let seat: number | undefined = 0;
    const sent = gifts.send({ userId: "ann", seatNow: () => seat, matchOn: () => true }, { toSeat: 2, giftId: "gift.espresso", uuid: uuid(1) }, now);
    seat = undefined;
    go();
    expect(await sent).toEqual(given("gift.espresso", START - 500, "table"));
  });

  it("the match ends: the coins are gone, the sender is told so, and no table shows it", async () => {
    const { match, give, shown, go } = slow();
    const sent = give(1);
    match.on = false;
    go();
    expect(await sent).toEqual(given("gift.espresso", START - 500, "sender"));
    expect(shown()[2]).toBeUndefined();
  });
});

describe("the end of a round", () => {
  it("takes the gifts away, once: told again of the same round, those given since stay", async () => {
    const { gifts, give, shown } = table();
    expect(gifts.roundOver(1)).toBe(false);
    await give(1);
    expect(gifts.roundOver(2)).toBe(true);
    expect(shown()[2]).toBeUndefined();
    now += 10_000;
    await give(2);
    expect(gifts.roundOver(2)).toBe(false);
    expect(shown()[2]).toEqual({ giftId: "gift.espresso", count: 1 });
    expect(gifts.roundOver(3)).toBe(true);
  });
});
