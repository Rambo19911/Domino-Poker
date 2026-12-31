/**
 * Zelta monētu maku glabātuves saskarne — atsevišķa "spēja" (kā `AuthStore`), ko
 * implementē GAN `SqliteStorage` (lokāli/dev), GAN `PostgresStorage` (prod). Nauda
 * ir VESELI skaitļi; serveris ir autoritatīvs. Visas izmaiņas iet caur `applyLedger`
 * (atomiski + idempotenti), nekad tieši `UPDATE coin_balances`.
 *
 * Modelis: `coin_balances` = autoritatīvā bilance; `coin_ledger` = append-only audita
 * žurnāls ar `UNIQUE (user_id, reason, ref)` idempotences sargu. Vienreizēja darbība
 * (tas pats `(userId, reason, ref)`) tiek piemērota TIEŠI VIENU reizi — atkārtots
 * izsaukums (reconnect / race / atkārtots event) ir drošs no-op.
 */

/**
 * Coins that wait as a parcel, and are paid by its opening and by nothing else (`ParcelStore.open`). A new one is
 * named here. The `ref` of its row is that of the parcel.
 */
export const PARCEL_REASONS = [
  // For who came by another player's link, and for that player. `ref` = `<invited>:joined` or
  // `<invited>:played`, the invited account's id: the friend and the inviter each have their own row of the second.
  "invite_bonus",
  // A tenth of what a member has put into the crystal of their team, back at some of its levels: `ref` = `<teamId>:<level>`.
  "crystal_back",
  // The prize of a week in the weekly league: `ref` = `league:<week>`, one for each account and week.
  "league_reward"
] as const;
export type ParcelReason = (typeof PARCEL_REASONS)[number];

/**
 * Naudas kustības iemesls. Pēc migrācijas `0010_coin_ledger_open_reason` (D6) DB vairs
 * NEpiespiež `reason` ar CHECK enum — ŠIS TS union ir VIENĪGAIS autoritatīvais iemeslu
 * avots, ko `WalletService` enforcē (domēna validācija). Jaunu iemeslu pievieno ŠEIT.
 * `admin_adjust` = admin manuāla bilances korekcija (Fāze 2.3, idempotenta pēc `adjustmentId`).
 */
export type LedgerReason =
  | "signup"
  | "sp_reward"
  | "mp_entry"
  | "mp_refund"
  | "mp_payout"
  | "admin_adjust"
  | "theme_purchase"
  | "bot_purchase"
  | "store_purchase"
  | "daily_task_reward"
  | "weekly_task_reward"
  // Domino Slots: likme un izmaksa. ABI `ref` = `spinId`, un abus raksta VIENA
  // `SlotStore.settleSlotSpin` transakcija kopā ar `slot_spins` audita rindu —
  // NEKAD divi atsevišķi `applyLedger` izsaukumi (avārija starp tiem paņemtu
  // likmi bez izmaksas). Izmaksas rinda tiek izlaista, ja payout = 0
  // (`CHECK (delta <> 0)`); `slot_spins` rinda ir grieziena ieraksts abos gadījumos.
  | "slot_bet"
  | "slot_payout"
  // Weekly Cup (docs/backend/weekly-cup/02-architecture.md, "Nauda"). The fee and its
  // refund share one `ref`, `<cupId>:<attempt>`, so a registration after a withdrawal
  // is its own fee; a prize has `ref` = `<cupId>`, one per account per cup. A donation
  // and its refund share `<cupId>:<donationId>`. The refs are built in
  // `cup/cupLedger.ts`, nowhere else.
  | "cup_entry"
  | "cup_refund"
  | "cup_prize"
  | "cup_donation"
  | "cup_donation_refund"
  // Classic Domino (docs/backend/classic-domino/07-money-failures-security.md, "Atslēgas").
  // A seat's fee and its refund share one `ref`, the seat taking's `entryId`, never reused;
  // a prize has `ref` = `<matchId>:<seat>`. The refs are built in `classic/classicLedger.ts`.
  | "classic_entry"
  | "classic_refund"
  | "classic_payout"
  // A spend that can be repeated (`CoinStore.spend`). `ref` = `<kind>:<uuid>`, one per row of
  // `store_spends`. It gives nothing to own: what one owns is never read from this reason.
  | "store_spend"
  // The Daily Pyramid. `ref` = `pyramid:<yyyymmdd>`, one per account and day.
  | "pyramid_reward"
  // The puzzles of the day, once all three are answered. `ref` = `puzzle:<yyyymmdd>`, one per account and day.
  | "puzzle_reward"
  // The Daily Wheel. `ref` = the spin's own, `wheel:<yyyymmdd>:<1-3>` or `wheel:gold:<n>`.
  | "wheel_prize"
  // The Domino Tree has no table: these rows are all that is kept of it. A step's price has
  // `ref` = `tree:step:<1-5>`; the fruit of a played day `tree:<yyyymmdd>`, the day of the game.
  | "tree_step"
  | "tree_fruit"
  // Teams. The price of founding one, which is gone: `ref` = the team's id.
  | "team_create"
  // From a member's purse into the bank of their team: `ref` = `<teamId>:<uuid of the press>`. And out of it, a member's share:
  // of one who is removed `<teamId>:removed:<uuid>`, and of each when a disbanded team closes `<teamId>`.
  | "team_deposit"
  | "team_share"
  // What a leader gives out of the bank: `<teamId>:<requestId>` for a request, `<teamId>:<uuid of the press>` for a gift to
  // one member, and `<teamId>:<uuid of the press>:<1-10>` for a gift to each.
  | "team_grant"
  // From a member's purse into the crystal of their team, where it stays: `ref` = `<teamId>:<uuid of the press>`.
  | "crystal_invest"
  | ParcelReason;

