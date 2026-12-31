import { randomUUID } from "node:crypto";

import { BOSS_TICKETS, bossPoints, STARTING_COINS, type BossTicketTier, type SoldItem, type SoldKind, type TreeRecord } from "@domino-poker/shared";

import type { BossTicketStore, BuyBossTicketResult } from "../storage/BossTicketStore.js";
import type { ApplyLedgerResult, ApplyLedgersResult, CoinStore, LedgerEntryInput, Spend, SpendResult } from "../storage/CoinStore.js";
import type { EntryHoldStore, PaidShare } from "../storage/EntryHoldStore.js";
import { holdPursesThere, type Script, type ScriptRunner } from "../storage/script.js";
import type { SlotSpinRecord, SlotStore } from "../storage/SlotStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

export type PurchaseReason = "theme_purchase" | "bot_purchase" | "store_purchase";

/**
 * The ledger reason a purchase of each item kind is written under. Ownership is read back
 * from these same reasons, so a kind that can be bought can also be owned. Themes and the
 * bot keep the reasons their existing purchases already have.
 */
export const PURCHASE_REASON: Readonly<Record<SoldKind, PurchaseReason>> = {
  theme: "theme_purchase",
  bot_assistant: "bot_purchase",
  tile_back: "store_purchase",
  tile_material: "store_purchase",
  avatar_frame: "store_purchase",
  title: "store_purchase",
  nameplate: "store_purchase",
  medallion: "store_purchase",
  banner: "store_purchase",
  sound_pack: "store_purchase",
  slam_fx: "store_purchase",
  victory_fx: "store_purchase",
  sticker_pack: "store_purchase",
  vault_tier: "store_purchase"
};
const OWNERSHIP_REASONS: readonly PurchaseReason[] = [...new Set(Object.values(PURCHASE_REASON))];

type CreditReason = "cup_donation_refund" | "classic_refund" | "tree_fruit";

const TREE_STEP_REF = "tree:step:";
const TREE_FRUIT_REF = "tree:";

/** A good and what is paid for it here, which is not always its price in the catalogue. */
export interface PricedGood {
  readonly item: Pick<SoldItem, "id" | "kind">;
  readonly price: number;
}

/** Viena uzvarētāja daļa no mača bankas. */
export interface PotShare {
  readonly userId: string;
  readonly amount: number;
}

export interface WalletServiceOptions {
  /** One storage for all: a boss ticket is written in the transaction that takes its coins. */
  readonly coins: CoinStore & BossTicketStore & ScriptRunner;
  readonly clock: Clock;
  /** Ledger rindas id ģenerators (injicējams testiem); noklusējums `randomUUID`. */
  readonly createId?: () => string;
  /**
   * Slotu griezienu glabātuve (tā pati instance, kas `coins` — atsevišķa saskarne
   * tikai tipēšanai). Nav obligāta: ja glabātuve to neatbalsta, `settleSlotSpin`
   * nav pieejams un `index.ts` slotu maršrutu nereģistrē.
   */
  readonly slots?: SlotStore;
  /**
   * Turēto MP iemaksu glabātuve (tā pati instance, kas `coins`). Ar to restarts vai
   * krahs maksas istabas/mača laikā vairs nesadedzina iemaksas: sk. `debitEntryFee` un
   * `refundOrphanedEntries`. Bez tās turējumu metodes ir no-op (uzvedība kā agrāk).
   */
  readonly entryHolds?: EntryHoldStore;
}

/**
 * Zelta monētu maka aplikācijas slānis — biznesa noteikumi (summas no
 * `@domino-poker/shared` ekonomikas konstantēm) virs `CoinStore` (DB). Serveris ir
 * autoritatīvs; visas izmaiņas iet caur šejieni, nekad tieši storage.
 *
 * **Starta bonusa stratēģija (repair-on-read):** bonuss tiek piešķirts slinki, kad
 * maks pirmo reizi tiek aizskarts. `grantSignupBonus` (reģistrācijā) un `getBalance`
 * (jebkurš lasījums) abi to nodrošina idempotenti (ledger atslēga `signup/userId`).
 * Tas vienlaikus sedz: jaunu lietotāju, esošo lietotāju retroaktīvu backfill (A5) un
 * noturību, ja reģistrācijas bonusa raksts kādreiz neizdotos.
 */
