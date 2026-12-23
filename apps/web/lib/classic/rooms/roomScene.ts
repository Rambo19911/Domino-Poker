import { CLASSIC_CONFIG, legalPlays, lineEnds, type Hand, type RoundResult, type Seat, type Tile } from "@domino-poker/core/classic";
import { tileEquals } from "@domino-poker/core";
import { DEFAULT_AVATAR_ID, type PublicKey, type PublicLoadout } from "@domino-poker/shared";

import { avatarUrl } from "../../auth/avatarUrl";
import { lastPlayedAt, placesOf, roundRecords, verdictOf, type Four, type HandPlay, type Person, type Place, type SeatLook, type ShownHand, type TableScene, type TableView } from "../scene";
import type { HeldRoom, HeldTable, RoomView } from "./roomsState";

/**
 * A room's match as the Classic table draws it (`TableScene`): the server's
 * table turned so the player's own seat is at the bottom (a spectator sees seat
 * 0 there), with what this moment shows: the pass on screen, the turn's clock,
 * the seconds to the next round. Pure: the room held and the time in, the scene
 * out.
 */

/** The words a seat's name is made of: a bot is "AI" and its seat's number, as Domino Poker's multiplayer table names it. */
export interface SeatWords {
  readonly bot: string;
}

type Playing = Extract<HeldTable["view"]["phase"], { kind: "playing" }>;

/** A person as the server names them, as the table draws them: their picture, or for a guest (who has none) the default one; what they wear; no title. */
export function personOf(one: { readonly name: string; readonly avatar: string | null; readonly publicKey?: PublicKey | null | undefined; readonly loadout?: PublicLoadout | undefined }): Person {
  // A server from before keys sends none for an account either: only who has no picture is a guest.
  const publicKey = one.publicKey ?? (one.avatar === null ? null : undefined);
  return { name: one.name, avatarUrl: avatarUrl(one.avatar ?? DEFAULT_AVATAR_ID), title: null, loadout: one.loadout, publicKey };
}

/** Each seat of the room as the table shows it, in the room's seats; `autopilot` is the table's (A) marks while a match is on. */
export function seatLooks(room: RoomView, autopilot: Four<boolean> | null, words: SeatWords): Four<SeatLook> {
  const look = (seat: Seat): SeatLook => {
    const one = room.seats[seat];
    const auto = autopilot?.[seat] === true;
    if (one.kind === "human") {
      return { person: personOf(one), auto: auto || one.away, isBot: false, botMark: false };
    }
    // A room's bot, or the bot that plays on for one who left (J9): to the table they are one thing.
    const bot = one.kind !== "free";
    return { person: { name: bot ? `${words.bot} ${seat + 1}` : "", avatarUrl: null, title: null, loadout: bot ? one.loadout : undefined }, auto, isBot: bot, botMark: bot };
  };
  return [look(0), look(1), look(2), look(3)];
}

/** The room's seat shown at the table's seat `at`. */
function roomSeat(at: Seat, you: Seat | null): Seat {
  return ((at + (you ?? 0)) % 4) as Seat;
}

/** The table's seat of the room's seat `seat`. */
function tableSeat(seat: Seat, you: Seat | null): Seat {
  return ((seat - (you ?? 0) + 4) % 4) as Seat;
}

function turned<T>(four: Four<T>, you: Seat | null): Four<T> {
  return [four[roomSeat(0, you)], four[roomSeat(1, you)], four[roomSeat(2, you)], four[roomSeat(3, you)]];
}

/** The seat shown passing now, server time `at`: each pass for its pause, one after another */
function passingAt(table: HeldTable, at: number): Seat | null {
  const index = Math.floor((at - table.passes.from) / CLASSIC_CONFIG.passPauseMs);
  return index < 0 ? null : (table.passes.seats[index] ?? null);
}

/** This device's time of the newest thing known: what the page's clock says, or when a move came that is newer than its last tick. A scene of before it would leave out the passes the move brought. */
export function knownAt(table: HeldTable, now: number): number {
  return Math.max(now, table.passes.from - table.offset);
}

function secondsUntil(time: number, at: number): number {
  return Math.max(0, Math.ceil((time - at) / 1000));
}

export function roomScene(room: HeldRoom, table: HeldTable, now: number, words: SeatWords): TableScene {
  const { view: game, you } = table;
  const at = now + table.offset;
  const passing = passingAt(table, at);
  const looks = seatLooks(room.view, game.autopilot, words);
  const result = resultOf(game.phase);
  return {
    view: lineView(table, result, passing),
    seats: turned(looks, you),
    self: you !== null,
    round: game.round,
    target: game.target,
    totals: turned(game.totals, you),
    verdict: result === null || passing !== null ? null : verdictOf(turnedResult(result, you)),
    history: roundRecords(game.gains, (seat) => tableSeat(seat, you)),
    hand: handPlay(room, table, passing, at),
    lastRound: game.phase.kind === "matchOver",
    onward: { kind: "auto", seconds: secondsUntil(game.nextRoundAt ?? at, at) },
    clock: clockOf(table, room.view, looks, passing, at),
    lightning: {
      revealed: table.revealed.map(({ seat, tile }) => ({ seat: tableSeat(seat, you), tile })),
      charged: game.phase.kind === "playing" ? game.phase.chargedTile : undefined
    }
  };
}

