import { describe, expect, it, vi } from "vitest";

import type { MatchSeatRecord, MatchStartedRecord } from "../../src/storage/StoragePort.js";
import { MatchPayoutService } from "../../src/wallet/MatchPayoutService.js";
import type { PaidShare } from "../../src/storage/EntryHoldStore.js";
import type { PayoutWallet } from "../../src/wallet/MatchPayoutService.js";

/** Viltus maks: reģistrē izmaksas, atgriež pieaugošu bilanci uz lietotāju. `gone`: whose account is deleted by then. */
function fakeWallet(gone: readonly string[] = []) {
  const calls: { userId: string; matchId: string; amount: number }[] = [];
  const balances = new Map<string, number>();
  return {
    calls,
    settlePot: (async (matchId, people, sharesOf) =>
      sharesOf(people.filter((userId) => !gone.includes(userId))).map(({ userId, amount }) => {
        calls.push({ userId, matchId, amount });
        const balance = (balances.get(userId) ?? 5000) + amount;
        balances.set(userId, balance);
        return { userId, amount, balance };
      })) satisfies PayoutWallet["settlePot"]
  };
}

function seat(
  index: number,
  kind: "human" | "bot",
  opts: { userId?: string; clientId?: string } = {}
): MatchSeatRecord {
  return {
    seatIndex: index,
    corePlayerId: String(index + 1),
    kind,
    ...(opts.clientId !== undefined ? { clientId: opts.clientId } : {}),
    ...(opts.userId !== undefined ? { userId: opts.userId } : {})
  };
}

function startedRecord(
  matchId: string,
  players: readonly MatchSeatRecord[],
  pot: number | undefined
): MatchStartedRecord {
  return {
    matchId,
    seed: "seed",
    numberOfRounds: 7,
    players,
    startedAt: 1000,
    ...(pot !== undefined ? { pot } : {})
  };
}