type DebitResult = { ok: true; balance: number } | { ok: false; reason: "insufficient" };

export class WalletService {
  private readonly coins: CoinStore & BossTicketStore & ScriptRunner;
  private readonly slots: SlotStore | undefined;
  private readonly entryHolds: EntryHoldStore | undefined;
  private readonly clock: Clock;
  private readonly createId: () => string;
  /** Per-lietotāja secības ķēde (serializē griestu-pārbaudi + kreditēšanu; pašattīrās). */
  private readonly userChains = new Map<string, Promise<void>>();

  constructor(options: WalletServiceOptions) {
    this.coins = options.coins;
    this.slots = options.slots;
    this.entryHolds = options.entryHolds;
    this.clock = options.clock;
    this.createId = options.createId ?? (() => randomUUID());
  }

  /**
   * Serializē darbības uz vienu lietotāju (in-process; vienas instances, kā
   * `RateLimiter`). Novērš sacensību starp "summē-līdz-griestiem" lasījumu un
   * kreditēšanu, kad viens lietotājs vienlaikus pabeidz divas SP spēles.
   */
  private withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.userChains.get(userId) ?? Promise.resolve();
    const run = prev.then(fn, fn); // gaida iepriekšējo (arī ja tas neizdevās), tad palaiž fn
    const tail = run.then(
      () => undefined,
      () => undefined
    );
    this.userChains.set(userId, tail);
    void tail.then(() => {
      if (this.userChains.get(userId) === tail) {
        this.userChains.delete(userId);
      }
    });
    return run;
  }

  /**
   * Idempotenti piešķir starta bonusu (`signup/userId`). Drošs saukt vairākkārt —
   * tikai pirmais reālais grants notiek. Atgriež bilanci pēc nodrošināšanas.
   */
  async grantSignupBonus(userId: string): Promise<number> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: STARTING_COINS,
      reason: "signup",
      ref: userId,
      now: this.clock()
    });
    // Kredīts nekad nevar būt "insufficient"; sargs tipam.
    return result.ok ? result.balance : 0;
  }

  /**
   * Konta bilance. Repair-on-read: vispirms idempotenti nodrošina starta bonusu
   * (jauns lietotājs / esošo backfill), tad atgriež pašreizējo bilanci.
   */
  async getBalance(userId: string): Promise<number> {
    return this.grantSignupBonus(userId);
  }

  /**
   * Ieskaita SP balvu (Fāze 2). Idempotents pēc `gameToken` (ref) — atkārtots
   * pieprasījums ar to pašu tokenu neieskaita divreiz (papildu DB-līmeņa sargs virs
   * vienreizējā in-memory tokena). Atgriež `applied` (vai TIKKO tika ieskaitīts, NE
   * idempotents no-op) + bilanci. `applied` ļauj `/sp/complete` ziņot ĪSTO `awarded`
   * (dublikātā 0), kreditējot katrā izsaukumā recoverability dēļ.
   */
  async creditSpReward(
    userId: string,
    gameToken: string,
    amount: number
  ): Promise<{ applied: boolean; balance: number }> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: amount,
      reason: "sp_reward",
      ref: gameToken,
      now: this.clock()
    });
    return result.ok
      ? { applied: result.applied, balance: result.balance }
      : { applied: false, balance: await this.coins.getBalance(userId) };
  }

  /**
   * MP dalības maksas debets (Fāze 3). Atomiski atskaita `fee` no `userId` bilances,
   * ja pietiek (`minBalance: 0`). Idempotents pēc `entryId` (vienreizēja sēdvietas
   * ieņemšanas atslēga, NE roomId — citādi refund→rejoin tai pašai istabai būtu
   * no-op = bezmaksas sēdvieta). `entryId` korelē debetu ar tā refundu/payout.
   * `{ ok:false }` ja bilance nepietiek (sēdvieta netiek piešķirta).
   *
   * The fee is held for `roomId` from the moment it is taken (one transaction): if the process dies before it is
   * returned or the match is settled, `refundOrphanedEntries` gives it back. So `roomId` has to be live by then.
   */
  async debitEntryFee(
    userId: string,
    entryId: string,
    fee: number,
    roomId: string
  ): Promise<DebitResult> {
    const { entryHolds } = this;
    return this.debitOnce(userId, "mp_entry", entryId, fee, entryHolds && ((debit) => entryHolds.takeEntryFee(debit, roomId)));
  }

  /**
   * MP dalības maksas refunds (Fāze 3). Idempotents pēc `entryId` — atkārtots refund
   * (piem. leave + TTL sweep vienlaikus) neieskaita divreiz. Refundē TIEŠI to
   * sēdvietas ieņemšanu, ko `debitEntryFee` atskaitīja. Atgriež bilanci pēc kreditēšanas.
   */
  async refundEntryFee(userId: string, entryId: string, fee: number): Promise<number> {
    const result = await this.coins.applyLedger(this.entryRefund(userId, entryId, fee));
    // Atmaksāts → turējums vairs nav vajadzīgs. Secība ir svarīga: vispirms nauda,
    // tad turējums. Krahs starp abiem atstāj turējumu, un nākamā saskaņošana atkārto
    // (idempotento) atmaksu un tad to noņem — nauda nekad nepazūd un nedubultojas.
    await this.entryHolds?.releaseEntryHold(entryId);
    return result.ok ? result.balance : this.coins.getBalance(userId);
  }

  private entryRefund(userId: string, entryId: string, fee: number): LedgerEntryInput {
    return { id: this.createId(), userId, delta: fee, reason: "mp_refund", ref: entryId, now: this.clock() };
  }

  /**
   * Weekly Cup entry fee for one attempt (`ref` = `<cupId>:<attempt>`, built by
   * `cup/cupLedger.ts`). Taken only if the balance covers it; asking again for the
   * same attempt takes nothing more.
   */
  async debitCupEntry(
    userId: string,
    ref: string,
    fee: number
  ): Promise<DebitResult> {
    return this.debitOnce(userId, "cup_entry", ref, fee);
  }

  /**
   * Returns the Weekly Cup entry fee of one attempt (same `ref` as its debit).
   * Asking again returns nothing more. Returns the balance afterwards.
   */
  async refundCupEntry(userId: string, ref: string, amount: number): Promise<number> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: amount,
      reason: "cup_refund",
      ref,
      now: this.clock()
    });
    return result.ok ? result.balance : this.coins.getBalance(userId);
  }

  /**
   * Pays a Weekly Cup prize (`ref` = the cup's id, built by `cup/cupLedger.ts`):
   * one prize per account per cup. Asking again pays nothing more, whatever the
   * amount. Returns the balance afterwards.
   */
  async creditCupPrize(userId: string, ref: string, amount: number): Promise<number> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: amount,
      reason: "cup_prize",
      ref,
      now: this.clock()
    });
    return result.ok ? result.balance : this.coins.getBalance(userId);
  }

  /**
   * Weekly Cup donation (`ref` = `<cupId>:<donationId>`, built by `cup/cupLedger.ts`),
   * all of it. Taken only if the balance covers it; asking again for the same
   * donation takes nothing more.
   */
  async debitCupDonation(userId: string, ref: string, amount: number): Promise<DebitResult> {
    return this.debitOnce(userId, "cup_donation", ref, amount);
  }

  /** Returns a Weekly Cup donation (same `ref` as its debit), once. Returns the balance afterwards. */
  async refundCupDonation(userId: string, ref: string, amount: number): Promise<number> {
    return this.creditOnce(userId, "cup_donation_refund", ref, amount);
  }

  /**
   * Classic Domino: the fee of one seat taking (`ref` = its `entryId`, built by
   * `classic/classicLedger.ts`). Taken only if the balance covers it; asking
   * again for the same taking takes nothing more.
   */
  async debitClassicEntry(
    userId: string,
    entryId: string,
    fee: number
  ): Promise<DebitResult> {
    return this.debitOnce(userId, "classic_entry", entryId, fee);
  }

  /** Returns a Classic seat taking's fee (same `ref` as its debit), once. Returns the balance afterwards. */
  async refundClassicEntry(userId: string, entryId: string, fee: number): Promise<number> {
    return this.creditOnce(userId, "classic_refund", entryId, fee);
  }

  /** Pays a Classic prize (`ref` = `<matchId>:<seat>`), once. Returns the balance afterwards; `undefined`: the account has been deleted, and nobody is paid. */
  async payClassicPrize(userId: string, ref: string, amount: number): Promise<number | undefined> {
    return this.coins.runScript(payIfThere({ id: this.createId(), userId, delta: amount, reason: "classic_payout", ref, now: this.clock() }), () => true);
  }

  /** Those of `people` who still have an account. All of them have paid a fee. A deletion under way is waited for. */
  async stillThere(people: readonly string[]): Promise<ReadonlySet<string>> {
    return this.coins.runScript(holdPursesThere(people), () => true);
  }

  /** Takes the price of a step (1-5) of the account's Domino Tree, once, and only if the balance covers it. */
  async buyTreeStep(userId: string, step: number, price: number): Promise<DebitResult> {
    return this.debitOnce(userId, "tree_step", `${TREE_STEP_REF}${step}`, price);
  }

  /** Pays the fruit of a played day (`yyyymmdd`), once. `applied`: it was paid this time. */
  async creditTreeFruit(userId: string, day: string, amount: number): Promise<{ applied: boolean; balance: number }> {
    return this.credit(userId, "tree_fruit", `${TREE_FRUIT_REF}${day}`, amount);
  }

  /** What the ledger knows of the account's tree. */
  async treeLedger(userId: string): Promise<Pick<TreeRecord, "steps" | "collected">> {
    const [steps, fruits] = await Promise.all([
      this.coins.listLedgerRows(userId, "tree_step"),
      this.coins.listLedgerRows(userId, "tree_fruit")
    ]);
    return { steps: steps.map((row) => row.createdAt), collected: fruits.map((row) => row.ref.slice(TREE_FRUIT_REF.length)) };
  }

  /** Takes `fee` once per `(userId, reason, ref)`, and only if the balance covers it. `write`: with what belongs to it. */
  private async debitOnce(
    userId: string,
    reason: "mp_entry" | "cup_entry" | "cup_donation" | "classic_entry" | "tree_step",
    ref: string,
    fee: number,
    write: (debit: LedgerEntryInput) => Promise<ApplyLedgerResult> = (debit) => this.coins.applyLedger(debit)
  ): Promise<DebitResult> {
    const result = await write({ id: this.createId(), userId, delta: -fee, reason, ref, minBalance: 0, now: this.clock() });
    return result.ok ? { ok: true, balance: result.balance } : result;
  }

  private async creditOnce(userId: string, reason: CreditReason, ref: string, amount: number): Promise<number> {
    return (await this.credit(userId, reason, ref, amount)).balance;
  }

  private async credit(userId: string, reason: CreditReason, ref: string, amount: number): Promise<{ applied: boolean; balance: number }> {
    const result = await this.coins.applyLedger({ id: this.createId(), userId, delta: amount, reason, ref, now: this.clock() });
    return result.ok ? { applied: result.applied, balance: result.balance } : { applied: false, balance: await this.coins.getBalance(userId) };
  }

  /**
   * Mačs noslēgts: istabas turējumi pazūd un banka tiek izmaksāta VIENĀ transakcijā, tāpēc
   * process, kas nomirst jebkurā brīdī, atstāj vai nu turējumus (iemaksas atmaksās
   * saskaņošana), vai izmaksātu banku, nekad abus un nekad neko. Idempotents pēc
   * `matchId`, kā `payoutCoins`. `sharesOf` divides the pot among those of `people` whose
   * account is still there as it is paid. Atgriež daļas tajā pašā secībā.
   */
  async settlePot(
    matchId: string,
    people: readonly string[],
    sharesOf: (there: readonly string[]) => readonly PotShare[]
  ): Promise<readonly PaidShare[]> {
    if (this.entryHolds === undefined) {
      return Promise.all(sharesOf(people).map(async (share) => ({ ...share, balance: await this.payoutCoins(share.userId, matchId, share.amount) })));
    }
    return this.entryHolds.settleRoomHolds(matchId, people, (there) =>
      sharesOf(there).map((share) => this.payoutEntry(share.userId, matchId, share.amount))
    );
  }

  /** Banka apzināti zaudēta (pamests mačs): istabas iemaksas vairs nav atmaksājamas. */
  async releaseRoomHolds(roomId: string): Promise<void> {
    await this.entryHolds?.releaseRoomEntryHolds(roomId);
  }

  /**
   * Atmaksā katru turēto iemaksu, kuras istaba vairs nav dzīva (`isRoomLive` → false):
   * restarts, krahs vai atmaksa, kas iepriekš neizdevās. Idempotents — atmaksa ir
   * ledger-idempotenta pēc `entryId`, tāpēc atkārtota vai vienlaicīga palaišana nevar
   * samaksāt divreiz; un atmaksā tikai turējumu, kas vēl IR, tāpēc mačs, kas noslēdzas,
   * kamēr saraksts tiek pārbaudīts, netiek gan izmaksāts, gan atmaksāts. Vienas iemaksas kļūda neaptur pārējās (tā paliek nākamajai reizei).
   * Atgriež atmaksātos lietotājus un jauno bilanci.
   */
  async refundOrphanedEntries(
    isRoomLive: (roomId: string) => Promise<boolean>
  ): Promise<readonly { userId: string; entryId: string; balance: number }[]> {
    if (!this.entryHolds) return [];
    const refunded: { userId: string; entryId: string; balance: number }[] = [];
    for (const hold of await this.entryHolds.listEntryHolds()) {
      try {
        if (await isRoomLive(hold.roomId)) continue;
        const balance = await this.entryHolds.refundEntryHold(this.entryRefund(hold.userId, hold.entryId, hold.fee));
        if (balance === undefined) continue;
        refunded.push({ userId: hold.userId, entryId: hold.entryId, balance });
      } catch (error) {
        console.error(`[wallet] orphaned entry refund failed ${hold.userId}/${hold.entryId}:`, error);
      }
    }
    return refunded;
  }

  /**
   * MP poda izmaksa vienam uzvarētājam (Fāze 3). Idempotents pēc `matchId` — viena
   * izmaksa uz lietotāju uz spēli (atkārtots GAME_OVER neizmaksā divreiz). Atgriež
   * bilanci pēc kreditēšanas. (Poda dalījumu (70/30, A1/A2) aprēķina `splitPot`
   * augstāk, pirms šī izsaukuma.)
   */
  async payoutCoins(userId: string, matchId: string, amount: number): Promise<number> {
    const result = await this.coins.applyLedger(this.payoutEntry(userId, matchId, amount));
    return result.ok ? result.balance : this.coins.getBalance(userId);
  }

  private payoutEntry(userId: string, matchId: string, amount: number): LedgerEntryInput {
    return { id: this.createId(), userId, delta: amount, reason: "mp_payout", ref: matchId, now: this.clock() };
  }

  /**
   * Admin manuāla bilances korekcija (Fāze 2.3, sadaļa 11). Atomiski piemēro `delta`
   * (+ piešķiršana / − samazināšana) ar `minBalance: 0` (bilance NEDRĪKST kļūt negatīva →
   * `{ ok:false, reason:"insufficient" }`). Idempotents pēc `adjustmentId` (vienreizēja
   * korekcijas atslēga = ledger `ref`): atkārtots SŪTĪJUMS ar to PAŠU id (tīkla retry /
   * dubultklikšķis) ir drošs no-op (`applied:false`), bet JAUNS nodoms prasa JAUNU id.
   * `applied` ļauj izsaucējam auditēt TIKAI reālu izmaiņu (NE idempotentu atkārtojumu — Codex).
   * Iemeslu (`admin_adjust`) enforcē TS tips; cilvēklasāmo pamatojumu glabā audit slānis.
   */
  async adminAdjust(
    userId: string,
    adjustmentId: string,
    delta: number
  ): Promise<{ ok: true; applied: boolean; balance: number } | { ok: false; reason: "insufficient" }> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta,
      reason: "admin_adjust",
      ref: adjustmentId,
      minBalance: 0,
      now: this.clock()
    });
    return result.ok ? { ok: true, applied: result.applied, balance: result.balance } : result;
  }

  /**
   * Pērk kataloga preci (kosmētika/palīgs) par `price` monētām (Fāze 4). `reason` nāk no
   * preces veida (sk. `PURCHASE_REASON`). Atomiski atskaita, ja pietiek (`minBalance: 0`).
   * Idempotents pēc `(userId, reason, itemId)` — atkārtots/vienlaicīgs pirkums NEdebetē divreiz un paliek īpašumā.
   * Ledger rinda VIENLAIKUS ir debets UN īpašumtiesību ieraksts (exactly-once, bez atsevišķas
   * inventāra tabulas; `UNIQUE(user_id,reason,ref)`). `applied=false` = jau piederēja.
   * `{ ok:false }` ja bilance nepietiek.
   */
  async purchaseItem(
    userId: string,
    itemId: string,
    price: number,
    reason: PurchaseReason
  ): Promise<{ ok: true; applied: boolean; balance: number } | { ok: false; reason: "insufficient" }> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: -price,
      reason,
      ref: itemId,
      minBalance: 0,
      now: this.clock()
    });
    return result.ok ? { ok: true, applied: result.applied, balance: result.balance } : result;
  }

  /**
   * Buys several goods at once, each written down with its own price: all of them, or none and no
   * coins are taken. `changed`: one of them is owned already, so the prices may be old.
   */
  async purchaseItems(userId: string, goods: readonly PricedGood[]): Promise<ApplyLedgersResult> {
    const now = this.clock();
    return this.coins.applyLedgers(
      userId,
      goods.map(({ item, price }) => ({ id: this.createId(), delta: -price, reason: PURCHASE_REASON[item.kind], ref: item.id, now }))
    );
  }

  /**
   * Spends coins on something that can be bought again and again and is never owned: a gift.
   * The coins are gone: nobody is paid them. The same uuid is one spend however often it is asked
   * for: only the one that is `paid` took coins, and `already` says when that was.
   */
  async spend(userId: string, spend: Spend): Promise<SpendResult> {
    return this.coins.spend({ ...spend, userId, ledgerId: this.createId(), now: this.clock() });
  }

  /** Buys a boss ticket, whose id is the uuid from then on. The coins are gone, and the ticket never gives any back. */
  async buyBossTicket(userId: string, { uuid, tier }: { readonly uuid: string; readonly tier: BossTicketTier }): Promise<BuyBossTicketResult> {
    const { price } = BOSS_TICKETS[tier];
    return this.coins.buyBossTicket({ uuid, kind: "boss_ticket", item: tier, price, target: "arena", userId, ledgerId: this.createId(), now: this.clock() });
  }

  /** The player's boss points: those of the tickets won, whatever was spent. */
  async bossPoints(userId: string): Promise<number> {
    return bossPoints(await this.coins.wonBossTickets(userId));
  }

  /**
   * Lietotāja piederošās preces (itemId), atvasinātas no VISIEM īpašumtiesību ledger
   * iemesliem (sk. `PURCHASE_REASON`). Klients filtrē pēc veida (tēmu UI pēc theme itemId), tāpēc
   * apvienotais saraksts nesajauc — bota ref vienkārši neatbilst nevienai tēmai.
   */
  /**
   * Norēķina vienu Domino Slots griezienu: likme + izmaksa + audita rinda VIENĀ
   * transakcijā (`SlotStore.settleSlotSpin`). Apzināti NELIETO `applyLedger` divreiz —
   * tas ir atomisks tikai vienai kustībai, tāpēc avārija starp diviem izsaukumiem
   * paņemtu likmi bez izmaksas.
   *
   * Idempotents pēc `(userId, spinId)`: atkārtots izsaukums atgriež IERAKSTĪTO griezienu
   * ar `applied: false` un nemaina bilanci. Izsaucējam JĀLIETO atgrieztais `spin`, nevis
   * paša ģenerētais režģis — citādi atkārtojums parādītu klientam citu iznākumu, nekā
   * tika samaksāts.
   *
   * `summas` (`totalBet`, `payout`) aprēķina izsaucējs no servera puses RNG un
   * `@domino-poker/core/slots` evaluatora; klients tās NEKAD nesūta.
   *
   * NB: `withUserLock` šeit NAV vajadzīgs — atšķirībā no `creditSpRewardCapped`, kas
   * lasa griestus pirms rakstīšanas, visa check-then-act loģika notiek DB transakcijā.
   */
  async settleSlotSpin(input: {
    readonly userId: string;
    readonly spinId: string;
    readonly lineBet: number;
    readonly totalBet: number;
    readonly payout: number;
    readonly gridJson: string;
    readonly winsJson: string;
    readonly mathVersion: string;
  }): Promise<
    | { ok: true; applied: boolean; balance: number; spin: SlotSpinRecord }
    | { ok: false; reason: "insufficient"; balance: number }
    | { ok: false; reason: "unsupported" }
  > {
    if (!this.slots) return { ok: false, reason: "unsupported" };
    // SQLite nav STRICT režīmā, tāpēc INTEGER kolonna klusi pieņemtu daļskaitli vai
    // Infinity kā REAL (PG to noraidītu). Naudas ceļā tas ir par klusu, tāpēc summas
    // tiek pārbaudītas šeit, pirms tās sasniedz jebkuru backendu.
    for (const [name, value] of [
      ["lineBet", input.lineBet],
      ["totalBet", input.totalBet],
      ["payout", input.payout]
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error(`Slot spin ${name} must be a non-negative safe integer, received ${value}`);
      }
    }
    return this.slots.settleSlotSpin({
      ...input,
      betLedgerId: this.createId(),
      payoutLedgerId: this.createId(),
      now: this.clock()
    });
  }

  /** Ierakstītais grieziens atkārtošanai/auditam, vai `undefined`. */
  async getSlotSpin(userId: string, spinId: string): Promise<SlotSpinRecord | undefined> {
    return this.slots ? this.slots.getSlotSpin(userId, spinId) : undefined;
  }

  async listOwnedItems(userId: string): Promise<readonly string[]> {
    const refsByReason = await Promise.all(
      OWNERSHIP_REASONS.map((reason) => this.coins.listLedgerRefs(userId, reason))
    );
    return refsByReason.flat();
  }

  /**
   * Lietotāja jau savāktās dienas uzdevumu balvas — ledger `ref` (`daily:{yyyymmdd}:{taskId}`),
   * atvasinātas no `daily_task_reward` ierakstiem (nav atsevišķas tabulas; `UNIQUE(user_id,
   * reason, ref)` garantē vienu ref reizi). `DailyTaskService` no tā atvasina claimed/secību.
   */
  async listDailyTaskClaims(userId: string): Promise<readonly string[]> {
    return this.coins.listLedgerRefs(userId, "daily_task_reward");
  }

  /**
   * Ieskaita dienas uzdevuma balvu. Idempotents pēc `ref` (`daily:{yyyymmdd}:{taskId}`) —
   * atkārtots/vienlaicīgs savākums NEieskaita divreiz (`applied=false` = jau savākts).
   * Summa nāk no `DAILY_TASKS` kataloga (serveris piespiež; klients to nesūta).
   */
  async creditDailyTaskReward(
    userId: string,
    ref: string,
    amount: number
  ): Promise<{ applied: boolean; balance: number }> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: amount,
      reason: "daily_task_reward",
      ref,
      now: this.clock()
    });
    return result.ok
      ? { applied: result.applied, balance: result.balance }
      : { applied: false, balance: await this.coins.getBalance(userId) };
  }

  /**
   * Lietotāja jau savāktās nedēļas uzdevumu balvas — ledger `ref` (`weekly:{yyyymmdd}:{taskId}`,
   * kur `yyyymmdd` = pirmdienas datums), atvasinātas no `weekly_task_reward` ierakstiem.
   * `WeeklyTaskService` no tā atvasina claimed (filtrē pēc nedēļas atslēgas).
   */
  async listWeeklyTaskClaims(userId: string): Promise<readonly string[]> {
    return this.coins.listLedgerRefs(userId, "weekly_task_reward");
  }

  /**
   * Ieskaita nedēļas uzdevuma balvu. Idempotents pēc `ref` (`weekly:{yyyymmdd}:{taskId}`) —
   * atkārtots/vienlaicīgs savākums NEieskaita divreiz (`applied=false` = jau savākts).
   * Summa nāk no `WEEKLY_TASKS` kataloga (serveris piespiež; klients to nesūta).
   */
  async creditWeeklyTaskReward(
    userId: string,
    ref: string,
    amount: number
  ): Promise<{ applied: boolean; balance: number }> {
    const result = await this.coins.applyLedger({
      id: this.createId(),
      userId,
      delta: amount,
      reason: "weekly_task_reward",
      ref,
      now: this.clock()
    });
    return result.ok
      ? { applied: result.applied, balance: result.balance }
      : { applied: false, balance: await this.coins.getBalance(userId) };
  }

  /** Kopā SP balvās nopelnītās monētas pēdējās 24h (dienas griestu pārbaudei). */
  async spRewardLast24h(userId: string, now: number): Promise<number> {
    return this.coins.sumLedgerSince(userId, "sp_reward", now - 24 * 60 * 60 * 1000);
  }

  /**
   * Ieskaita SP balvu ar dienas griestu HARD ierobežojumu, atomiski uz lietotāju
   * (per-user lock). Apgriež (`clamp`) balvu līdz atlikušajam griestu apjomam, lai
   * 24h kopsumma NEKAD nepārsniedz `dailyCap` (arī pie vienlaicīgām spēlēm). Atgriež
   * faktiski piešķirto (var būt daļējs vai 0) + bilanci.
   */
  async creditSpRewardCapped(
    userId: string,
    gameToken: string,
    amount: number,
    dailyCap: number,
    now: number
  ): Promise<{ awarded: number; balance: number }> {
    return this.withUserLock(userId, async () => {
      const earned = await this.spRewardLast24h(userId, now);
      const grantable = Math.max(0, Math.min(amount, dailyCap - earned));
      if (grantable <= 0) {
        return { awarded: 0, balance: await this.getBalance(userId) };
      }
      // Kreditē; `applied=false` nozīmē, ka šim tokenam jau bija ieraksts (idempotents
      // no-op) → ziņojam awarded:0, nevis nepatiesi apgalvojam jaunas monētas.
      const { applied, balance } = await this.creditSpReward(userId, gameToken, grantable);
      return { awarded: applied ? grantable : 0, balance };
    });
  }
}

/** One credit of an account that has paid before, if the account is still there; the balance after it. */
function* payIfThere(credit: LedgerEntryInput): Script<number | undefined> {
  if (!(yield* holdPursesThere([credit.userId])).has(credit.userId)) return undefined;
  const paid = (yield { ledger: credit }) as ApplyLedgerResult;
  return paid.ok ? paid.balance : undefined;
}
