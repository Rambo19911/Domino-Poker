import type { classic, cup, PublicLoadout, RoomSeatView, RoomView, ServerEvent } from "@domino-poker/shared";

import { EMPTY_ROOMS, reduceRooms } from "../../lib/classic/rooms/roomsState";
import { EMPTY_TABLES, reduceTables, type TableState } from "../../lib/cup/table/tableState";
import { cupTableView } from "../../lib/cup/table/tableView";
import { classicRoomOpening, cupOpening, roomOpening, type Opening } from "../../lib/entrance/opening";
import { initialClientView, reduceServerEvent, type ClientView, type GameSnapshot } from "../../lib/mp/clientView";
import { toGameTableView, type MpGameTableView } from "../../lib/mp/gameTableView";
import { bot, human, roomFrame } from "../classic/rooms/frames";
import { closedFrame, seatFrame, seatsOf } from "../cup/table/messages";
import { keyOf } from "../publicKey";

/** The tables that count to their start, from what the server sends to what `useEntrances` is given. */

export const GRAND: PublicLoadout = { entrance: "reward.entrance.grand" };
/** No two messages take equally long. */
const ON_ITS_WAY = 37;
/** What the page's clock says as a countdown begins, and how far the server's is before it. */
export const BEGINS = 1_000_000;
export const AHEAD = 40_000;

export type Seat = 0 | 1 | 2 | 3;
/** The seats that wear the entrance; the player sits at seat 0. */
export type Worn = readonly Seat[];
const wears = (worn: Worn, seat: number): PublicLoadout => (worn.includes(seat as Seat) ? GRAND : {});

/** A page of the game, at one table: takes what its server sends, and gives what the table shows of it. */
export interface Page {
  readonly opening: () => Opening | null;
  /** The countdown begins: the message that every page at the table gets, `late` ms after that. `bot`: the seat of a bot, which wears the entrance too. */
  readonly begins: (worn: Worn, late?: number, bot?: Seat) => void;
  /** Something else happens in the same countdown, `after` ms from its beginning: all is sent anew, and the message is a while on its way. */
  readonly again: (worn: Worn, after: number, bot?: Seat) => void;
  /** The game begins, and the first turn with it. */
  readonly starts: (worn: Worn) => void;
}

/** A room of Domino Poker, whose clock is the page's own. */
export function roomPage(): Page & { readonly table: () => MpGameTableView } {
  let view: ClientView = initialClientView;
  const hear = (event: Partial<ServerEvent>): void => void (view = reduceServerEvent(view, { roomId: "r1", serverNow: BEGINS, ...event } as ServerEvent));
  const show = (worn: Worn, bot?: Seat, turnId?: string): void => {
    const seat = (index: number): RoomSeatView =>
      index === bot ? { index, kind: "bot", displayId: undefined, isHost: false, isAI: true, loadout: GRAND } : { index, kind: "human", displayId: `P${index}`, isHost: index === 0, isAI: false, publicKey: keyOf(`p${index}`), loadout: wears(worn, index) };
    hear({ type: "ROOM_VIEW", room: { id: "r1", status: "IN_GAME", pot: 0, seats: [0, 1, 2, 3].map(seat) } as unknown as RoomView });
    hear({ type: "STATE_SNAPSHOT", seq: 1, snapshot: snapshot(bot, turnId) });
  };
  const table = () => toGameTableView(view.game.snapshot, view.room, view.game.turnId, view.game.startsAt)!;
  return {
    table,
    opening: () => roomOpening("r1", table()),
    begins: (worn, _, bot) => {
      show(worn, bot);
      hear({ type: "GAME_STARTING", startsAt: BEGINS + 10_000 });
    },
    again: (worn, _, bot) => show(worn, bot),
    starts: (worn) => show(worn, undefined, "t1")
  };
}

