import type { cup } from "@domino-poker/shared";

/**
 * What a finished match at a cup table means to the one who looks at it. Where
 * a person goes from the table is the server's to say (`fate` of the live
 * stage topic); this only puts it next to the table's own result.
 */
export interface OutcomeInput {
  readonly result: cup.TableResultView;
  /** The public key of the account that looks; null for a guest. */
  readonly viewerId: string | null;
  /** The table is the final's. */
  readonly final: boolean;
  /** Where the viewer goes from the table, once the server says; null before, and in the final. */
  readonly fate: cup.Fate | null;
  readonly race: { readonly place: number; readonly lucky: number; readonly live: number } | null;
  /** The stage after this one; null after the final. */
  readonly next: cup.Stage | null;
  /** About how many minutes until the next stage's play starts; 0: in a moment. */
  readonly minutes: number;
  /** The four prizes, first place first. */
  readonly prizes: readonly number[];
}

export type MatchOutcome =
  | { readonly kind: "through"; readonly place: number; readonly next: cup.Stage | null; readonly minutes: number }
  | { readonly kind: "race"; readonly place: number; readonly race: OutcomeInput["race"] }
  | { readonly kind: "out"; readonly place: number }
  | { readonly kind: "final"; readonly place: number; readonly prize: number | null }
  /** The viewer's place, while where they go is not known yet. */
  | { readonly kind: "done"; readonly place: number }
  /** For one who watched: the seat that came first. */
  | { readonly kind: "watched"; readonly winnerSeat: number; readonly final: boolean };

export function matchOutcome(input: OutcomeInput): MatchOutcome {
  const mine = input.result.ranking.find((row) => row.kind === "user" && row.publicKey === input.viewerId);
  if (mine === undefined || mine.kind !== "user") {
    const winner = input.result.ranking.find((row) => row.kind === "user") ?? input.result.ranking[0];
    return { kind: "watched", winnerSeat: winner?.seat ?? 0, final: input.final };
  }
  const place = mine.place;
  if (input.final) return { kind: "final", place, prize: input.prizes[place - 1] ?? null };
  switch (input.fate) {
    case "through":
      return { kind: "through", place, next: input.next, minutes: input.minutes };
    case "race":
      return { kind: "race", place, race: input.race };
    case "out":
      return { kind: "out", place };
    case null:
      return { kind: "done", place };
  }
}

/**
 * Where the seat goes from a table, as its stage's live topic says: read for
 * the table on the screen, not the account's current seat, which is already
 * the next stage's when the last table of a stage draws it at once.
 */
export function fateAt(topic: cup.StageTopic | null, cupId: string, tableNo: number, seat: number): cup.Fate | null {
  if (topic === null || topic.cupId !== cupId) return null;
  const row = topic.tables.find((table) => table.no === tableNo)?.s[seat];
  return row === undefined || row.p === null ? null : (row.f ?? null);
}

export interface RankingRow {
  readonly seat: number;
  /** Null for a bot: places count people only. */
  readonly place: number | null;
  readonly name: string;
  readonly points: number;
  readonly mine: boolean;
  /** The place's prize, in the final; null elsewhere and for a bot. */
  readonly prize: number | null;
}

/** The table's result best first, with the names frozen at the draw; `prizes` (first place first) only for the final. */
export function rankingRows(
  result: cup.TableResultView,
  seats: cup.SeatTableMessage["view"]["seats"],
  botLabel: string,
  viewerId: string | null,
  prizes: readonly number[] | null
): readonly RankingRow[] {
  return result.ranking.map((row) => {
    const seat = seats[row.seat];
    const place = row.kind === "user" ? row.place : null;
    return {
      seat: row.seat,
      place,
      name: seat?.kind === "user" ? seat.displayName : botLabel,
      points: row.points,
      mine: row.kind === "user" && row.publicKey === viewerId,
      prize: place === null || prizes === null ? null : (prizes[place - 1] ?? null)
    };
  });
}
