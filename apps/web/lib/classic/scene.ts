import type { PublicKey, PublicLoadout } from "@domino-poker/shared";
import { FIVES_CONFIG, fives, handPips, type End, type Hand, type Hands, type Pip, type PlacedTile, type RoundGain, type RoundResult, type Seat, type Tile } from "@domino-poker/core/classic";

import { isFives, type FivesScene } from "../fives/scene";
import type { Landing, ShownLightning } from "../slam/useLanding";

/**
 * What the Classic table draws, whoever runs the match: the single-player
 * match in the browser (`spView`) or a room's match on the server
 * (`rooms/roomScene`). Plain data; the table's components draw it and send
 * back what the player does.
 *
 * Seats here are the table's own: seat 0 is the one at the bottom, the
 * player's own in a match they play; then clockwise, as the room's seats run.
 */

export type Four<T> = readonly [T, T, T, T];

/** A seat's tiles as the table shows them: face up, or only how many, face down. */
export type ShownHand = Hand | number;

/** What a table shows round its tiles, whichever game lies on it. */
export interface SeatsView {
  readonly hands: Four<ShownHand>;
  /** Every hand face up: the round is over and its result is shown. */
  readonly open: boolean;
  /** Whose ring is lit: the seat to play, or the seat passing. */
  readonly turn: Seat | null;
  /** The seat that "Pass" is shown over. */
  readonly passing: Seat | null;
}

/** Classic Domino's table, whose tiles are a line with two ends. */
export interface TableView extends SeatsView {
  /** Each tile's `seat` is the table's own, as every seat here. */
  readonly line: readonly PlacedTile[];
  /** Index in `line` of the round's first tile (0 for an empty line). */
  readonly first: number;
  /** Index in `line` of the tile played last, lit while the round goes on; otherwise `null`. */
  readonly last: number | null;
  /** Index in `line` of the tile played last, the one that ended the round too; `null` where nobody here saw it go down. */
  readonly newest: number | null;
  /** The numbers at the two open ends while the round is played; `null` before its first tile and after it. */
  readonly ends: { readonly left: Pip; readonly right: Pip } | null;
}

/** How long the points of a play in All Fives, and the light of what made them, are on the table; the next bot waits for them. */
export const POINTS_SHOWN_MS = FIVES_CONFIG.pointsShownMs;

export type HandPips = Four<number>;

/** How the round ended, with every hand's pips: what the round's result writes out. */
export type Verdict =
  | {
      readonly kind: "out" | "blocked";
      readonly winner: Seat;
      readonly gain: number;
      readonly pips: HandPips;
      /** The other three hands' pips, in seat order: the gain written as an addition (R10). */
      readonly addends: readonly number[];
    }
  | {
      readonly kind: "blockedTie";
      readonly pips: HandPips;
      /** The seats that share the lowest hand (R9). */
      readonly tied: readonly Seat[];
      readonly lowest: number;
    };

export const SEATS: Four<Seat> = [0, 1, 2, 3];

/** A round's result as the table tells it. */
export function verdictOf(result: RoundResult): Verdict {
  const pips = handsPips(result.hands);
  if (result.kind === "blockedTie") {
    const lowest = Math.min(...pips);
    return { kind: "blockedTie", pips, lowest, tied: SEATS.filter((seat) => pips[seat] === lowest) };
  }
  const addends = SEATS.filter((seat) => seat !== result.winner).map((seat) => pips[seat]);
  return { kind: result.kind, winner: result.winner, gain: result.gain, pips, addends };
}

function handsPips(hands: Hands): HandPips {
  return [handPips(hands[0]), handPips(hands[1]), handPips(hands[2]), handPips(hands[3])];
}

/** One finished round, for the side panel's list. */
export type RoundRecord =
  | { readonly round: number; readonly kind: "out" | "blocked"; readonly winner: Seat; readonly gain: number }
  | { readonly round: number; readonly kind: "blockedTie" };

/** The match's finished rounds as the engine keeps them (`gains`), each winner at the table's seat `shown` gives. */
export function roundRecords(gains: readonly RoundGain[], shown: (seat: Seat) => Seat): readonly RoundRecord[] {
  return gains.map((gain) => (gain.kind === "blockedTie" ? { round: gain.round, kind: gain.kind } : { round: gain.round, kind: gain.kind, winner: shown(gain.seat), gain: gain.gain }));
}

/** Where in a line of `count` tiles the tile just played lies: at the end it went to; `null` when this client did not see it go. */
export function lastPlayedAt(lastEnd: End | null, count: number): number | null {
  if (lastEnd === null) return null;
  return lastEnd === "left" ? 0 : count - 1;
}

