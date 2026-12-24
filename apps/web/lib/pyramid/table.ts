import { COVERS, moveText, replay, type Deal, type Move, type Pockets, type Position, type PyramidPosition } from "@domino-poker/core/pyramid";

/** One pyramid being played. Everything that is seen follows from it by `view`. */
export interface TableState {
  readonly deal: Deal;
  readonly pockets: Pockets;
  /** As text, the way they are kept and sent. */
  readonly moves: readonly string[];
  readonly undos: number;
  readonly picked: Position | null;
  /** What the last action did, when it was more than picking or letting go. */
  readonly last: Last | null;
}

type Last = Move | { readonly kind: "undo" } | { readonly kind: "covered"; readonly at: Position };

export type Action =
  | { readonly kind: "touch"; readonly at: Position }
  /** Any empty pocket: a tile always goes into the first one. */
  | { readonly kind: "pocket" }
  | { readonly kind: "undo" }
  | { readonly kind: "startOver" }
  | { readonly kind: "unpick" };

/** What is heard and what moves. Starting over is an `undo` too. */
export type Happening = Move | { readonly kind: "undo" | "stuck" | "cleared" };

export interface TableView {
  readonly position: PyramidPosition;
  readonly picked: Position | null;
  /** What can go with the picked tile now. */
  readonly partners: readonly Position[];
  /** The pocket the picked tile would go into, from the left; `null` if it can not be parked. */
  readonly ready: number | null;
  /** The covered tile that was just touched, and the tiles that lie on it. */
  readonly covered: { readonly at: Position; readonly by: readonly Position[] } | null;
  /** By the last action, in order: a move can also be the one that ends in a dead end or clears all. */
  readonly happened: readonly Happening[];
}

export function newTable(deal: Deal, pockets: Pockets): TableState {
  return { deal, pockets, moves: [], undos: 0, picked: null, last: null };
}

function positionOf({ deal, pockets, moves }: TableState): PyramidPosition {
  return replay(deal, pockets, moves).position;
}

function usableIn({ free, slots }: PyramidPosition): Position[] {
  return [...free, ...slots.filter((at) => at !== null)];
}

/** The table after a move, or `null` if the rules do not allow it. */
function play(state: TableState, move: Move): TableState | null {
  const moves = [...state.moves, moveText(move)];
  return replay(state.deal, state.pockets, moves).error === null ? { ...state, moves, picked: null, last: move } : null;
}

function pick(state: TableState, picked: Position | null): TableState {
  return { ...state, picked, last: null };
}

function touchUsable(state: TableState, at: Position): TableState {
  const { picked } = state;
  if (at === picked) {
    return pick(state, null);
  }
  return (
    play(state, { kind: "alone", at }) ??
    (picked === null ? null : play(state, { kind: "pair", at: picked, with: at })) ??
    pick(state, at)
  );
}

function touch(state: TableState, at: Position): TableState {
  const position = positionOf(state);
  if (usableIn(position).includes(at)) {
    return touchUsable(state, at);
  }
  return position.left.includes(at) ? { ...state, last: { kind: "covered", at } } : state;
}

function park(state: TableState): TableState {
  return (state.picked === null ? null : play(state, { kind: "park", at: state.picked })) ?? state;
}

/** Goes back to `moves`, as one undo. A cleared pyramid is a finished game: nothing is taken back from it. */
function backTo(state: TableState, moves: readonly string[]): TableState {
  if (state.moves.length === 0 || positionOf(state).status === "cleared") {
    return state;
  }
  return { ...state, moves, undos: state.undos + 1, picked: null, last: { kind: "undo" } };
}

/** The table after one action; the very same state if the action does nothing. */
export function step(state: TableState, action: Action): TableState {
  switch (action.kind) {
    case "touch":
      return touch(state, action.at);
    case "pocket":
      return park(state);
    case "undo":
      return backTo(state, state.moves.slice(0, -1));
    case "startOver":
      return backTo(state, []);
    case "unpick":
      return state.picked === null ? state : pick(state, null);
  }
}

function partnersOf(state: TableState, position: PyramidPosition): Position[] {
  const { picked } = state;
  return picked === null
    ? []
    : usableIn(position).filter((other) => play(state, { kind: "pair", at: picked, with: other }) !== null);
}

function coveredIn(position: PyramidPosition, last: Last | null): TableView["covered"] {
  return last?.kind === "covered"
    ? { at: last.at, by: COVERS[last.at]!.filter((above) => position.left.includes(above)) }
    : null;
}

function happenedIn({ status }: PyramidPosition, last: Last | null): Happening[] {
  if (last === null || last.kind === "covered") {
    return [];
  }
  return status === "playing" ? [last] : [last, { kind: status }];
}

/** What the table shows. */
export function view(state: TableState): TableView {
  const position = positionOf(state);
  return {
    position,
    picked: state.picked,
    partners: partnersOf(state, position),
    ready: park(state) === state ? null : position.slots.indexOf(null),
    covered: coveredIn(position, state.last),
    happened: happenedIn(position, state.last)
  };
}
