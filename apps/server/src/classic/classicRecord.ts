import type { Seat } from "@domino-poker/core/classic";

import { payoutRef } from "./classicLedger.js";
import type { Control, Table } from "./classicTable.js";
import type { MatchRecord, PlannedPayout, SeatOutcome, SeatResult, StatsDelta } from "./ClassicStore.js";
import type { Seats } from "./room.js";
import type { MatchPlayer } from "./roomEvents.js";
import { SEATS } from "./roomParts.js";

/**
 * A finished match as its results are kept (design 02, `classic_results`;
 * owner decisions 6 and 7; J21). Pure: the table at its end, who sat down at
 * its start and the prizes decided in, the record out.
 *
 * How a person's seat ended is the table's to say, as the room told it: a seat
 * still moved by its person finished, one a bot took over was left (J9), one
 * on the autopilot at the end was its absent person's (J15).
 */

const OUTCOMES: Readonly<Record<Control, SeatOutcome>> = { player: "finished", bot: "left", away: "absent" };

export function matchRecord(table: Table, players: Seats<MatchPlayer>, payouts: readonly PlannedPayout[]): MatchRecord {
  const phase = table.game.phase;
  if (phase.kind !== "matchOver") {
    throw new Error(`[classic] match ${table.matchId} is not over: it has no record yet`);
  }
  const seats = SEATS.map((at) => {
    const place = { seat: at, place: phase.standings.indexOf(at) + 1, points: table.game.totals[at], roundsWon: roundsWon(table, at) };
    return seatResult(place, players[at], OUTCOMES[table.seats[at].control], prizeOf(table.matchId, at, payouts));
  });
  return { moves: table.moves, seats, rated: players.every((player) => player.kind === "human" && player.registered) };
}

function roundsWon(table: Table, at: Seat): number {
  return table.game.gains.filter((gain) => gain.seat === at).length;
}

function prizeOf(matchId: string, at: Seat, payouts: readonly PlannedPayout[]): number {
  return payouts.find((payout) => payout.ref === payoutRef(matchId, at))?.amount ?? 0;
}

function seatResult(place: Omit<SeatResult, "player">, player: MatchPlayer, outcome: SeatOutcome, payout: number): SeatResult {
  if (player.kind === "bot") {
    return { ...place, player: "bot" };
  }
  return player.registered ? { ...place, player: "human", userId: player.playerId, outcome, payout } : { ...place, player: "guest", outcome };
}

type HumanResult = Extract<SeatResult, { readonly player: "human" }>;

/**
 * What the match adds to each account's statistics: every registered human
 * who sat down, a leaver too. A game counts once in the leaderboard if the
 * match was rated, and is won there by the one in 1st place who did not leave.
 */
export function statsOf(record: MatchRecord, now: number): readonly StatsDelta[] {
  const humans = record.seats.filter((seat): seat is HumanResult => seat.player === "human");
  return humans.map((seat) => {
    const played = seat.outcome !== "left";
    const won = played && seat.place === 1 && record.rated;
    const reached = (place: number): number => Number(played && seat.place === place);
    return {
      userId: seat.userId,
      places: [reached(1), reached(2), reached(3), reached(4)],
      left: Number(!played),
      points: played ? seat.points : 0,
      roundsWon: played ? seat.roundsWon : 0,
      ratedGames: Number(record.rated),
      ratedWins: Number(won),
      ratedWinAt: won ? now : null
    };
  });
}
