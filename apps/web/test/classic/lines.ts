import {
  applyClassicCommand,
  chooseMove,
  classicBotView,
  classicPlayerSnapshot,
  startClassicMatch,
  type ClassicState,
  type Pip,
  type PlacedTile
} from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";

/**
 * Lines for the layout's tests: every full 28-tile line a set can make is a walk
 * over all 28 tiles, and real rounds give lines that grow at both ends.
 */

/** One line as it grows: the tiles after each play, and where the round's first tile is. */
export interface GrowingLine {
  readonly steps: readonly { readonly tiles: readonly PlacedTile[]; readonly first: number }[];
}

/** A full line of all 28 tiles (an Euler walk over the double-six set, as the prototype draws it). */
export function fullLine(): PlacedTile[] {
  const used = new Set<string>();
  const path: [Pip, Pip][] = [];
  const key = (a: number, b: number) => `${Math.min(a, b)}${Math.max(a, b)}`;
  const walk = (v: Pip): void => {
    for (let w = 0 as Pip; w <= 6; w = (w + 1) as Pip) {
      if (!used.has(key(v, w))) {
        used.add(key(v, w));
        walk(w);
        path.push([w, v]);
      }
    }
  };
  walk(5);
  return path.map(([a, b]) => ({ left: b, right: a })).reverse();
}

/** A full line grown only at one end from its first tile, or from its middle out. */
export function grown(tiles: readonly PlacedTile[], first: number): GrowingLine {
  const steps: { tiles: readonly PlacedTile[]; first: number }[] = [];
  let lo = first;
  let hi = first;
  steps.push({ tiles: tiles.slice(lo, hi + 1), first: 0 });
  while (lo > 0 || hi < tiles.length - 1) {
    if (hi < tiles.length - 1 && (steps.length % 2 === 1 || lo === 0)) hi += 1;
    else lo -= 1;
    steps.push({ tiles: tiles.slice(lo, hi + 1), first: first - lo });
  }
  return { steps };
}

/** The lines of real rounds: easy bots play `rounds` rounds of the match from `seed`. */
export function playedLines(seed: string, rounds: number): GrowingLine[] {
  const started = startClassicMatch({ seed, target: 300 });
  if (!started.ok) throw new Error("bad setup");
  const rng = createSeededRng(`${seed}:test`);
  const lines: GrowingLine[] = [];
  let state: ClassicState = started.state;
  let steps: { tiles: readonly PlacedTile[]; first: number }[] = [];
  let first = 0;
  const record = () => {
    const line = state.phase.kind === "playing" ? state.phase.line : state.phase.result.line;
    const last = steps[steps.length - 1];
    if (last === undefined || last.tiles.length !== line.tiles.length) steps.push({ tiles: line.tiles, first });
  };
  record();
  while (lines.length < rounds && state.phase.kind !== "matchOver") {
    if (state.phase.kind === "roundOver") {
      lines.push({ steps });
      steps = [];
      first = 0;
      state = applyClassicCommand(state, { type: "NEXT_ROUND" }).state;
      continue;
    }
    const view = classicBotView(classicPlayerSnapshot(state, state.phase.turn));
    if (view === undefined) throw new Error("no move");
    const play = chooseMove(view, "easy", rng);
    const empty = state.phase.line.tiles.length === 0;
    state = applyClassicCommand(state, { type: "PLAY", seat: view.seat, turnId: state.turnId, ...play }).state;
    if (!empty && play.end === "left") first += 1;
    record();
  }
  return lines;
}
