import { playerSnapshot, type ClassicPlayingView, type MatchEvent, type Rules, type Seat } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import { onAutopilot, type Table, type TablePace } from "./classicTable.js";
import { mapSeats } from "./roomParts.js";

/**
 * What a table shows (design 02, "Protokols"; 05 J23): the body of
 * `CLASSIC_STATE` and `CLASSIC_EVENT`. Pure: a table and who looks at it in,
 * the view out. A seat sees its own hand and charged tile and the others' counts
 * (the core's own snapshot); a spectator sees the same table with neither. The
 * hands of a round that is over are open to everyone (01, "Ko spēlētājs redz").
 * A Classic table does not say its game: it is as it was before there were two.
 */

export type TableView = classic.ClassicTableView | classic.FivesTableView;

function clockOf(pace: TablePace): Pick<classic.ClassicTableView, "turnClock" | "nextRoundAt"> {
  switch (pace.kind) {
    case "turn":
      return { turnClock: { opensAt: pace.opensAt, endsAt: pace.endsAt } };
    case "break":
      return { nextRoundAt: pace.nextRoundAt };
    case "over":
      return {};
  }
}

/** `seat`: whose hand is shown; `null` for a spectator. */
export function tableView(table: Table<Rules>, seat: Seat | null): TableView {
  const seen = playerSnapshot(table.game, seat ?? 0);
  const { target, round, turnId, totals } = seen;
  const match = { matchId: table.matchId, target, round, turnId, totals };
  const now = { autopilot: mapSeats(table.seats, onAutopilot), ...clockOf(table.pace) };
  if (seen.rules === "fives") {
    const { rules, scoredAt, gains, phase } = seen;
    return { rules, ...match, scoredAt, gains, phase: seat === null && phase.kind === "playing" ? withoutHand(phase, { laid: phase.laid }) : phase, ...now };
  }
  const { gains, phase } = seen;
  return { ...match, gains, phase: seat === null && phase.kind === "playing" ? withoutHand(phase, { line: phase.line }) : phase, ...now };
}

/** Only what everyone may see, named field by field: what is added to a seat's own view is not in it. `tiles`: those on the table, as the game keeps them. */
function withoutHand<Tiles extends object>(phase: Omit<ClassicPlayingView, "line">, tiles: Tiles) {
  const { kind, handCounts, turn, passesInRow, lead, passedOn, revealed } = phase;
  return { kind, handCounts, ...tiles, turn, passesInRow, lead, passedOn, ...(revealed !== undefined ? { revealed } : {}) };
}

/** The table's frame for one seat: `CLASSIC_EVENT` with what happened, or `CLASSIC_STATE` when nothing did. */
export function tableFrame(roomId: string, serverNow: number, you: Seat | null, table: TableView, events: readonly MatchEvent[] = []): string {
  const body = { roomId, serverNow, you, table };
  // A table's events are its own game's, which two unions side by side can not say.
  const message = (events.length > 0 ? { type: "CLASSIC_EVENT", ...body, events } : { type: "CLASSIC_STATE", ...body }) as classic.ClassicServerMessage;
  return JSON.stringify(message);
}

