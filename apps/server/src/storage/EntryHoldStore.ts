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
 *   - `holdEntry`             — sēdvieta ieņemta (pēc veiksmīga `mp_entry` debeta);
 *   - `releaseEntryHold`      — šī iemaksa atmaksāta (`mp_refund`);
 *   - `releaseRoomEntryHolds` — mačs noslēgts (banka izmaksāta vai apzināti zaudēta);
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

export interface EntryHoldInput {
  readonly entryId: string;
  readonly userId: string;
  readonly roomId: string;
  readonly fee: number;
  /** Servera laiks (ms). */
  readonly now: number;
}

export interface EntryHoldStore {
  /** Reģistrē turējumu. Idempotents pēc `entryId` (atkārtots izsaukums neko nemaina). */
  holdEntry(hold: EntryHoldInput): Promise<void>;
  /** Noņem vienu turējumu; nezināms `entryId` → no-op. */
  releaseEntryHold(entryId: string): Promise<void>;
  /** Noņem visus istabas turējumus; nezināms `roomId` → no-op. */
  releaseRoomEntryHolds(roomId: string): Promise<void>;
  /** Visi pašlaik turētie ieraksti (vecākie vispirms). */
  listEntryHolds(): Promise<readonly EntryHold[]>;
}

/** Runtime pārbaude, vai glabātuve atbalsta turējumus (abas to dara; sargs `index.ts`). */
export function isEntryHoldStore(value: unknown): value is EntryHoldStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as EntryHoldStore).holdEntry === "function" &&
    typeof (value as EntryHoldStore).releaseEntryHold === "function" &&
    typeof (value as EntryHoldStore).releaseRoomEntryHolds === "function" &&
    typeof (value as EntryHoldStore).listEntryHolds === "function"
  );
}