/**
 * Iemesli, ko drīkst rakstīt caur `applyLedger` (VIENA kustība). Slotu iemesli ir
 * apzināti IZSLĒGTI: grieziens ir divas kustības + audita rinda, un tās drīkst rakstīt
 * TIKAI `SlotStore.settleSlotSpin` vienā transakcijā. Bez šī izslēguma tipu sistēma
 * pieļautu `applyLedger({ reason: "slot_bet" })`, kas apietu tieši to invariantu, kura
 * dēļ `SlotStore` eksistē. Lasīšanas puse (`sumLedgerSince`/`listLedgerRefs`) turpina
 * lietot pilno `LedgerReason`, jo slotu rindas ir jāvar vaicāt.
 *
 * `store_spend` is left out for the same reason: the ledger alone does not know what a uuid was
 * paid for, so only `CoinStore.spend` and `BossTicketStore.buyBossTicket` write it, with its row of `store_spends`.
 * So is `pyramid_reward`: only `PyramidStore.settlePyramidRun` writes it, with the result it is paid for.
 * And `puzzle_reward`: only `PuzzleStore.answer` writes it, with the third answer.
 * And `wheel_prize`: only `WheelStore.settleWheelSpin` writes it, with the spin.
 * And `team_create`, `team_deposit`, `team_share`, `team_grant` and `crystal_invest`: only `TeamStore` writes them, with the
 * team, the books of its bank and its crystal.
 * And every `ParcelReason`: only `ParcelStore.open` writes them, with the opening.
 */
export type LedgerWriteReason = Exclude<LedgerReason, "slot_bet" | "slot_payout" | "store_spend" | "pyramid_reward" | "puzzle_reward" | "wheel_prize" | "team_create" | "team_deposit" | "team_share" | "team_grant" | "crystal_invest" | ParcelReason>;

/** Viena (idempotenta) naudas kustība, ko piemēro `applyLedger`. */
export interface LedgerEntryInput {
  /** Ledger rindas PK (uuid; idempotenci nodrošina nevis šis, bet `(userId, reason, ref)`). */
  readonly id: string;
  readonly userId: string;
  /** + kredīts / − debets; nedrīkst būt 0. */
  readonly delta: number;
  readonly reason: LedgerWriteReason;
  /** Per-darbības konteksts (signup→userId, sp_reward→gameToken, mp_*→entryId/matchId). */
  readonly ref: string;
  /**
   * Minimālā atļautā bilance PĒC kustības (noklusējums 0). Debetam: ja `balance +
   * delta < minBalance`, kustība tiek noraidīta (`{ ok: false, reason: "insufficient" }`).
   */
  readonly minBalance?: number;
  /** Servera laiks (ms). */
  readonly now: number;
}

