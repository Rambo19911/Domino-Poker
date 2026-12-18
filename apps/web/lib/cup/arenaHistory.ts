/**
 * The cup's arena and the browser's history. The arena is open exactly when
 * the address ends in `#cup`, so the system's Back closes it, a reload keeps
 * it, and a link can open it.
 *
 * Pure over the two browser objects it is given, so the rules are tests.
 */
export const ARENA_HASH = "#cup";

/** Marks the history entry this module added, so closing knows it may go back over it. */
const OWN_ENTRY = "cupArena";

type HistoryPort = Pick<History, "state" | "pushState" | "replaceState" | "back">;
type LocationPort = Pick<Location, "hash" | "pathname" | "search">;

export function arenaIsOpen(location: Pick<Location, "hash">): boolean {
  return location.hash === ARENA_HASH;
}

export function enterArena(history: HistoryPort, location: LocationPort): void {
  if (!arenaIsOpen(location)) {
    history.pushState({ [OWN_ENTRY]: true }, "", ARENA_HASH);
  }
}

/**
 * Closes by the arena's own control. An entry this module added is taken away
 * as Back would; an arena opened by its address has no entry to go back over,
 * so only the address is cleared.
 */
export function leaveArena(history: HistoryPort, location: LocationPort): void {
  if (!arenaIsOpen(location)) {
    return;
  }
  if (isOwnEntry(history.state)) {
    history.back();
  } else {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

function isOwnEntry(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[OWN_ENTRY] === true;
}
