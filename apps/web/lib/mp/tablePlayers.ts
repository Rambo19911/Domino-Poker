import { DEFAULT_AVATAR_ID } from "@domino-poker/shared";

import { avatarUrl } from "../auth/avatarUrl";
import type { AppStrings } from "../i18n";
import { seatedPerson, type Player } from "../profile/player";
import type { TablePlay, TurnClock } from "../profile/tablePlay";
import type { ReactionSeat } from "../reactions/seat";
import type { MpGameTableView, MpTableSeat } from "./gameTableView";
import { seatLabel } from "./seatLabel";

/** Who sits in a seat; null: an account whose key this server does not tell. */
export function playerAt(seat: MpTableSeat, labels: AppStrings): Player | null {
  const name = seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, labels);
  if (seat.isAI) return { kind: "bot", name, avatarSrc: null, loadout: seat.loadout };
  // A guest has no picture of their own.
  return seatedPerson(seat.publicKey, seat.avatar === undefined, { name, avatarSrc: avatarUrl(seat.avatar ?? DEFAULT_AVATAR_ID), loadout: seat.loadout });
}

function marksOf({ status, rankBadge }: MpTableSeat): ReactionSeat["marks"] {
  if (status !== "auto_play") return rankBadge === undefined ? undefined : "right";
  return rankBadge === undefined ? "left" : "both";
}

/** Who sits where, for the reactions at the table. */
export function reactionSeats({ seats }: MpGameTableView, labels: AppStrings): readonly ReactionSeat[] {
  return seats.map((seat) => ({ seat: seat.gameSeatIndex, at: seat.visualSeat, name: seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, labels), player: playerAt(seat, labels), self: seat.isViewer, gift: seat.gift, marks: marksOf(seat) }));
}

export function playOf({ phase, currentRound, isViewerTurn, turnId }: MpGameTableView): TablePlay {
  return {
    ownTurn: isViewerTurn ? (turnId ?? "") : null,
    round: phase === "bidding" || phase === "playing" ? currentRound : null,
    over: phase === "gameEnd"
  };
}

export function clockOf({ seats, deadlineAt }: MpGameTableView, labels: AppStrings): TurnClock | null {
  const seat = seats.find((each) => each.isActive);
  if (seat === undefined || deadlineAt === undefined) return null;
  return { name: seat.isViewer ? null : seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, labels), until: deadlineAt };
}
