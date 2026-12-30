import { CLASSIC_CONFIG, fives, legalPlays, lineEnds, type End, type Hands, type Seat, type Tile } from "@domino-poker/core/classic";
import { DEFAULT_AVATAR_ID, type classic, type PublicKey, type PublicLoadout } from "@domino-poker/shared";

import { avatarUrl } from "../../auth/avatarUrl";
import { fivesVerdictOf, gainVerdict, isFives, type FivesScene } from "../../fives/scene";
import { lastPlayedAt, placesOf, roundRecords, toldScene, verdictOf, type Four, type HandPlay, type Person, type Place, type SeatLook, type SeatsView, type ShownHand, type TableScene } from "../scene";
import { fivesTapOutcome, tapOutcome, type TapOutcome } from "../tap";
import type { HeldRoom, HeldTable, RoomView } from "./roomsState";

/**
 * A room's match as the table draws it (`TableScene`, or All Fives'
 * `FivesScene`): the server's table turned so the player's own seat is at the
 * bottom (a spectator sees seat 0 there), with what this moment shows: the pass
 * on screen, the turn's clock, the seconds to the next round. Pure: the room
 * held and the time in, the scene out.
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
      return { person: personOf(one), auto: auto || one.away, isBot: false };
    }
    // A room's bot, or the bot that plays on for one who left (J9): to the table they are one thing.
    const bot = one.kind !== "free";
    return { person: { name: bot ? `${words.bot} ${seat + 1}` : "", avatarUrl: null, title: null, loadout: bot ? one.loadout : undefined }, auto, isBot: bot };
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

/** Whether every pass of the latest move has been shown, server time `at`. The page's clock may still stand before the move, whose passes are then to come. */
function passesShown({ passes: { seats, from } }: HeldTable, at: number): boolean {
  return seats.length === 0 || at >= from + seats.length * CLASSIC_CONFIG.passPauseMs;
}

/** This device's time of the newest thing known: what the page's clock says, or when a move came that is newer than its last tick. A scene of before it would leave out the passes the move brought. */
export function knownAt(table: HeldTable, now: number): number {
  return Math.max(now, table.passes.from - table.offset);
}

function secondsUntil(time: number, at: number): number {
  return Math.max(0, Math.ceil((time - at) / 1000));
}

export function roomScene(room: HeldRoom, table: HeldTable, now: number, words: SeatWords): TableScene | FivesScene {
  const { view: game, you } = table;
  const at = now + table.offset;
  const passing = passingAt(table, at);
  const seated = seatedScene(room, table, passing, at, words);
  const around = seatsView(table, passing, passesShown(table, at));
  return toldScene(game.rules === "fives" ? { ...seated, ...laidScene(game, around, you) } : { ...seated, ...lineScene(game, around, you, table.lastEnd) });
}

/** What the table shows of either game alike. */
function seatedScene(room: HeldRoom, table: HeldTable, passing: Seat | null, at: number, words: SeatWords): Omit<TableScene, "view" | "verdict" | "history"> {
  const { view: game, you } = table;
  const looks = seatLooks(room.view, game.autopilot, words);
  return {
    seats: turned(looks, you),
    self: you !== null,
    round: game.round,
    target: game.target,
    totals: turned(game.totals, you),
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

/** Each seat's tiles, and whose turn or pass it is. While a round's last passes are shown its table stays as it was played, and every hand opens after them. */
function seatsView(table: HeldTable, passing: Seat | null, arePassesShown: boolean): SeatsView {
  const { you } = table;
  const { phase } = table.view;
  return {
    hands: turned(handsOf(table), you),
    open: phase.kind !== "playing" && arePassesShown,
    turn: shownSeat(passing ?? (phase.kind === "playing" ? phase.turn : null), you),
    passing: shownSeat(passing, you)
  };
}

/** Classic's own part of the scene. */
function lineScene({ phase, gains }: classic.ClassicTableView, around: SeatsView, you: Seat | null, lastEnd: End | null): Pick<TableScene, "view" | "verdict" | "history"> {
  const line = phase.kind === "playing" ? phase.line : phase.result.line;
  const newest = lastPlayedAt(lastEnd, line.tiles.length);
  return {
    view: {
      line: line.tiles.map((tile) => (tile.seat === undefined ? tile : { ...tile, seat: tableSeat(tile.seat, you) })),
      first: line.first,
      last: around.open ? null : newest,
      newest,
      ...around,
      ends: around.open ? null : lineEnds(line)
    },
    verdict: phase.kind === "playing" ? null : verdictOf(turnedResult(phase.result, you)),
    history: roundRecords(gains, (seat) => tableSeat(seat, you))
  };
}

/** All Fives' own part of the scene. */
function laidScene({ phase, gains }: classic.FivesTableView, around: SeatsView, you: Seat | null): Pick<FivesScene, "view" | "verdict" | "history"> {
  const { laid } = phase.kind === "playing" ? phase : phase.result;
  return {
    view: { laid: laid.map((tile) => ({ ...tile, seat: tableSeat(tile.seat, you) })), ...around },
    verdict: phase.kind === "playing" ? null : fivesVerdictOf(turnedResult(phase.result, you)),
    history: gains.map(({ round, points, seat }) => ({ round, points: turned(points, you), seat: shownSeat(seat, you) }))
  };
}

/** The scene for who asks of its seats, its turn and its round, and nothing of its tiles: the players' windows and the reactions. */
export function seatsOnly(scene: TableScene | FivesScene): TableScene {
  if (!isFives(scene)) return scene;
  return { ...scene, view: { ...scene.view, line: [], first: 0, last: null, newest: null, ends: null }, verdict: gainVerdict(scene.verdict), history: [] };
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
  const own = phase?.hand;
  if (phase === null || own === undefined || phase.turn !== table.you || room.moving !== null) {
    return { playable: [], myTurn: false, picked: null };
  }
  return { playable: own.filter((tile) => tapInRoom(phase, tile).kind !== "none"), myTurn: true, picked: room.picked };
}

/** What a tap on this tile of the player's hand does in the round being played. */
export function tapInRoom(round: Playing, tile: Tile): TapOutcome<fives.FivesPlay> {
  return "laid" in round ? fivesTapOutcome(fives.legalPlays([tile], round.laid), round.laid) : tapOutcome(legalPlays([tile], round.line), round.line);
}

/** The result with each hand and its winner at the table's seats. */
function turnedResult<Result extends { readonly hands: Hands; readonly winner?: Seat }>(result: Result, you: Seat | null): Result {
  return { ...result, hands: turned(result.hands, you), ...(result.winner === undefined ? {} : { winner: tableSeat(result.winner, you) }) };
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