function snapshot(bot: Seat | undefined, turnId: string | undefined): GameSnapshot {
  const player = (seatIndex: number) => ({ playerId: String(seatIndex), name: "", seatIndex, isAI: seatIndex === bot, status: "active", connectionState: "connected", bid: -1, tricksWon: 0, totalScore: 0, handCount: 7 });
  const round = { phase: "bidding", currentRound: 1, totalRounds: 7, currentPlayerIndex: 1, currentTrick: [], completedTricks: [], trickWinners: [], hand: [] };
  return { ...round, players: [0, 1, 2, 3].map(player), viewerPlayerId: "0", turnId } as unknown as GameSnapshot;
}

/** A table of the Weekly Cup: it counts a minute, and BEGINS is its last ten seconds. `early`: the page hears of it so many ms before that. */
export function cupPage(early = 0): Page & { readonly closes: () => void; readonly state: () => TableState } {
  let state = EMPTY_TABLES;
  let version = 0;
  const hear = (moment: cup.TableMoment, worn: Worn, now: number, bot?: Seat, onItsWay = 0): void => {
    const person = (seat: Seat) => (seat === bot ? { kind: "filler", loadout: GRAND } : { kind: "user", publicKey: keyOf(`p${seat}`), displayName: `P${seat}`, avatar: "avatar-07", control: "player", presence: "online", loadout: wears(worn, seat) });
    const seats = seatsOf({ 0: person(0), 1: person(1), 2: person(2), 3: person(3) } as Parameters<typeof seatsOf>[0]);
    state = reduceTables(state, { type: "frame", message: seatFrame({ v: ++version, serverNow: now + AHEAD - onItsWay, moment, seats }), now });
  };
  const counts = { kind: "countdown", startsAt: BEGINS + early + 10_000 + AHEAD } as const;
  return {
    opening: () => {
      const held = state.seat;
      return held && cupOpening(held, cupTableView(held.message, { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: held.offset, here: "live" }));
    },
    begins: (worn, late = 0, bot) => hear(counts, worn, BEGINS + late, bot),
    again: (worn, after, bot) => hear(counts, worn, BEGINS + after, bot, ON_ITS_WAY),
    starts: (worn) => hear({ kind: "dealing", until: BEGINS + early + 13_000 + AHEAD }, worn, BEGINS + early + 10_000),
    state: () => state,
    // The server goes down.
    closes: () => void (state = reduceTables(state, { type: "frame", message: closedFrame(undefined, version + 1), now: BEGINS + 3_000 }))
  };
}

/** A room of Classic Domino or All Fives. `you`: the player's seat, null for who watches. */
export function classicPage({ rules, you = 0 }: { readonly rules?: "fives"; readonly you?: Seat | null } = {}): Page & { readonly hear: (more: Partial<classic.ClassicRoomView>, now?: number) => void } {
  let state = reduceRooms(EMPTY_ROOMS, { type: "view", roomId: "room-1" });
  const hear = (more: Partial<classic.ClassicRoomView>, now = BEGINS, onItsWay = 0): void => void (state = reduceRooms(state, { type: "frame", message: roomFrame({ ...(rules && { rules }), ...more }, you, now + AHEAD - onItsWay), now }));
  const seats = (worn: Worn, botAt?: Seat) => [0, 1, 2, 3].map((seat) => (seat === botAt ? { ...bot, loadout: GRAND } : human(`P${seat}`, { publicKey: keyOf(`p${seat}`), loadout: wears(worn, seat) }))) as unknown as classic.ClassicRoomView["seats"];
  const counts = (worn: Worn, botAt?: Seat) => ({ state: "COUNTDOWN", startsAt: BEGINS + 10_000 + AHEAD, seats: seats(worn, botAt) }) as const;
  return {
    opening: () => state.room && classicRoomOpening(state.room),
    begins: (worn, late = 0, botAt) => hear(counts(worn, botAt), BEGINS + late),
    again: (worn, after, botAt) => hear(counts(worn, botAt), BEGINS + after, ON_ITS_WAY),
    starts: (worn) => hear({ state: "PLAYING", seats: seats(worn) }, BEGINS + 10_000),
    hear
  };
}