/** A row of the ledger as the storages write it inside a transaction of their own, whatever its reason. */
export type LedgerRow = Omit<LedgerEntryInput, "reason"> & { readonly reason: LedgerReason };

/**
 * `applyLedger` rezultāts. `applied` = vai TIKKO tika ierakstīta jauna kustība
 * (`true`) vai tas bija idempotents no-op (`false`, atslēga jau eksistēja). `balance`
 * ir pašreizējā bilance abos gadījumos. `insufficient` = debets pārsniegtu `minBalance`.
 */
export type ApplyLedgerResult =
  | { readonly ok: true; readonly applied: boolean; readonly balance: number }
  | { readonly ok: false; readonly reason: "insufficient" };

/** One of several debits of one account that are made together. */
export type LedgerPart = Omit<LedgerEntryInput, "userId" | "minBalance">;

/** What came of them. After a refusal the account has all its coins and none of the rows. */
export type ApplyLedgersResult =
  | { readonly ok: true; readonly balance: number }
  /** `changed`: one of the rows was there already, so what the caller knew of the ledger is old. */
  | { readonly ok: false; readonly reason: "changed" | "insufficient" };

/**
 * The one answer to debits written one after another in a transaction, which is taken back unless it
 * is `ok`. A row that was there counts before missing coins: who asks twice at once with coins for
 * one is told that it is bought, not that it is too dear.
 */
export function allOrNone(results: readonly ApplyLedgerResult[]): ApplyLedgersResult {
  const last = results.at(-1);
  if (last === undefined) {
    throw new Error("No rows to write to the ledger.");
  }
  if (results.some((result) => result.ok && !result.applied)) {
    return { ok: false, reason: "changed" };
  }
  return last.ok && results.every(({ ok }) => ok) ? { ok: true, balance: last.balance } : { ok: false, reason: "insufficient" };
}

/** What coins can be spent on again and again. The one list: the table takes any kind. */
export type SpendKind = "gift" | "boss_ticket";

/** What a spend is for. The same uuid stands for the same four things, or it is a mismatch. */
export interface Spend {
  /** The payer's own id of this spend, made by the client: a request sent again carries the same one. */
  readonly uuid: string;
  /** A boss ticket is left out: only `BossTicketStore.buyBossTicket` takes its price, with the ticket. */
  readonly kind: Exclude<SpendKind, "boss_ticket">;
  readonly item: string;
  /** In coins, above 0; the server's own price, never one a client sent. */
  readonly price: number;
  /** Whom or what it is for, as its kind names it. Never an account's id. */
  readonly target: string;
}

export interface SpendInput extends Spend {
  /** The id of the ledger's row, if one is written. */
  readonly ledgerId: string;
  readonly userId: string;
  readonly now: number;
}

/** A spend as the storages write it inside a transaction of their own, whatever its kind. */
export type SpendRecord = Omit<SpendInput, "kind"> & { readonly kind: SpendKind };

/**
 * What became of a spend. Only `paid` took coins, and only this once: `already` is a repeat of a
 * spend that was paid at `paidAt`. After the other two the account has its coins.
 */
export type SpendResult =
  | { readonly status: "paid" | "already"; readonly balance: number; readonly paidAt: number }
  /** The account used the uuid before, for something else. */
  | { readonly status: "mismatch" }
  | { readonly status: "insufficient_coins" };

/** A row of `store_spends` as either database gives it. */
export interface SpendRow {
  readonly kind: string;
  readonly item: string;
  readonly price: number | bigint;
  readonly target: string;
  readonly created_at: number | string | bigint;
}

/** What a uuid that was paid for before is answered with. */
export function repeatedSpend(row: SpendRow, wanted: SpendRecord, balance: number): SpendResult {
  const same = row.kind === wanted.kind && row.item === wanted.item && Number(row.price) === wanted.price && row.target === wanted.target;
  return same ? { status: "already", balance, paidAt: Number(row.created_at) } : { status: "mismatch" };
}

