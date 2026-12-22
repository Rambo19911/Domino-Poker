import { classicPlayerSnapshot, type Seat } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import { onAutopilot, type Table, type TablePace } from "./classicTable.js";
import { mapSeats } from "./roomParts.js";

/**
 * What a table shows (design 02, "Protokols"; 05 J23): the body of
 * `CLASSIC_STATE` and `CLASSIC_EVENT`. Pure: a table and who looks at it in,
 * the view out. A seat sees its own hand and charged tile and the others' counts
 * (the core's own snapshot); a spectator sees the same table with neither. The
 * hands of a round that is over are open to everyone (01, "Ko spēlētājs redz").
 */

type Phase = classic.ClassicTableView["phase"];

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
export function tableView(table: Table, seat: Seat | null): classic.ClassicTableView {
  const { target, round, turnId, totals, gains, phase } = classicPlayerSnapshot(table.game, seat ?? 0);
  return {
    matchId: table.matchId,
    target,
    round,
    turnId,
    totals,
    gains,
    phase: seat === null ? withoutHand(phase) : phase,
    autopilot: mapSeats(table.seats, onAutopilot),
    ...clockOf(table.pace)
  };
}

/** Only what everyone may see, named field by field: what is added to a seat's own view is not in it. */
function withoutHand(phase: Phase): Phase {
  if (phase.kind !== "playing") {
    return phase;
  }
  const { kind, handCounts, line, turn, passesInRow, lead, passedOn, revealed } = phase;
  return { kind, handCounts, line, turn, passesInRow, lead, passedOn, ...(revealed !== undefined ? { revealed } : {}) };
}
