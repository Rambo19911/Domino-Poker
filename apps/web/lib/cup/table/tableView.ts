import type { cup } from "@domino-poker/shared";

import { eyeOf } from "../../eye/view";
import { toVisualSeat, viewerValidTileKeys, type MpGameTableView, type MpTableSeat, type MpTrickPlay, type MpTurnAction } from "../../mp/gameTableView";

import type { TableMessage } from "./tableState";

/**
 * A cup table as the multiplayer table draws it: the same board, hand, bid and
 * move pieces and look, fed from the cup's own view. Only shapes change here;
 * the server stays the judge of every move.
 *
 * - The account's seat is at the bottom; a watcher sees seat 1 at the bottom
 *   and no hand.
 * - Names are the ones frozen at the draw; a filler is called by the cup's
 *   word for a bot. A person's picture is the avatar key the server sends with
 *   the seat, drawn exactly as a multiplayer seat draws its own.
 * - The move clock is moved onto this device's clock, and stops once the
 *   table is no longer played here.
 * - A turn is offered only while the table plays, is live here, and no bid
 *   or move has been sent for it.
 */
export interface CupSeatWords {
  readonly bot: string;
  /** Under the name of a seat the autopilot plays. */
  readonly autopilot: string;
}

export interface CupTableViewInput {
  readonly words: CupSeatWords;
  /** The turn a bid or move was sent for. */
  readonly moving: string | null;
  /** The server's clock minus this device's. */
  readonly offset: number;
  /**
   * Whether the table is played here now: "live" with the socket open (only
   * then can a turn be taken), "offline" while the socket is down (the server's
   * clock still runs), "gone" once it is closed, over or being restored.
   */
  readonly here: "live" | "offline" | "gone";
}

type Seat = cup.SeatTableMessage["view"]["seats"][number];
type Played = cup.SeatTableMessage["view"]["game"]["currentTrick"][number];

export function cupTableView(message: TableMessage, input: CupTableViewInput): MpGameTableView {
  const { view } = message;
  const { game } = view;
  const you = "you" in view ? view.you : undefined;
  const bottom = you?.seat ?? 0;
  const hand = you?.hand ?? [];
  const nameOf = (seat: Seat | undefined): string | undefined => (seat === undefined ? undefined : seat.kind === "user" ? seat.displayName : input.words.bot);

  const seats = view.seats
    .map<MpTableSeat>((seat) => ({
      gameSeatIndex: seat.seat,
      visualSeat: toVisualSeat(seat.seat, bottom),
      displayId: nameOf(seat),
      avatar: seat.kind === "user" ? seat.avatar : undefined,
      publicKey: seat.kind === "user" ? seat.publicKey : undefined,
      loadout: seat.kind === "user" ? seat.loadout : undefined,
      gift: seat.gift,
      patron: seat.kind === "user" ? seat.patron : undefined,
      title: undefined,
      rankBadge: undefined,
      isViewer: you !== undefined && seat.seat === you.seat,
      isAI: seat.kind === "filler",
      isHost: false,
      isActive: seat.seat === game.currentPlayerIndex,
      isDealer: seat.seat === game.dealerIndex,
      handCount: seat.handCount,
      bid: seat.bid,
      tricksWon: seat.tricksWon,
      totalScore: seat.points,
      connectionState: seat.kind === "user" && seat.presence === "offline" ? "disconnected" : "connected",
      status: seat.kind === "filler" ? "bot" : seat.control === "autopilot" ? "auto_play" : "active",
      note: seat.kind === "user" && seat.control === "autopilot" ? input.words.autopilot : undefined
    }))
    .sort((a, b) => a.visualSeat - b.visualSeat);

  const played = (plays: readonly Played[]): MpTrickPlay[] =>
    plays.map((play) => {
      const seat = view.seats[play.playerIndex];
      return {
        gameSeatIndex: play.playerIndex,
        visualSeat: toVisualSeat(play.playerIndex, bottom),
        displayId: nameOf(seat),
        isAI: seat?.kind === "filler",
        tile: play.tile,
        declaredNumber: play.declaredNumber
      };
    });

  const open =
    input.here === "live" &&
    you !== undefined &&
    view.moment.kind === "play" &&
    (game.phase === "bidding" || game.phase === "playing") &&
    game.turnId !== undefined &&
    game.turnId !== input.moving &&
    game.currentPlayerIndex === you.seat;
  const turnAction: MpTurnAction = !open ? "none" : game.phase === "bidding" ? "bid" : "move";
  const last = game.completedTricks[game.completedTricks.length - 1];

  return {
    phase: game.phase,
    currentRound: game.currentRound,
    totalRounds: game.totalRounds,
    completedTrickCount: game.completedTricks.length,
    seats,
    viewerSeat: seats.find((seat) => seat.isViewer),
    viewerHand: hand,
    viewerValidTileKeys: turnAction === "move" ? viewerValidTileKeys({ ...game, hand }) : [],
    trick: played(game.currentTrick),
    lastCompletedTrick: last === undefined ? undefined : played(last),
    lastTrickWinnerSeatIndex: game.trickWinners[game.trickWinners.length - 1],
    leadTile: game.leadTile,
    requiredNumber: game.requiredNumber,
    isTrumpLead: game.isTrumpLead,
    isAceLead: game.isAceLead,
    isViewerTurn: open,
    turnAction,
    deadlineAt: game.deadlineAt === undefined || input.here === "gone" ? undefined : game.deadlineAt - input.offset,
    turnId: game.turnId,
    // The cup's own moments say when play starts: the stage draws them.
    preGameStartsAt: undefined,
    // The cup's result is the server's ranking, drawn by the cup's own dialog.
    winnerSeatIndex: undefined,
    standingsSeatOrder: [],
    pot: 0,
    revealed: game.revealed,
    chargedTile: you?.chargedTile,
    eye: eyeOf({ ...you, eyed: game.eyed })
  };
}
