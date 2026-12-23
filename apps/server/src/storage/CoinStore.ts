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
  | "classic_payout";

/**
 * Iemesli, ko drīkst rakstīt caur `applyLedger` (VIENA kustība). Slotu iemesli ir
 * apzināti IZSLĒGTI: grieziens ir divas kustības + audita rinda, un tās drīkst rakstīt
 * TIKAI `SlotStore.settleSlotSpin` vienā transakcijā. Bez šī izslēguma tipu sistēma
 * pieļautu `applyLedger({ reason: "slot_bet" })`, kas apietu tieši to invariantu, kura
 * dēļ `SlotStore` eksistē. Lasīšanas puse (`sumLedgerSince`/`listLedgerRefs`) turpina
 * lietot pilno `LedgerReason`, jo slotu rindas ir jāvar vaicāt.
 */
export type LedgerWriteReason = Exclude<LedgerReason, "slot_bet" | "slot_payout">;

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

/**
 * `applyLedger` rezultāts. `applied` = vai TIKKO tika ierakstīta jauna kustība
 * (`true`) vai tas bija idempotents no-op (`false`, atslēga jau eksistēja). `balance`
 * ir pašreizējā bilance abos gadījumos. `insufficient` = debets pārsniegtu `minBalance`.
 */
export type ApplyLedgerResult =
  | { readonly ok: true; readonly applied: boolean; readonly balance: number }
  | { readonly ok: false; readonly reason: "insufficient" };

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
}

/** Runtime pārbaude, vai glabātuve atbalsta maku (abas to dara; sargs index.ts). */
export function isCoinStore(value: unknown): value is CoinStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as CoinStore).getBalance === "function" &&
    typeof (value as CoinStore).applyLedger === "function" &&
    typeof (value as CoinStore).sumLedgerSince === "function" &&
    typeof (value as CoinStore).listLedgerRefs === "function"
  );
}
