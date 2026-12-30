import { SEATS } from "./classic/seats";
import type { Seat } from "./classic/types";
import { getFullSet, tileEquals } from "./dominoTile";
import { createDealRng } from "./multiplayer/determinism";
import type { LightningState } from "./reveal";
import type { DominoTile, GameState } from "./types";

/**
 * Crystal Eye: once a round, in the own turn, a player picks a back of another
 * seat and learns which tile it is. That was measured to be worth some 0.3 points
 * a round. Several of one team at a table each have a use of their own, on purpose.
 *
 * Which tile lies under which back is a secret order of the round, drawn from the
 * seed: the choice is the player's, the tile's place in the hand stays unknown.
 *
 * Pure: the state in, the answer out. An opened tile is state and never an event:
 * events go to every seat and are stored.
 */

/** A use of the Eye. A secret: it has other names than a `RevealedTile`, so it cannot be shown as one by mistake. */
export interface EyedTile {
  readonly round: number;
  readonly by: Seat;
  readonly target: Seat;
  readonly tile: DominoTile;
}

export interface EyeState {
  /** A secret like the deal's: whoever has it knows the tile under every back. */
  readonly seed: string;
  /** For each seat the number of its team at this table; null plays without the Eye. */
  readonly teams: readonly [number | null, number | null, number | null, number | null];
  /** Every use in this game, oldest first. Only those of the running round count. */
  readonly opened: readonly EyedTile[];
}

/** What the rule looks at. The state of a game between people has this shape already. */
export interface EyeGame {
  readonly coreState: GameState;
  readonly lightning?: LightningState | undefined;
  /** Missing in a game nobody has the Eye in. */
  readonly eye?: EyeState | undefined;
}

/**
 * Why nothing was opened: the seat plays without the Eye; the round has been
 * played; another seat is to act; the seat has used the Eye in this round; the
 * target shows no back with this number (nobody's own hand has backs).
 */
export type EyeRefusal = "no_eye" | "round_over" | "not_your_turn" | "used" | "no_such_back";

export type EyeAnswer =
  | { readonly ok: true; readonly eye: EyeState; readonly opened: EyedTile }
  | { readonly ok: false; readonly reason: EyeRefusal };

/** Whether there is a back this seat can open now: `openTile` opens one exactly when this is true. */
export function mayOpen(state: EyeGame, seat: Seat): boolean {
  return SEATS.some((target) => openTile(state, seat, target, 0).ok);
}

/**
 * `seat` presses a back of `target`. `back` counts from 0 the hidden tiles of
 * that hand, without those Lightning turned up and those the own team has open.
 * A back that only strangers have looked under is counted like any other, and
 * nothing tells it apart. `eye` is the state after it.
 */
export function openTile(state: EyeGame, seat: Seat, target: Seat, back: number): EyeAnswer {
  const { coreState, eye } = state;
  if (eye === undefined) return { ok: false, reason: "no_eye" };
  const reason = refusalOf(eye, coreState, seat);
  if (reason !== undefined) return { ok: false, reason };
  const tile = target === seat ? undefined : tilesUnderBacks(eye, state, seat, target)[back];
  if (tile === undefined) return { ok: false, reason: "no_such_back" };
  const opened = { round: coreState.currentRound, by: seat, target, tile };
  return { ok: true, eye: { ...eye, opened: [...eye.opened, opened] }, opened };
}

/**
 * What the seat's team has opened in the running round, tiles played since
 * included. The backs are counted without these, so whoever draws the backs
 * leaves out the same ones, or a press opens another tile than the one pressed.
 */
export function openedByTeam(eye: EyeState, round: number, seat: Seat): readonly EyedTile[] {
  return eye.opened.filter((one) => one.round === round && eye.teams[one.by] === eye.teams[seat]);
}

/** Whether the seat has had its use of the round that is being played. When the round is over, none counts any more. */
export function isSpent(eye: EyeState, game: GameState, seat: Seat): boolean {
  return isRoundRunning(game) && eye.opened.some((one) => one.round === game.currentRound && one.by === seat);
}

function isRoundRunning({ phase }: GameState): boolean {
  return phase === "bidding" || phase === "playing";
}

function refusalOf(eye: EyeState, game: GameState, seat: Seat): EyeRefusal | undefined {
  if (eye.teams[seat] === null) return "no_eye";
  if (!isRoundRunning(game)) return "round_over";
  // A full trick still names who closed it as the current player, until it is taken away.
  const isTrickFull = game.currentTrick.length === game.players.length;
  if (game.currentPlayerIndex !== seat || isTrickFull) return "not_your_turn";
  return isSpent(eye, game, seat) ? "used" : undefined;
}

function tilesUnderBacks(eye: EyeState, { coreState, lightning }: EyeGame, seat: Seat, target: Seat): readonly DominoTile[] {
  const round = coreState.currentRound;
  const open = [...(lightning?.revealed ?? []), ...openedByTeam(eye, round, seat)];
  const hidden = (coreState.players[target]?.hand ?? []).filter(
    (held) => !open.some(({ tile }) => tileEquals(tile, held))
  );
  return secretOrder(`${eye.seed}:${round}:eye${target}`).flatMap((next) => hidden.filter((held) => tileEquals(held, next)));
}

/**
 * The whole set, every order equally likely. Not `shuffleSet`: it leaves
 * neighbours together, and an opened tile would tell of the back beside it.
 * Not the hand either: its order would then change with every tile played.
 */
function secretOrder(seed: string): readonly DominoTile[] {
  const rng = createDealRng(seed);
  return getFullSet()
    .map((tile) => ({ tile, place: rng() }))
    .sort((one, other) => one.place - other.place)
    .map(({ tile }) => tile);
}
