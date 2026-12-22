import { LATE_MS } from "../audio/soundEffects";
import { LONGEST_FLIGHT_MS } from "./throw";

/**
 * The one conductor of a table's effects: what happens at the table goes in, and
 * what to show, sound and open comes out, in the order it is to be seen. Pure, so
 * the order can be checked against any clock. It never holds the game itself back,
 * only what the screen makes of it.
 */

export type SlamEvent<Play> =
  /** A tile was played. `flight`: how long until it strikes once it is in its place; 0 for one that is not thrown. */
  | { readonly type: "play"; readonly play: Play; readonly flight: number }
  /** That tile is in its place on the screen. */
  | { readonly type: "placed" }
  /** The trick is whole, the round's points are due on the screen, the match's winner is, or a new round is dealt. */
  | { readonly type: TableCue }
  | { readonly type: "tick" }
  /** The table has changed its size: what is drawn belongs to the old one. */
  | { readonly type: "cut" }
  /** Nobody looks at the page. */
  | { readonly type: "away" }
  /** What was missed comes in until `until`, and is not news. */
  | { readonly type: "back"; readonly until: number };

export type TableCue = "trickEnd" | "roundEnd" | "win" | "deal";

export type SlamCommand<Play> =
  | { readonly do: "throw"; readonly play: Play }
  /** The tile hits the table; for one that was thrown, at the end of its flight. */
  | { readonly do: "strike"; readonly play: Play }
  /** Whatever is still drawn ends as it would have ended: every tile in its place. */
  | { readonly do: "clear" }
  /** Its moment has come: exactly once for each event, and in their order. `heard`: with its sound; what was missed has none. */
  | { readonly do: "cue"; readonly cue: "landed" | TableCue; readonly heard: boolean };

export interface SlamState<Play> {
  /** The tile that has not struck yet. */
  readonly coming: Coming<Play> | null;
  /** Until then what happens is not news. */
  readonly quietUntil: number;
}

interface Coming<Play> {
  readonly play: Play;
  readonly flight: number;
  readonly since: number;
  /** Null until the tile is in its place. */
  readonly strikeAt: number | null;
  /** What waits for the strike. */
  readonly held: readonly TableCue[];
}

interface Step<Play> {
  readonly state: SlamState<Play>;
  readonly commands: readonly SlamCommand<Play>[];
}

export const START: SlamState<never> = { coming: null, quietUntil: 0 };

/** The trick, the round's points and the winner wait for a strike no longer than the slowest one takes. */
export const HOLD_AT_MOST_MS = LONGEST_FLIGHT_MS;

const CLEAR = { do: "clear" } as const;

/** When a tick has something to do next: the strike, or the end of the wait for the tile. Null: nothing is awaited. */
export function dueAt({ coming }: SlamState<unknown>): number | null {
  return coming === null ? null : (coming.strikeAt ?? coming.since + HOLD_AT_MOST_MS);
}

export function conduct<Play>(state: SlamState<Play>, event: SlamEvent<Play>, now: number): Step<Play> {
  const heard = now >= state.quietUntil;
  const { coming } = state;
  switch (event.type) {
    case "play": {
      const commands = [CLEAR, ...landed(coming, heard)];
      if (!heard) return { state, commands: [...commands, { do: "cue", cue: "landed", heard }] };
      return { state: { ...state, coming: { play: event.play, flight: event.flight, since: now, strikeAt: null, held: [] } }, commands };
    }
    case "placed":
      return coming === null || coming.strikeAt !== null ? { state, commands: [] } : placed(state, coming, now);
    case "tick":
      return coming === null ? { state, commands: [] } : tick(state, coming, now);
    case "cut":
      return { state: { ...state, coming: null }, commands: [CLEAR, ...landed(coming, heard)] };
    case "away":
      return { state: { coming: null, quietUntil: Infinity }, commands: [CLEAR, ...landed(coming, false)] };
    case "back":
      return { state: { ...state, quietUntil: event.until }, commands: [] };
    case "deal":
      return { state: { ...state, coming: null }, commands: [CLEAR, ...landed(coming, heard), { do: "cue", cue: "deal", heard }] };
    default:
      if (coming !== null) return { state: { ...state, coming: { ...coming, held: [...coming.held, event.type] } }, commands: [] };
      return { state, commands: released(event.type, heard) };
  }
}

function placed<Play>(state: SlamState<Play>, coming: Coming<Play>, now: number): Step<Play> {
  if (coming.flight === 0) return struck(state, coming);
  const strikeAt = now + coming.flight;
  if (strikeAt > coming.since + HOLD_AT_MOST_MS) return { state: { ...state, coming: null }, commands: landed(coming, true) };
  return { state: { ...state, coming: { ...coming, strikeAt } }, commands: [{ do: "throw", play: coming.play }] };
}

function tick<Play>(state: SlamState<Play>, coming: Coming<Play>, now: number): Step<Play> {
  const due = dueAt(state);
  if (due === null || now < due) return { state, commands: [] };
  // A computer that slept wakes with the tile still in the air: its moment is gone.
  if (now - due > LATE_MS) return { state: { ...state, coming: null }, commands: [CLEAR, ...landed(coming, false)] };
  return coming.strikeAt === null ? { state: { ...state, coming: null }, commands: landed(coming, true) } : struck(state, coming);
}

function struck<Play>(state: SlamState<Play>, coming: Coming<Play>): Step<Play> {
  return { state: { ...state, coming: null }, commands: [{ do: "strike", play: coming.play }, ...landed(coming, true)] };
}

/** The tile lies in its place, and what waited for it goes on. */
function landed<Play>(coming: Coming<Play> | null, heard: boolean): readonly SlamCommand<Play>[] {
  if (coming === null) return [];
  return [{ do: "cue", cue: "landed", heard }, ...coming.held.flatMap((cue) => released<Play>(cue, heard))];
}

/** A window that opens has no effect going on behind it. */
function released<Play>(cue: TableCue, heard: boolean): readonly SlamCommand<Play>[] {
  return [...(cue === "trickEnd" ? [] : [CLEAR]), { do: "cue", cue, heard }];
}
