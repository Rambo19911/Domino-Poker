import { tileEquals, type DominoTile } from "@domino-poker/core";
import { SEATS, type Seat } from "@domino-poker/core/classic";
import { applyCommand, autoMove, createPlayerSnapshot, createPublicSnapshot, type EyeSetup, type MultiplayerCommand, type MultiplayerGameState, type PlayerSnapshot } from "@domino-poker/core/multiplayer";
import type { cup, PublicLoadout } from "@domino-poker/shared";

import { cupTableView } from "../../lib/cup/table/tableView";
import { toGameTableView, type MpGameTableView } from "../../lib/mp/gameTableView";
import { keyOf } from "../publicKey";
import { publicFrame, seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";

/** Games in which tiles are opened, played by the rules themselves, and what the page of each player is sent of them. */

export const OPENER: Seat = 0;
export const MATE: Seat = 1;
export const OWNER: Seat = 2;
export const STRANGER: Seat = 3;
/** 0 and 1 are of one team; the others play without the Eye. */
const TEAMS: EyeSetup["teams"] = [0, 0, null, null];
const BASE = { gameId: "room", requestId: "r" };
export const NAMES = ["Marta", "Janis", "Aleks77", "Cids"] as const;

export type Game = MultiplayerGameState;

function send(state: Game | undefined, command: MultiplayerCommand): Game {
  const { nextState, errors } = applyCommand(state, command);
  if (nextState === undefined || errors.length > 0) throw new Error(JSON.stringify(errors));
  return nextState;
}

/** The next player's turn begins. */
const goesOn = (state: Game): Game => send(state, { ...BASE, type: "START_TURN", turnId: `turn-${state.eventSeq}`, now: 0 });

interface Deal {
  readonly teams?: EyeSetup["teams"];
  readonly seed?: string;
  readonly dealer?: Seat;
  /** Who plays with Lightning. */
  readonly charged?: readonly Seat[];
  /** What a player does in their turn before they bid. */
  readonly before?: (state: Game, seat: Seat) => Game;
}

/** Dealt, and all have bid: whoever's turn it is may play. */
export function dealt({ teams = TEAMS, seed = "eye-seen", dealer = 3, charged = [], before = (state) => state }: Deal = {}): Game {
  let state = send(undefined, { ...BASE, type: "CREATE_GAME", seed, numberOfRounds: 2, dealerIndex: dealer, humanSeatIndices: [...SEATS], lightning: { seed: `${seed}:lightning`, seats: charged }, eye: { seed: `${seed}:eye`, teams } });
  while (state.coreState.phase === "bidding") {
    state = goesOn(state);
    state = before(state, state.coreState.currentPlayerIndex as Seat);
    const { playerId, turnId } = state.currentTurn!;
    state = send(state, { ...BASE, type: "SUBMIT_BID", playerId, turnId, now: 0, bid: 1 });
  }
  return goesOn(state);
}

/** Just before that player bids for the first time. */
export function beforeBidOf(seat: Seat): Game {
  let asked: Game | undefined;
  dealt({ before: (state, bidder) => (bidder === seat && (asked = state), state) });
  return asked!;
}

/** The tiles are played until it is the turn of `seat`. */
export function untilTurnOf(seat: Seat, state: Game): Game {
  let now = state;
  while (now.coreState.currentPlayerIndex !== seat) now = playsAny(now);
  return now;
}

/** Whoever's turn it is plays what they may. */
export function playsAny(state: Game): Game {
  const { playerId, turnId } = state.currentTurn!;
  const after = send(state, { ...BASE, type: "SUBMIT_MOVE", ...autoMove(state, playerId)!, turnId, now: 0 });
  return after.coreState.phase === "playing" ? goesOn(after) : after;
}

/** Lightning has turned up the first tile of that hand which nobody has opened. */
export function strikes(state: Game, seat: Seat): Game {
  const hidden = state.coreState.players[seat]!.hand.find((tile) => ![...(state.lightning?.revealed ?? []), ...(state.eye?.opened ?? [])].some((one) => tileEquals(one.tile, tile)))!;
  return { ...state, lightning: { seed: "", charges: [], ...state.lightning, revealed: [...(state.lightning?.revealed ?? []), { seat, tile: hidden }] } };
}

/** Whoever's turn it is presses a back of `target`. */
export function opens(state: Game, back: number, target: Seat = OWNER): Game {
  const { playerId, turnId } = state.currentTurn!;
  return send(state, { ...BASE, type: "OPEN_EYE", playerId, turnId, now: 0, target, back });
}

export const lastOpened = (state: Game): DominoTile => state.eye!.opened.at(-1)!.tile;

const holds = ({ coreState }: Game, seat: Seat, one: DominoTile): boolean => coreState.players[seat]!.hand.some((tile) => tileEquals(tile, one));

/** A game just before its owner plays the tile that was opened from `start`, and just after. */
export function played(start: Game): readonly [before: Game, after: Game] {
  for (const back of start.coreState.players[OWNER]!.hand.keys()) {
    const before = untilTurnOf(OWNER, opens(start, back));
    const after = playsAny(before);
    if (!holds(after, OWNER, lastOpened(before))) return [before, after];
  }
  throw new Error("the owner plays none of them");
}

/** Three tiles of the owner are open: two by one team, and one by a player of another. */
export function threeOpen(): Game {
  const countOf = (state: Game): number => roomSnapshot(state, OWNER).eyed?.[OWNER] ?? 0;
  /** The first back under which there is a tile that nobody has open. */
  const opensAnother = (state: Game): Game => [0, 1, 2, 3, 4].map((back) => opens(state, back)).find((next) => countOf(next) > countOf(state))!;
  return dealt({ teams: [0, 0, null, 1], before: (state, seat) => (seat === OWNER ? state : opensAnother(state)) });
}

export interface Worn {
  readonly looks?: Partial<Record<Seat, PublicLoadout>>;
}

/** What the server sends the player at `seat` of a room. */
export const roomSnapshot = (state: Game, seat: Seat): PlayerSnapshot => createPlayerSnapshot(state, state.players[seat]!.playerId);

/** What the page of the player at `seat` shows of a room. */
export function roomTable(state: Game, seat: Seat, { looks = {} }: Worn = {}): MpGameTableView {
  const room = { seats: SEATS.map((index) => ({ index, displayId: NAMES[index], loadout: looks[index] })) };
  return toGameTableView(roomSnapshot(state, seat) as never, room as never, state.currentTurn?.turnId)!;
}

/** The same game at a table of the cup, as its server sends it to that seat; `seat` null: to somebody who only watches. */
export function cupFrame(state: Game, seat: Seat | null, { looks = {}, ...more }: Worn & Pick<SeatFrameInput, "key" | "v" | "serverNow"> = {}): cup.SeatTableMessage | cup.PublicTableMessage {
  const { players, ...game } = createPublicSnapshot(state);
  const seats = Object.fromEntries(SEATS.map((nth) => {
    const { bid, tricksWon, handCount } = players[nth]!;
    return [nth, { kind: "user", publicKey: keyOf(`u-${nth}`), displayName: NAMES[nth], control: "player", presence: "online", avatar: `avatar-0${nth + 1}`, bid, tricksWon, handCount, loadout: looks[nth] }];
  }));
  const input = { ...more, game, seats: seatsOf(seats as never) } as SeatFrameInput;
  if (seat === null) return publicFrame(input);
  const { hand, eyeTiles, ownEyed, ownEye } = roomSnapshot(state, seat);
  return seatFrame({ ...input, seat, hand, you: { eyeTiles, ownEyed, ownEye } });
}

const CUP = { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" } as const;
export const cupTable = (state: Game, seat: Seat | null, worn?: Worn): MpGameTableView => cupTableView(cupFrame(state, seat, worn), CUP);
