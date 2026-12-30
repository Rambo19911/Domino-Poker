import type { ApplyLedgerResult, LedgerEntryInput } from "./CoinStore.js";

/**
 * Turēto MP dalības maksu (escrow) glabātuve — noturīgs ieraksts par KATRU iemaksu,
 * kas ir atskaitīta, bet vēl nav ne atmaksāta, ne pārvērsta izmaksātā bankā.
 *
 * Kāpēc: istabu stāvoklis (sēdvietas, banka, sastāvs) dzīvo tikai procesa atmiņā.
 * Bez šī ieraksta restarts vai krahs maksas istabas/mača laikā neatgriezeniski
 * sadedzināja visu spēlētāju iemaksas, jo pēc restarta neviens vairs nezināja, kam
 * un cik jāatdod. Turējums pārdzīvo procesu, tāpēc nākamais starts to var atmaksāt.
 *
 * Dzīves cikls:
 *   - `takeEntryFee`          — iemaksa atskaitīta (`mp_entry`) tajā pašā transakcijā;
 *   - `releaseEntryHold`      — šī iemaksa atmaksāta (`mp_refund`);
 *   - `refundEntryHold`       — bārenis atmaksāts tajā pašā transakcijā;
 *   - `settleRoomHolds`       — mačs noslēgts: banka izmaksāta tajā pašā transakcijā;
 *   - `releaseRoomEntryHolds` — banka apzināti zaudēta;
 *   - viss, kas paliek un kura istaba vairs nav dzīva = bārenis → atmaksā.
 *
 * `roomId` sakrīt ar `matchId` (partija manto istabas id).
 */
export interface EntryHold {
  /** Vienreizējā sēdvietas ieņemšanas atslēga (tā pati, kas ledger `mp_entry`/`mp_refund` ref). */
  readonly entryId: string;
  /** Lietotājs, kas samaksāja (atmaksas saņēmējs). */
  readonly userId: string;
  readonly roomId: string;
  /** Turētā summa (= istabas dalības maksa). */
  readonly fee: number;
  readonly createdAt: number;
}

export interface EntryHoldStore {
  /**
   * Takes the fee `debit` and writes down that it is held for `roomId`, in ONE transaction: both or neither, so
   * wherever the process dies the next one finds it. Asked again for the same entry it takes and holds nothing more.
   */
  takeEntryFee(debit: LedgerEntryInput, roomId: string): Promise<ApplyLedgerResult>;
  /** Noņem vienu turējumu; nezināms `entryId` → no-op. */
  releaseEntryHold(entryId: string): Promise<void>;
  /** Noņem visus istabas turējumus; nezināms `roomId` → no-op. */
  releaseRoomEntryHolds(roomId: string): Promise<void>;
  /**
   * Noņem istabas turējumus un ieskaita `shares` VIENĀ transakcijā; atgriež bilances
   * `shares` secībā. Vai nu viss, vai nekas: process, kas nomirst pusceļā, atstāj
   * turējumus, un tos atmaksā saskaņošana. Atkārtots izsaukums neieskaita divreiz.
   */
  settleRoomHolds(roomId: string, shares: readonly LedgerEntryInput[]): Promise<readonly number[]>;
  /**
   * Noņem turējumu `refund.ref` un ieskaita `refund` VIENĀ transakcijā; atgriež bilanci.
   * `undefined`, ja turējuma vairs nav: tā nauda pa to laiku ir atmaksāta vai izmaksāta
   * kā banka, un sens saraksts nedrīkst to samaksāt vēlreiz.
   */
  refundEntryHold(refund: LedgerEntryInput): Promise<number | undefined>;
  /** Visi pašlaik turētie ieraksti (vecākie vispirms). */
  listEntryHolds(): Promise<readonly EntryHold[]>;
}

/** Runtime pārbaude, vai glabātuve atbalsta turējumus (abas to dara; sargs `index.ts`). */
export function isEntryHoldStore(value: unknown): value is EntryHoldStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as EntryHoldStore).takeEntryFee === "function" &&
    typeof (value as EntryHoldStore).releaseEntryHold === "function" &&
    typeof (value as EntryHoldStore).releaseRoomEntryHolds === "function" &&
    typeof (value as EntryHoldStore).settleRoomHolds === "function" &&
    typeof (value as EntryHoldStore).refundEntryHold === "function" &&
    typeof (value as EntryHoldStore).listEntryHolds === "function"
  );
}
