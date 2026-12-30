import type { GameState } from "@domino-poker/core";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { cup, type PublicLoadout } from "@domino-poker/shared";

import type { HeldRoom } from "../classic/rooms/roomsState";
import type { TableScene } from "../classic/scene";
import { tableName, type HeldTable } from "../cup/table/tableState";
import { isFives, type FivesScene } from "../fives/scene";
import { toVisualSeat, type MpGameTableView, type VisualSeat } from "../mp/gameTableView";

/** A table that opens: whoever wears an entrance comes in through a gate. */
export interface Opening {
  /** Nobody comes in twice at the same table. */
  readonly table: string;
  /** Null: a table against bots counts nothing, and opens as it is first seen. */
  readonly countdown: Countdown | null;
  /** Only those who wear an entrance. */
  readonly comers: readonly Comer[];
}

export interface Countdown {
  /** As the server says it: the same number is the same countdown, whenever its message came. */
  readonly startsAt: number;
  /** The clock of `startsAt` minus this device's. */
  readonly offset: number;
  /** The whole countdown, in ms. */
  readonly lasts: number;
  /** Who comes in the middle of the countdown is told of it as well. */
  readonly isToldLate: boolean;
}

export interface Comer {
  /** As the table is drawn: 0 at the bottom, then on round it. */
  readonly seat: VisualSeat;
  /** Their name, which tells them from whoever has the seat after them. */
  readonly who: string;
  /** The viewer. */
  readonly isOwn: boolean;
}

/** How long a room of Domino Poker counts: `PRE_GAME_DELAY_MS` of the server, which does not tell it. */
const ROOM_COUNTDOWN_MS = 10_000;

const hasEntrance = (loadout: PublicLoadout | undefined): boolean => loadout?.entrance !== undefined;

/** People only: a bot that has the seat of one who left does not come in for them. */
const comersOf = ({ seats }: Pick<MpGameTableView, "seats">): readonly Comer[] =>
  seats.flatMap(({ visualSeat, displayId, isViewer, isAI, loadout }) => (!isAI && hasEntrance(loadout) ? [{ seat: visualSeat, who: displayId ?? "", isOwn: isViewer }] : []));

/** A room of Domino Poker. The server tells of the countdown once, as it begins: a page loaded again hears nothing of it. */
export function roomOpening(room: string, table: Pick<MpGameTableView, "seats" | "preGameStartsAt">): Opening | null {
  if (table.preGameStartsAt === undefined) return null;
  return { table: room, countdown: { startsAt: table.preGameStartsAt, offset: 0, lasts: ROOM_COUNTDOWN_MS, isToldLate: false }, comers: comersOf(table) };
}

/** A table of the Weekly Cup, played or watched. */
export function cupOpening({ message: { view }, offset, closedAt }: HeldTable, table: Pick<MpGameTableView, "seats">): Opening | null {
  if (view.moment.kind !== "countdown" || closedAt !== null) return null;
  return { table: tableName(view), countdown: { startsAt: view.moment.startsAt, offset, lasts: cup.CUP_CONFIG.gapMs, isToldLate: true }, comers: comersOf(table) };
}

/** A room of Classic Domino or All Fives, played or watched. Before a rematch nobody sits down: all of them are at the table already. */
export function classicRoomOpening({ view, you, offset }: HeldRoom): Opening | null {
  if (view.state !== "COUNTDOWN" || view.startsAt === undefined) return null;
  const comers = view.seats.flatMap((one, seat) =>
    one.kind === "human" && hasEntrance(one.loadout) ? [{ seat: toVisualSeat(seat, you ?? 0), who: one.name, isOwn: seat === you }] : []
  );
  return { table: view.id, countdown: { startsAt: view.startsAt, offset, lasts: CLASSIC_CONFIG.countdownMs, isToldLate: true }, comers };
}

/** Domino Poker against bots, while the first bids are made. `game`: another one for each game dealt. */
export function botsOpening(game: string, { currentRound, phase }: Pick<GameState, "currentRound" | "phase">, own: PublicLoadout | undefined): Opening | null {
  return currentRound === 1 && phase === "bidding" ? alone(game, own) : null;
}

/** Classic Domino or All Fives against bots, until the player's first tile: the bots do not wait for anybody. `match`: its seed. */
export function classicBotsOpening(match: string, scene: TableScene | FivesScene): Opening | null {
  return scene.round === 1 && !hasPlayed(scene) ? alone(match, scene.seats[0].person.loadout) : null;
}

const alone = (table: string, own: PublicLoadout | undefined): Opening => ({ table, countdown: null, comers: hasEntrance(own) ? [{ seat: 0, who: "you", isOwn: true }] : [] });

/** The tile that opens Classic's round 1 goes down with the deal, by nobody's move. */
const hasPlayed = (scene: TableScene | FivesScene): boolean =>
  isFives(scene) ? scene.view.laid.some(({ seat }) => seat === 0) : scene.view.line.some(({ seat }, nth) => seat === 0 && nth !== scene.view.first);