/** The round's result, once it is over. */
function resultOf(phase: HeldTable["view"]["phase"]): RoundResult | null {
  return phase.kind === "playing" ? null : (phase.result as RoundResult);
}

/** The line as the player sees it: played on while the round or its last passes go on, then open with every hand. */
function lineView(table: HeldTable, result: RoundResult | null, passing: Seat | null): TableView {
  const { view: game, you } = table;
  const shownAsPlayed = result === null || passing !== null;
  const line = result === null ? (game.phase as Playing).line : result.line;
  const newest = lastPlayedAt(table.lastEnd, line.tiles.length);
  const turnSeat = passing ?? (game.phase.kind === "playing" ? game.phase.turn : null);
  return {
    line: line.tiles.map((tile) => (tile.seat === undefined ? tile : { ...tile, seat: tableSeat(tile.seat, you) })),
    first: line.first,
    last: shownAsPlayed ? newest : null,
    newest,
    hands: turned(handsOf(table), you),
    open: !shownAsPlayed,
    turn: shownSeat(turnSeat, you),
    passing: shownSeat(passing, you),
    ends: shownAsPlayed ? lineEnds(line) : null
  };
}

function shownSeat(seat: Seat | null, you: Seat | null): Seat | null {
  return seat === null ? null : tableSeat(seat, you);
}

/** Each seat's tiles in the room's seats: the player's own face up, the others' as counts; every hand once the round is over. */
function handsOf(table: HeldTable): Four<ShownHand> {
  const phase = table.view.phase;
  if (phase.kind !== "playing") return phase.result.hands;
  const count = (seat: Seat): ShownHand => (seat === table.you && phase.hand !== undefined ? phase.hand : phase.handCounts[seat]);
  return [count(0), count(1), count(2), count(3)];
}

/** Whether the turn is open for its seat at `at`: a round in play, no pass on the screen, the clock opened. */
function openTurn(table: HeldTable, passing: Seat | null, at: number): Playing | null {
  const phase = table.view.phase;
  const clock = table.view.turnClock;
  return phase.kind === "playing" && passing === null && clock !== undefined && at >= clock.opensAt ? phase : null;
}

/** The turn's clock, in the table's seats, on a seat whose person moves it; a bot's or an autopiloted seat is moved by the server. */
function clockOf(table: HeldTable, room: RoomView, looks: Four<SeatLook>, passing: Seat | null, at: number): { readonly seat: Seat; readonly seconds: number } | null {
  const phase = openTurn(table, passing, at);
  const clock = table.view.turnClock;
  if (phase === null || clock === undefined || room.seats[phase.turn].kind !== "human" || looks[phase.turn].auto) return null;
  return { seat: tableSeat(phase.turn, table.you), seconds: secondsUntil(clock.endsAt, at) };
}

function handPlay(room: HeldRoom, table: HeldTable, passing: Seat | null, at: number): HandPlay {
  const phase = openTurn(table, passing, at);
  const own: Hand | undefined = phase?.hand;
  if (phase === null || own === undefined || phase.turn !== table.you || room.moving !== null) {
    return { playable: [], myTurn: false, picked: null };
  }
  const plays = legalPlays(own, phase.line);
  return { playable: own.filter((tile: Tile) => plays.some((play) => tileEquals(play.tile, tile))), myTurn: true, picked: room.picked };
}

function turnedResult(result: RoundResult, you: Seat | null): RoundResult {
  const hands = turned(result.hands, you);
  return result.kind === "blockedTie" ? { ...result, hands } : { ...result, hands, winner: tableSeat(result.winner, you) };
}

/** The match's places in the table's seats, once it is over; otherwise `null`. */
export function roomPlaces(room: HeldRoom): readonly Place[] | null {
  const table = room.table;
  if (table === null || table.view.phase.kind !== "matchOver") return null;
  const standings = table.view.phase.standings.map((seat) => tableSeat(seat, table.you));
  return placesOf(standings, turned(table.view.totals, table.you));
}

/** What a match played for coins came to, as its result tells it. */
export interface RoomPayout {
  /** The coins each of the table's seats was paid; 0: nothing. */
  readonly coins: Four<number>;
  /** The player's own; `null` for one who watches. */
  readonly yours: number | null;
  /** The coins nobody was paid. */
  readonly burned: number;
}

/** What the server says the room's last match paid, the seats turned as its places are; `null` when no coins were at stake, or there is no result. */
export function roomPayout(room: HeldRoom): RoomPayout | null {
  const { table, you } = room;
  const payout = room.view.payout;
  if (payout === undefined || table === null) return null;
  return { coins: turned(payout.shares, table.you), yours: you === null ? null : payout.shares[you], burned: payout.burned };
}

/** The match's result is on the screen: the room shows it, and the last round's result has had its pause or the player asked for it. */
export function resultShown(room: HeldRoom, now: number): boolean {
  const table = room.table;
  if (room.view.state !== "RESULT" || table === null || table.endedAt === null) return false;
  const until = table.endedAt + table.passes.seats.length * CLASSIC_CONFIG.passPauseMs + CLASSIC_CONFIG.roundPauseMs;
  return room.seenResult || now + table.offset >= until;
}