/** The ledger's row of a spend. */
export function spendEntry({ ledgerId, userId, uuid, kind, price, now }: SpendRecord): LedgerRow {
  return { id: ledgerId, userId, delta: -price, reason: "store_spend", ref: `${kind}:${uuid}`, minBalance: 0, now };
}

/** Nothing may be written down as paid for that took no coins. Throwing takes the transaction back. */
export function assertDebited(applied: boolean, { kind, uuid }: SpendRecord): void {
  if (!applied) {
    throw new Error(`The ledger did not take the debit of spend ${kind}:${uuid}.`);
  }
}

/** A row of the ledger as it is read back. */
export interface LedgerRowView {
  readonly ref: string;
  readonly delta: number;
  readonly createdAt: number;
}

/** The same row as either database gives it. PostgreSQL gives the time as text. */
export interface StoredLedgerRow {
  readonly ref: string;
  readonly delta: number;
  readonly created_at: number | string;
}

/** Parameters: the account, the reason. */
export function listLedgerRowsSql(parameter: "$" | "?"): string {
  return `SELECT ref, delta, created_at FROM coin_ledger WHERE user_id = ${parameter}1 AND reason = ${parameter}2 ORDER BY created_at`;
}

export function toLedgerRowView({ ref, delta, created_at }: StoredLedgerRow): LedgerRowView {
  return { ref, delta, createdAt: Number(created_at) };
}

export interface CoinStore {
  /** Pašreizējā bilance vai 0, ja makam vēl nav rindas. */
  getBalance(userId: string): Promise<number>;

  /**
   * Atomiski (vienā transakcijā) piemēro vienu naudas kustību: ieraksta ledger
   * (idempotenti pēc `(userId, reason, ref)`) UN atjauno `coin_balances`. Debetam
   * piespiež `minBalance` sargu (bilance nedrīkst kļūt zem tā). Idempotents:
   * atkārtots izsaukums ar to pašu atslēgu neatkārto delta.
   */
  applyLedger(entry: LedgerEntryInput): Promise<ApplyLedgerResult>;

  /**
   * Writes several debits of one account in one transaction: all of them, or none. Unlike with
   * `applyLedger`, a row that is there already refuses the whole: the prices were worked out
   * without it.
   */
  applyLedgers(userId: string, entries: readonly LedgerPart[]): Promise<ApplyLedgersResult>;

  /**
   * Takes the price of a spend and writes down what it was for, in one transaction: both or
   * neither. Asked again with the same uuid it takes nothing, also at the same moment.
   */
  spend(input: SpendInput): Promise<SpendResult>;

  /**
   * Summē ledger `delta` dotam `(userId, reason)`, kur `created_at >= sinceMs`.
   * Lieto anti-cheat griestiem (piem. SP balvu dienas limits). 0, ja nav rindu.
   */
  sumLedgerSince(userId: string, reason: LedgerReason, sinceMs: number): Promise<number>;

  /**
   * Visi `ref` dotam `(userId, reason)` — īpašumtiesību atvasināšanai no ledger
   * (piem. nopirktās tēmas: reason `theme_purchase`, ref = itemId). `UNIQUE(user_id,
   * reason, ref)` garantē, ka katrs ref parādās vienreiz. Tukšs masīvs, ja nav.
   */
  listLedgerRefs(userId: string, reason: LedgerReason): Promise<readonly string[]>;

  /** The rows of one reason, the oldest first. */
  listLedgerRows(userId: string, reason: LedgerReason): Promise<readonly LedgerRowView[]>;
}

/** Runtime pārbaude, vai glabātuve atbalsta maku (abas to dara; sargs index.ts). */
export function isCoinStore(value: unknown): value is CoinStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as CoinStore).getBalance === "function" &&
    typeof (value as CoinStore).applyLedger === "function" &&
    typeof (value as CoinStore).applyLedgers === "function" &&
    typeof (value as CoinStore).spend === "function" &&
    typeof (value as CoinStore).sumLedgerSince === "function" &&
    typeof (value as CoinStore).listLedgerRefs === "function" &&
    typeof (value as CoinStore).listLedgerRows === "function"
  );
}