/** One line of the match's result: the place (R12), the seat and its points. */
export interface Place {
  readonly place: number;
  readonly seat: Seat;
  readonly total: number;
}

/** The places of a match that is over: its standings (1st first) with each seat's points. */
export function placesOf(standings: readonly Seat[], totals: Four<number>): readonly Place[] {
  return standings.map((seat, index) => ({ place: index + 1, seat, total: totals[seat] }));
}

/** The player's look on a seat: as Domino Poker draws it (`PlayerSeat`, `humanProfileOf`). */
export interface Person {
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly title: string | null;
  /** What the person or the bot wears; missing for guests, a bot of the first game, and a server that does not send it. */
  readonly loadout?: PublicLoadout | undefined;
  /** What their account is known by; null for a guest, missing where it is not told. */
  readonly publicKey?: PublicKey | null | undefined;
}

/** Who sits at each seat, and whether the server plays it for its person now: (A). */
export interface SeatLook {
  readonly person: Person;
  readonly auto: boolean;
  readonly isBot: boolean;
}

/** What the player can do with their hand now. */
export interface HandPlay {
  /** The tiles that can be played now: none unless it is the player's turn. */
  readonly playable: readonly Tile[];
  readonly myTurn: boolean;
  /** A tile picked to choose its end. */
  readonly picked: Tile | null;
}

/** How the table moves on from a round's result: on the player's word, or by itself in `seconds`. */
export type Onward = { readonly kind: "button" } | { readonly kind: "auto"; readonly seconds: number };

/** Classic's table; All Fives' has a view of its own (`lib/fives/scene`). */
export interface TableScene<View extends SeatsView = TableView> {
  readonly view: View;
  readonly seats: Four<SeatLook>;
  /** Seat 0 is the player's own: the table says "you" for it. */
  readonly self: boolean;
  readonly round: number;
  readonly target: number;
  readonly totals: Four<number>;
  readonly verdict: Verdict | null;
  readonly history: readonly RoundRecord[];
  readonly hand: HandPlay;
  /** The verdict is the match's last round's: what comes next is the result. */
  readonly lastRound: boolean;
  readonly onward: Onward;
  /** The turn's clock: whose it is and the seconds left; none while it does not run. */
  readonly clock: { readonly seat: Seat; readonly seconds: number } | null;
  /** The tiles that Lightning opened, by the table's own seats, and the player's own charged one. */
  readonly lightning: ShownLightning;
}

/** A round's end is told all at once, as every hand opens (`view.open`): until its last passes have been shown the table is as before it. */
export const toldScene = <Scene extends TableScene | FivesScene>(scene: Scene): Scene => (scene.view.open ? scene : beforeVerdict(scene));

/** The table as it may be seen by now: what a tile brings about is told once it is down. */
export const landedScene = <Scene extends TableScene | FivesScene>(scene: Scene, { down, lightning }: Pick<Landing, "down" | "lightning">): Scene => ({ ...(down ? scene : beforePoints(beforeVerdict(scene), scene)), lightning });

/** The totals without what the newest tile has scored by the ends of All Fives. `played`: the scene before anything was taken from it. */
function beforePoints<Scene extends TableScene | FivesScene>(scene: Scene, played: Scene): Scene {
  // The gain of a round that ended at the target is those very points, and is not in the totals any more.
  if (!isFives(played) || played.verdict?.kind === "target") return scene;
  const { laid } = played.view;
  const points = fives.playPoints(fives.sumOf(laid));
  const [a, b, c, d] = scene.totals;
  const before = (total: number, seat: Seat): number => (laid.at(-1)?.seat === seat ? total - points : total);
  return { ...scene, totals: [before(a, 0), before(b, 1), before(c, 2), before(d, 3)] };
}

/**
 * The table that does not tell of the round's end yet: the tile that ends it is still in
 * the air, or its last passes are shown. Who only watches sees no face of the hand at the bottom.
 */
export function beforeVerdict<Scene extends TableScene | FivesScene>(scene: Scene): Scene {
  const { verdict, view, totals, history, self } = scene;
  if (verdict === null) return scene;
  const [bottom, ...others] = view.hands;
  const before = (seat: Seat): number => totals[seat] - (verdict.kind !== "blockedTie" && verdict.winner === seat ? verdict.gain : 0);
  return {
    ...scene,
    verdict: null,
    view: { ...view, open: false, hands: [self || typeof bottom === "number" ? bottom : bottom.length, ...others] },
    totals: [before(0), before(1), before(2), before(3)],
    history: history.slice(0, -1)
  };
}

/** The seats' names, in the table's seats. */
export function namesOf(scene: Pick<TableScene, "seats">): Four<string> {
  const [a, b, c, d] = scene.seats;
  return [a.person.name, b.person.name, c.person.name, d.person.name];
}
