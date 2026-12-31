import { STORE_CATALOG } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { UserRecord } from "../../src/auth/AuthStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { PURCHASE_REASON, WalletService } from "../../src/wallet/WalletService.js";

function user(id: string): UserRecord {
  return {
    id,
    username: id,
    usernameNorm: id.toLowerCase(),
    passwordHash: "scrypt$fake",
    avatar: "avatar-01",
    createdAt: 1000,
    updatedAt: 1000
  };
}

describe("WalletService", () => {
  let storage: SqliteStorage;
  let wallet: WalletService;
  let ids: number;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    await storage.createUser(user("u1"));
    ids = 0;
    wallet = new WalletService({
      coins: storage,
      slots: storage,
      clock: () => 5000,
      createId: () => `led-${++ids}`
    });
  });

  afterEach(async () => {
    await storage.close();
  });

  it("grants the 5000 starting bonus on first call", async () => {
    expect(await wallet.grantSignupBonus("u1")).toBe(5000);
    expect(await storage.getBalance("u1")).toBe(5000);
  });

  it("is idempotent: a second signup grant does not double the balance", async () => {
    await wallet.grantSignupBonus("u1");
    expect(await wallet.grantSignupBonus("u1")).toBe(5000);
    expect(await storage.getBalance("u1")).toBe(5000);
  });

  it("getBalance is repair-on-read: it lazily grants the bonus for a fresh wallet", async () => {
    // Maks vēl nav aizskarts → tieša storage bilance ir 0.
    expect(await storage.getBalance("u1")).toBe(0);
    // getBalance nodrošina starta bonusu (jauns lietotājs / esošo backfill).
    expect(await wallet.getBalance("u1")).toBe(5000);
    expect(await storage.getBalance("u1")).toBe(5000);
  });

  it("credits an SP reward and is idempotent per gameToken", async () => {
    await wallet.grantSignupBonus("u1");
    expect(await wallet.creditSpReward("u1", "game-A", 100)).toEqual({ applied: true, balance: 5100 });
    // Tas pats tokens → idempotents (applied:false), neieskaita divreiz.
    expect(await wallet.creditSpReward("u1", "game-A", 100)).toEqual({ applied: false, balance: 5100 });
    // Cits tokens → ieskaita (applied:true).
    expect(await wallet.creditSpReward("u1", "game-B", 300)).toEqual({ applied: true, balance: 5400 });
  });

  it("purchaseItem debits the price, is idempotent per item, and derives owned items from the ledger", async () => {
    await wallet.grantSignupBonus("u1"); // 5000
    // Pirkums atskaita cenu.
    expect(await wallet.purchaseItem("u1", "theme.bubbles", 2000, "theme_purchase")).toEqual({
      ok: true,
      applied: true,
      balance: 3000
    });
    expect(await storage.getBalance("u1")).toBe(3000);
    // Atkārtots tās pašas preces pirkums = idempotents (applied:false), NEdebetē divreiz.
    expect(await wallet.purchaseItem("u1", "theme.bubbles", 2000, "theme_purchase")).toEqual({
      ok: true,
      applied: false,
      balance: 3000
    });
    expect(await storage.getBalance("u1")).toBe(3000);
    // Cita prece = atsevišķs debets.
    expect(await wallet.purchaseItem("u1", "theme.rain", 1000, "theme_purchase")).toEqual({
      ok: true,
      applied: true,
      balance: 2000
    });
    // Īpašumtiesības atvasinātas no ledger (reason theme_purchase, ref = itemId).
    expect([...(await wallet.listOwnedItems("u1"))].sort()).toEqual(["theme.bubbles", "theme.rain"]);
  });

  it("purchaseItem with bot_purchase reason is idempotent and unions into owned items", async () => {
    await wallet.grantSignupBonus("u1"); // 5000
    await wallet.adminAdjust("u1", "topup", 6_000_000); // 6_005_000
    // Tēma (reason theme_purchase).
    expect(await wallet.purchaseItem("u1", "theme.bubbles", 2000, "theme_purchase")).toEqual({
      ok: true,
      applied: true,
      balance: 6_003_000
    });
    // Bots (bot_purchase reason) — atsevišķa īpašumtiesību dimensija.
    expect(await wallet.purchaseItem("u1", "bot.supportHuman", 5_000_000, "bot_purchase")).toEqual({
      ok: true,
      applied: true,
      balance: 1_003_000
    });
    // Atkārtots bota pirkums = idempotents (applied:false), NEdebetē divreiz.
    expect(await wallet.purchaseItem("u1", "bot.supportHuman", 5_000_000, "bot_purchase")).toEqual({
      ok: true,
      applied: false,
      balance: 1_003_000
    });
    // listOwnedItems apvieno theme + bot ledger iemeslus.
    expect([...(await wallet.listOwnedItems("u1"))].sort()).toEqual(["bot.supportHuman", "theme.bubbles"]);
  });

  it.each(Object.entries(PURCHASE_REASON))("an item of kind %s is owned once it is paid for", async (kind, reason) => {
    await wallet.adminAdjust("u1", "topup", 1000);
    const bought = await wallet.purchaseItem("u1", `${kind}.any`, 400, reason);
    expect(bought).toEqual({ ok: true, applied: true, balance: 600 });
    expect(await wallet.listOwnedItems("u1")).toEqual([`${kind}.any`]);
  });

  it("owns every catalog item after buying all of them", async () => {
    await wallet.adminAdjust("u1", "topup", 1_000_000_000);
    for (const item of STORE_CATALOG) {
      expect((await wallet.purchaseItem("u1", item.id, item.price, PURCHASE_REASON[item.kind])).ok).toBe(true);
    }
    expect([...(await wallet.listOwnedItems("u1"))].sort()).toEqual(STORE_CATALOG.map((item) => item.id).sort());
  });

  it("purchaseItem rejects when balance is insufficient (no debit, not owned)", async () => {
    await wallet.grantSignupBonus("u1"); // 5000
    expect(await wallet.purchaseItem("u1", "theme.bubbles", 6000, "theme_purchase")).toEqual({
      ok: false,
      reason: "insufficient"
    });
    expect(await storage.getBalance("u1")).toBe(5000);
    expect(await wallet.listOwnedItems("u1")).toEqual([]);
  });

  it("purchaseItems takes the given price of each good, under the reason of its kind, and all are owned", async () => {
    await wallet.adminAdjust("u1", "topup", 1000);
    const goods = [
      { item: { id: "back.a", kind: "tile_back" }, price: 90 },
      { item: { id: "theme.a", kind: "theme" }, price: 300 }
    ] as const;
    expect(await wallet.purchaseItems("u1", goods)).toEqual({ ok: true, balance: 610 });
    expect(await storage.listLedgerRows("u1", "store_purchase")).toEqual([{ ref: "back.a", delta: -90, createdAt: 5000 }]);
    expect(await storage.listLedgerRows("u1", "theme_purchase")).toEqual([{ ref: "theme.a", delta: -300, createdAt: 5000 }]);
    expect([...(await wallet.listOwnedItems("u1"))].sort()).toEqual(["back.a", "theme.a"]);
  });

  it("purchaseItems takes nothing when the coins do not cover all, or one good is owned already", async () => {
    await wallet.adminAdjust("u1", "topup", 1000);
    const goods = ["back.a", "back.b"].map((id) => ({ item: { id, kind: "tile_back" as const }, price: 501 }));
    expect(await wallet.purchaseItems("u1", goods)).toEqual({ ok: false, reason: "insufficient" });
    await wallet.purchaseItem("u1", "back.b", 1, "store_purchase");
    expect(await wallet.purchaseItems("u1", goods)).toEqual({ ok: false, reason: "changed" });
    expect(await storage.getBalance("u1")).toBe(999);
    expect(await wallet.listOwnedItems("u1")).toEqual(["back.b"]);
  });

  it("sums SP rewards within the last 24h for the daily cap", async () => {
    await wallet.grantSignupBonus("u1");
    await wallet.creditSpReward("u1", "game-A", 100);
    await wallet.creditSpReward("u1", "game-B", 300);
    // clock() = 5000 (fiksēts); pēdējās 24h logs aptver abas balvas.
    expect(await wallet.spRewardLast24h("u1", 5000)).toBe(400);
    // Signup bonuss NETIEK skaitīts (cits reason).
    expect(await wallet.spRewardLast24h("u1", 5000)).not.toBe(5400);
  });

  it("clamps an SP reward to the remaining daily cap (no overshoot)", async () => {
    await wallet.grantSignupBonus("u1");
    await wallet.creditSpReward("u1", "seed", 2900); // jau nopelnīts šodien
    const r = await wallet.creditSpRewardCapped("u1", "g1", 300, 3000, 5000);
    expect(r.awarded).toBe(100); // min(300, 3000-2900)
    expect(await wallet.spRewardLast24h("u1", 5000)).toBe(3000);
  });

  it("never overspends the daily cap under concurrent rewards (per-user lock)", async () => {
    await wallet.grantSignupBonus("u1");
    await wallet.creditSpReward("u1", "seed", 2900);
    const [a, b] = await Promise.all([
      wallet.creditSpRewardCapped("u1", "g1", 300, 3000, 5000),
      wallet.creditSpRewardCapped("u1", "g2", 300, 3000, 5000)
    ]);
    // Serializēts: viens saņem 100, otrs 0 → kopā tieši atlikušais griestu apjoms.
    expect(a.awarded + b.awarded).toBe(100);
    expect(await wallet.spRewardLast24h("u1", 5000)).toBe(3000);
  });

  describe("MP entry fee / refund / payout (Phase 3)", () => {
    it("debits an entry fee and rejects when funds are insufficient", async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      const ok = await wallet.debitEntryFee("u1", "entry-A", 2000, "room");
      expect(ok).toEqual({ ok: true, balance: 3000 });
      const tooMuch = await wallet.debitEntryFee("u1", "entry-B", 4000, "room");
      expect(tooMuch).toEqual({ ok: false, reason: "insufficient" });
      // Bilance nemainās pēc noraidīta debeta.
      expect(await storage.getBalance("u1")).toBe(3000);
    });

    it("debit is idempotent per entryId (reconnect / replay never double-charges)", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.debitEntryFee("u1", "entry-A", 1000, "room");
      // Tas pats entryId → idempotents no-op, bilance nemainās.
      const replay = await wallet.debitEntryFee("u1", "entry-A", 1000, "room");
      expect(replay).toEqual({ ok: true, balance: 4000 });
      expect(await storage.getBalance("u1")).toBe(4000);
    });

    it("refunds exactly the matching entry and is idempotent per entryId", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.debitEntryFee("u1", "entry-A", 1500, "room"); // 3500
      expect(await wallet.refundEntryFee("u1", "entry-A", 1500)).toBe(5000);
      // Dubults refund (leave + TTL sweep) → idempotents, neieskaita divreiz.
      expect(await wallet.refundEntryFee("u1", "entry-A", 1500)).toBe(5000);
    });

    it("refund→rejoin the same room is NOT a free seat (entryId differs per occupation)", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.debitEntryFee("u1", "entry-1", 1000, "room"); // 4000
      await wallet.refundEntryFee("u1", "entry-1", 1000); // 5000
      // Atkārtota ieņemšana = JAUNS entryId → reāls debets (nevis idempotents no-op).
      const rejoin = await wallet.debitEntryFee("u1", "entry-2", 1000, "room");
      expect(rejoin).toEqual({ ok: true, balance: 4000 });
    });

    it("pays out a pot share once per match (idempotent by matchId)", async () => {
      await wallet.grantSignupBonus("u1");
      expect(await wallet.payoutCoins("u1", "match-X", 700)).toBe(5700);
      // Atkārtots GAME_OVER tam pašam match → idempotents, neizmaksā divreiz.
      expect(await wallet.payoutCoins("u1", "match-X", 700)).toBe(5700);
      // Cits match → izmaksā.
      expect(await wallet.payoutCoins("u1", "match-Y", 300)).toBe(6000);
    });
  });

  describe("settlePot", () => {
    const people = ["u1", "u2"];
    const shares = () => [
      { userId: "u1", amount: 700 },
      { userId: "u2", amount: 300 }
    ];
    const paid = [
      { userId: "u1", amount: 700, balance: 5700 },
      { userId: "u2", amount: 300, balance: 5300 }
    ];

    beforeEach(async () => {
      await storage.createUser(user("u2"));
      await wallet.grantSignupBonus("u2");
    });

    it.each([
      ["with the entry holds", () => new WalletService({ coins: storage, entryHolds: storage, clock: () => 5000 })],
      ["without them", () => wallet]
    ])("%s: pays every share once and answers with the shares in the same order", async (_name, make) => {
      const paying = make();
      await paying.grantSignupBonus("u1");

      expect(await paying.settlePot("match-X", people, shares)).toEqual(paid);
      expect(await paying.settlePot("match-X", people, shares)).toEqual(paid);
      expect(await storage.listLedgerRefs("u2", "mp_payout")).toEqual(["match-X"]);
    });

    it("a settled match has nothing left to refund", async () => {
      const paying = new WalletService({ coins: storage, entryHolds: storage, clock: () => 5000 });
      await paying.grantSignupBonus("u1");
      await paying.debitEntryFee("u1", "entry-1", 500, "match-X");

      await paying.settlePot("match-X", people, shares);

      expect(await paying.refundOrphanedEntries(async () => false)).toEqual([]);
    });

    it("a match that settles while its fees are being looked at is paid, not refunded too", async () => {
      const paying = new WalletService({ coins: storage, entryHolds: storage, clock: () => 5000 });
      await paying.grantSignupBonus("u1");
      await paying.debitEntryFee("u1", "entry-1", 500, "match-X");

      const refunded = await paying.refundOrphanedEntries(async () => {
        await paying.settlePot("match-X", people, shares);
        return false;
      });

      expect(refunded).toEqual([]);
      expect(await storage.getBalance("u1")).toBe(5200);
    });
  });

  describe("Weekly Cup entry fee", () => {
    it("takes the fee once per attempt, however often it is asked for", async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      expect(await wallet.debitCupEntry("u1", "cup-2026-W51:1", 2000)).toEqual({ ok: true, balance: 3000 });
      expect(await wallet.debitCupEntry("u1", "cup-2026-W51:1", 2000)).toEqual({ ok: true, balance: 3000 });
      expect(await storage.listLedgerRefs("u1", "cup_entry")).toEqual(["cup-2026-W51:1"]);
    });

    it("takes nothing when the balance does not cover the fee", async () => {
      await wallet.grantSignupBonus("u1");
      expect(await wallet.debitCupEntry("u1", "cup-2026-W51:1", 5001)).toEqual({ ok: false, reason: "insufficient" });
      expect(await storage.getBalance("u1")).toBe(5000);
      expect(await storage.listLedgerRefs("u1", "cup_entry")).toEqual([]);
    });

    it("returns the fee of an attempt once", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.debitCupEntry("u1", "cup-2026-W51:1", 2000);
      expect(await wallet.refundCupEntry("u1", "cup-2026-W51:1", 2000)).toBe(5000);
      expect(await wallet.refundCupEntry("u1", "cup-2026-W51:1", 2000)).toBe(5000);
      expect(await storage.listLedgerRefs("u1", "cup_refund")).toEqual(["cup-2026-W51:1"]);
    });

    it("a second attempt in the same cup is its own fee", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.debitCupEntry("u1", "cup-2026-W51:1", 2000);
      await wallet.refundCupEntry("u1", "cup-2026-W51:1", 2000);
      expect(await wallet.debitCupEntry("u1", "cup-2026-W51:2", 2000)).toEqual({ ok: true, balance: 3000 });
    });
  });

  describe("Weekly Cup donation", () => {
    it("takes and returns a donation once each, apart from a fee under the same key", async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      expect(await wallet.debitCupDonation("u1", "cup-2026-W51:1", 3000)).toEqual({ ok: true, balance: 2000 });
      expect(await wallet.debitCupDonation("u1", "cup-2026-W51:1", 3000)).toEqual({ ok: true, balance: 2000 });
      expect(await wallet.debitCupDonation("u1", "cup-2026-W51:2", 3000)).toEqual({ ok: false, reason: "insufficient" });
      expect(await wallet.debitCupEntry("u1", "cup-2026-W51:1", 2000)).toEqual({ ok: true, balance: 0 });
      expect(await wallet.refundCupDonation("u1", "cup-2026-W51:1", 3000)).toBe(3000);
      expect(await wallet.refundCupDonation("u1", "cup-2026-W51:1", 3000)).toBe(3000);
    });
  });

  describe("Weekly Cup prize", () => {
    it("pays a cup's prize once, however often it is asked for, and another cup's as its own", async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      expect(await wallet.creditCupPrize("u1", "cup-2026-W51", 9000)).toBe(14000);
      expect(await wallet.creditCupPrize("u1", "cup-2026-W51", 9000)).toBe(14000);
      // Asked again with another amount, the first one stands: the key is the cup, not the sum.
      expect(await wallet.creditCupPrize("u1", "cup-2026-W51", 1)).toBe(14000);
      expect(await storage.listLedgerRefs("u1", "cup_prize")).toEqual(["cup-2026-W51"]);
      expect(await wallet.creditCupPrize("u1", "cup-2026-W52", 500)).toBe(14500);
      expect(await storage.getBalance("u1")).toBe(14500);
    });
  });

  describe("Classic Domino fees and prizes", () => {
    const ENTRY = "room-1:e0:s0";

    it("takes a seat's fee once, however often it is asked for, and nothing it cannot cover", async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      expect(await wallet.debitClassicEntry("u1", ENTRY, 300)).toEqual({ ok: true, balance: 4700 });
      expect(await wallet.debitClassicEntry("u1", ENTRY, 300)).toEqual({ ok: true, balance: 4700 });
      expect(await wallet.debitClassicEntry("u1", "room-1:e1:s0", 4701)).toEqual({ ok: false, reason: "insufficient" });
      expect(await storage.listLedgerRefs("u1", "classic_entry")).toEqual([ENTRY]);
      expect(await storage.getBalance("u1")).toBe(4700);
      // A balance that is exactly the fee covers it, down to nothing.
      expect(await wallet.debitClassicEntry("u1", "room-1:e2:s0", 4700)).toEqual({ ok: true, balance: 0 });
    });

    it("returns a seat's fee once under the same key, and pays a prize once per match and seat", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.debitClassicEntry("u1", ENTRY, 300);
      expect(await wallet.refundClassicEntry("u1", ENTRY, 300)).toBe(5000);
      expect(await wallet.refundClassicEntry("u1", ENTRY, 300)).toBe(5000);
      expect(await wallet.payClassicPrize("u1", "room-1:m1:0", 840)).toBe(5840);
      expect(await wallet.payClassicPrize("u1", "room-1:m1:0", 840)).toBe(5840);
      expect(await storage.listLedgerRefs("u1", "classic_refund")).toEqual([ENTRY]);
      expect(await storage.listLedgerRefs("u1", "classic_payout")).toEqual(["room-1:m1:0"]);
    });

    it("pays the prize of a deleted account to nobody, and knows who is still there", async () => {
      await storage.createUser(user("u2"));
      for (const id of ["u1", "u2"]) {
        await wallet.grantSignupBonus(id);
        await wallet.debitClassicEntry(id, `room-1:e0:${id}`, 300);
      }
      expect([...(await wallet.stillThere(["u2", "u1"]))].sort()).toEqual(["u1", "u2"]);

      await storage.hardDeleteUser("u1");

      expect([...(await wallet.stillThere(["u2", "u1"]))]).toEqual(["u2"]);
      expect(await wallet.payClassicPrize("u1", "room-1:m1:0", 840)).toBeUndefined();
      expect(await wallet.payClassicPrize("u2", "room-1:m1:1", 360)).toBe(5060);
      expect(await storage.getBalance("u1")).toBe(0);
    });
  });

  describe("the Domino Tree", () => {
    it("takes the price of a step once, and nothing the balance cannot cover", async () => {
      await wallet.adminAdjust("u1", "topup", 400_000);
      expect(await wallet.buyTreeStep("u1", 1, 100_000)).toEqual({ ok: true, balance: 300_000 });
      expect(await wallet.buyTreeStep("u1", 1, 100_000)).toEqual({ ok: true, balance: 300_000 });
      expect(await wallet.buyTreeStep("u1", 2, 300_001)).toEqual({ ok: false, reason: "insufficient" });
      expect(await storage.listLedgerRows("u1", "tree_step")).toEqual([{ ref: "tree:step:1", delta: -100_000, createdAt: 5000 }]);
      // A balance that is exactly the price covers it, down to nothing.
      expect(await wallet.buyTreeStep("u1", 2, 300_000)).toEqual({ ok: true, balance: 0 });
    });

    it("pays the fruit of a day once and says whether it was this time", async () => {
      expect(await wallet.creditTreeFruit("u1", "20261224", 1_000)).toEqual({ applied: true, balance: 1_000 });
      expect(await wallet.creditTreeFruit("u1", "20261224", 3_000)).toEqual({ applied: false, balance: 1_000 });
      expect(await storage.listLedgerRows("u1", "tree_fruit")).toEqual([{ ref: "tree:20261224", delta: 1_000, createdAt: 5000 }]);
    });

    it("reads back when each step was bought and which days were collected", async () => {
      let now = 1_000;
      const later = new WalletService({ coins: storage, clock: () => (now += 1) });
      expect(await later.treeLedger("u1")).toEqual({ steps: [], collected: [] });
      await later.adminAdjust("u1", "topup", 400_000);
      await later.buyTreeStep("u1", 1, 100_000);
      await later.creditTreeFruit("u1", "20261223", 1_000);
      await later.buyTreeStep("u1", 2, 300_000);
      await later.creditTreeFruit("u1", "20261224", 3_000);

      expect(await later.treeLedger("u1")).toEqual({ steps: [1_002, 1_004], collected: ["20261223", "20261224"] });
    });
  });

  describe("settleSlotSpin", () => {
    const input = {
      userId: "u1",
      spinId: "spin-1",
      lineBet: 20,
      totalBet: 220,
      payout: 0,
      gridJson: '["WILD"]',
      winsJson: "[]",
      mathVersion: "domino-slots-math-v3"
    };

    it("applies the bet and the payout in a single settlement", async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      const result = await wallet.settleSlotSpin({ ...input, payout: 500 });
      expect(result).toMatchObject({ ok: true, applied: true, balance: 5280 });
      expect(await storage.getBalance("u1")).toBe(5280);
    });

    it("is idempotent by spinId and replays the recorded grid", async () => {
      await wallet.grantSignupBonus("u1");
      await wallet.settleSlotSpin({ ...input, payout: 500, gridJson: '["FIRST"]' });
      // Atkārtojums ar citu režģi un citu izmaksu nedrīkst ne kustināt naudu, ne
      // aizstāt ierakstīto iznākumu — klients nevar pārmest kauliņus ar retry.
      const replay = await wallet.settleSlotSpin({
        ...input,
        payout: 9999,
        gridJson: '["SECOND"]'
      });
      expect(replay).toMatchObject({ ok: true, applied: false, balance: 5280 });
      if (!replay.ok) throw new Error("unreachable");
      expect(replay.spin.gridJson).toBe('["FIRST"]');
      expect(await storage.getBalance("u1")).toBe(5280);
    });

    it("rejects a bet the balance cannot cover without writing anything", async () => {
      await wallet.grantSignupBonus("u1");
      const result = await wallet.settleSlotSpin({ ...input, totalBet: 99_999 });
      expect(result).toEqual({ ok: false, reason: "insufficient", balance: 5000 });
      expect(await storage.getBalance("u1")).toBe(5000);
      expect(await wallet.getSlotSpin("u1", "spin-1")).toBeUndefined();
    });

    it("rejects fractional or non-finite amounts before they reach the database", async () => {
      // SQLite nav STRICT: bez šī sarga daļskaitlis/Infinity klusi nonāktu INTEGER kolonnā.
      await wallet.grantSignupBonus("u1");
      await expect(wallet.settleSlotSpin({ ...input, totalBet: 220.5 })).rejects.toThrow(
        /safe integer/u
      );
      await expect(wallet.settleSlotSpin({ ...input, payout: Number.POSITIVE_INFINITY })).rejects.toThrow(
        /safe integer/u
      );
      await expect(wallet.settleSlotSpin({ ...input, payout: -1 })).rejects.toThrow(/safe integer/u);
      expect(await storage.getBalance("u1")).toBe(5000);
    });

    it("reports unsupported when the storage has no slot capability", async () => {
      const noSlots = new WalletService({ coins: storage, clock: () => 5000 });
      expect(await noSlots.settleSlotSpin(input)).toEqual({ ok: false, reason: "unsupported" });
      expect(await noSlots.getSlotSpin("u1", "spin-1")).toBeUndefined();
    });
  });
});
