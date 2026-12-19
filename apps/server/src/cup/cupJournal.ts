/**
 * The cup's last log lines, kept in memory, so the owner sees on the admin page
 * that something is wrong on a cup night without reading the server's log.
 * Nothing new is stored: these are the very `[cup]` lines the log gets, which
 * never hold what a row held (no seed, no account's secret, no address), and a
 * restart forgets them, as it forgets the process's other counters.
 */

/** What a line says happened, for the counters and the colour on the page. */
export type CupEventKind = "stop" | "stall" | "failure" | "wait" | "recovery" | "info";

export interface CupEvent {
  readonly at: number;
  readonly kind: CupEventKind;
  readonly line: string;
}

export interface CupJournalView {
  /** When this process began to keep the lines: the counts are from then on. */
  readonly since: number;
  readonly counts: Readonly<Record<Exclude<CupEventKind, "info">, number>>;
  /** The latest first. */
  readonly recent: readonly CupEvent[];
}

/** How many lines are kept. */
export const JOURNAL_SIZE = 50;

/** The kinds, by what the conductor's and the tables' lines say; the first that matches wins. */
const KINDS: readonly (readonly [CupEventKind, RegExp])[] = [
  ["stop", /STOPPED/u],
  ["stall", / stuck \d+ s past /u],
  ["wait", /not paid yet/u],
  ["failure", /\bnot (saved|written|renewed|opened|given up|paid|returned|refreshed|read)\b|cannot be reached|could not be moved on|after its \w+ was saved|failed \(|^\[cup\] wake failed/u],
  ["recovery", /opened again|is reached again|the lease was taken over/u]
];

export function cupEventKind(line: string): CupEventKind {
  return KINDS.find(([, pattern]) => pattern.test(line))?.[0] ?? "info";
}

export class CupJournal {
  private readonly since: number;
  private readonly events: CupEvent[] = [];
  private readonly counts = { stop: 0, stall: 0, failure: 0, wait: 0, recovery: 0 };

  constructor(private readonly clock: () => number) {
    this.since = clock();
  }

  add(line: string): void {
    const kind = cupEventKind(line);
    if (kind !== "info") {
      this.counts[kind] += 1;
    }
    this.events.unshift({ at: this.clock(), kind, line });
    this.events.length = Math.min(this.events.length, JOURNAL_SIZE);
  }

  view(): CupJournalView {
    return { since: this.since, counts: { ...this.counts }, recent: [...this.events] };
  }
}