describe("MatchPayoutService", () => {
  it("a match nobody can be paid for still settles, so its fees are not refunded later", async () => {
    const settlePot = vi.fn().mockResolvedValue([]);
    const svc = new MatchPayoutService({ wallet: { settlePot } });
    svc.matchStarted(startedRecord("m1", [seat(0, "human", { userId: "u1" })], 100));
    svc.playerForfeited("m1", "1");

    expect(await svc.gameOver("m1", ["1"])).toEqual([]);

    expect(settlePot).toHaveBeenCalledWith("m1", [], expect.any(Function));
  });

  it("a cancelled match is forgotten with its holds in place, so its fees can be refunded", async () => {
    const releaseRoomHolds = vi.fn().mockResolvedValue(undefined);
    const wallet = { ...fakeWallet(), releaseRoomHolds };
    const svc = new MatchPayoutService({ wallet });
    svc.matchStarted(startedRecord("m1", [seat(0, "human", { userId: "u1", clientId: "c1" })], 100));

    svc.matchCancelled("m1");

    expect(svc.isPending("m1")).toBe(false);
    expect(await svc.gameOver("m1", ["1"])).toEqual([]);
    expect(wallet.calls).toEqual([]);
    expect(releaseRoomHolds).not.toHaveBeenCalled();
  });

  it("a settlement under way is not cancelled, stays pending until it is done, and can be waited for", async () => {
    let pay = (): void => undefined;
    const settlePot = vi.fn(() => new Promise<readonly PaidShare[]>((resolve) => (pay = () => resolve([{ userId: "u1", amount: 100, balance: 5100 }]))));
    const svc = new MatchPayoutService({ wallet: { settlePot } });
    svc.matchStarted(startedRecord("m1", [seat(0, "human", { userId: "u1", clientId: "c1" })], 100));
    const paid = svc.gameOver("m1", ["1"]);

    svc.matchCancelled("m1");
    expect(svc.isPending("m1")).toBe(true);
    let settled = false;
    const waiting = svc.settled().then(() => (settled = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    pay();
    await waiting;
    expect(await paid).toEqual([{ clientId: "c1", userId: "u1", amount: 100, balance: 5100 }]);
    expect(svc.isPending("m1")).toBe(false);
  });

  it("reports a paid match as pending until it is settled or abandoned", async () => {
    const svc = new MatchPayoutService({ wallet: fakeWallet() });
    expect(svc.isPending("m1")).toBe(false);

    svc.matchStarted(startedRecord("m1", [seat(0, "human", { userId: "u1", clientId: "c1" })], 100));
    expect(svc.isPending("m1")).toBe(true);

    await svc.gameOver("m1", ["1"]);
    expect(svc.isPending("m1")).toBe(false);
  });

  it("releases the holds of an abandoned match (the pot is forfeited, not refunded later)", async () => {
    const releaseRoomHolds = vi.fn().mockResolvedValue(undefined);
    const svc = new MatchPayoutService({ wallet: { ...fakeWallet(), releaseRoomHolds } });
    svc.matchStarted(startedRecord("m1", [seat(0, "human", { userId: "u1", clientId: "c1" })], 100));

    svc.matchAbandoned("m1");

    expect(releaseRoomHolds).toHaveBeenCalledWith("m1");
    expect(svc.isPending("m1")).toBe(false);
  });

  it("splits a pot 70/30 between the top-2 registered humans (remainder to 1st)", async () => {
    const wallet = fakeWallet();
    const svc = new MatchPayoutService({ wallet });
    const roster = [
      seat(0, "human", { userId: "u1", clientId: "c1" }),
      seat(1, "human", { userId: "u2", clientId: "c2" }),
      seat(2, "human", { userId: "u3", clientId: "c3" }),
      seat(3, "human", { userId: "u4", clientId: "c4" })
    ];
    svc.matchStarted(startedRecord("m1", roster, 250));
    // standings: 1. vieta core "2" (u2), 2. vieta core "1" (u1), tad pārējie.
    const results = await svc.gameOver("m1", ["2", "1", "3", "4"]);

    expect(results).toEqual([
      { clientId: "c2", userId: "u2", amount: 175, balance: 5175 }, // 250-75
      { clientId: "c1", userId: "u1", amount: 75, balance: 5075 } // floor(250*0.3)
    ]);
  });

  it("gives 100% to the single registered human (A2)", async () => {
    const wallet = fakeWallet();
    const svc = new MatchPayoutService({ wallet });
    const roster = [
      seat(0, "human", { userId: "u1", clientId: "c1" }),
      seat(1, "bot"),
      seat(2, "bot"),
      seat(3, "bot")
    ];
    svc.matchStarted(startedRecord("m1", roster, 50));
    const results = await svc.gameOver("m1", ["2", "1", "3", "4"]);
    expect(results).toEqual([{ clientId: "c1", userId: "u1", amount: 50, balance: 5050 }]);
    // Boti nesaņem neko.
    expect(wallet.calls).toHaveLength(1);
  });

  it("excludes forfeited humans even if their bot-played seat finishes top-2", async () => {
    const wallet = fakeWallet();
    const svc = new MatchPayoutService({ wallet });
    const roster = [
      seat(0, "human", { userId: "u1", clientId: "c1" }),
      seat(1, "human", { userId: "u2", clientId: "c2" }),
      seat(2, "human", { userId: "u3", clientId: "c3" }),
      seat(3, "bot")
    ];
    svc.matchStarted(startedRecord("m1", roster, 300));
    svc.playerForfeited("m1", "1"); // u1 forfeitē
    // standings: 1. vieta core "1" (u1, forfeitējis → izslēgts), tad "2", "3".
    const results = await svc.gameOver("m1", ["1", "2", "3", "4"]);
    // Izmaksā u2 (70%) un u3 (30%); u1 izlaists.
    expect(results.map((r) => r.userId)).toEqual(["u2", "u3"]);
    expect(results[0]!.amount).toBe(210); // 300-90
    expect(results[1]!.amount).toBe(90); // floor(300*0.3)
  });

  it("is idempotent: a second gameOver pays nothing (cache cleared)", async () => {
    const wallet = fakeWallet();
    const svc = new MatchPayoutService({ wallet });
    svc.matchStarted(
      startedRecord("m1", [seat(0, "human", { userId: "u1", clientId: "c1" })], 100)
    );
    await svc.gameOver("m1", ["1"]);
    const second = await svc.gameOver("m1", ["1"]);
    expect(second).toEqual([]);
    expect(wallet.calls).toHaveLength(1);
  });

  it("ignores free games (no pot) and abandoned matches", async () => {
    const wallet = fakeWallet();
    const svc = new MatchPayoutService({ wallet });
    // Bezmaksas (pot izlaists) → nekešo → nav izmaksas.
    svc.matchStarted(startedRecord("free", [seat(0, "human", { userId: "u1" })], undefined));
    expect(await svc.gameOver("free", ["1"])).toEqual([]);
    // Pamesta maksas spēle → nav kam izmaksāt.
    svc.matchStarted(startedRecord("ab", [seat(0, "human", { userId: "u1" })], 100));
    svc.matchAbandoned("ab");
    expect(await svc.gameOver("ab", ["1"])).toEqual([]);
    expect(wallet.calls).toHaveLength(0);
  });

  it.each([
    { gone: ["u1"], paid: { u2: 210, u3: 90 } },
    { gone: ["u2"], paid: { u1: 210, u3: 90 } },
    { gone: ["u3"], paid: { u1: 210, u2: 90 } },
    { gone: ["u1", "u2"], paid: { u3: 300 } },
    { gone: ["u1", "u2", "u3"], paid: {} }
  ])("the pot goes to the best two who still have an account: without $gone it is $paid", async ({ gone, paid }) => {
    const svc = new MatchPayoutService({ wallet: fakeWallet(gone) });
    svc.matchStarted(startedRecord("m1", [1, 2, 3].map((n) => seat(n - 1, "human", { userId: `u${n}`, clientId: `c${n}` })), 300));

    const results = await svc.gameOver("m1", ["1", "2", "3"]);

    expect(Object.fromEntries(results.map(({ userId, amount }) => [userId, amount]))).toEqual(paid);
    expect(results.every(({ clientId, userId }) => clientId === userId.replace("u", "c"))).toBe(true);
  });

  it("reports a payout DB error without throwing (fire-and-forget safety)", async () => {
    const onError = vi.fn();
    const wallet = {
      settlePot: vi.fn().mockRejectedValue(new Error("db down"))
    };
    const svc = new MatchPayoutService({ wallet, onError });
    svc.matchStarted(
      startedRecord("m1", [seat(0, "human", { userId: "u1", clientId: "c1" })], 100)
    );
    const results = await svc.gameOver("m1", ["1"]);
    expect(results).toEqual([]); // izmaksa neizdevās → nav push
    expect(onError).toHaveBeenCalledOnce();
  });
});
