import { COVERS, parseMove, replay, type Deal, type Pockets } from "@domino-poker/core/pyramid";
import type { PublicKey } from "@domino-poker/shared";
import { z } from "zod";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "../safeStorage";
import { newTable, type TableState } from "./table";

const savedSchema = z.object({
  /** The deal's day as the server names it, `20261224`. */
  day: z.string().regex(/^\d{8}$/),
  moves: z.array(z.string()).readonly(),
  undos: z.number().int().min(0),
  /** For a guest only, whose clock no server keeps. */
  startedAt: z.number().optional(),
  /** Once it is cleared. A guest's is kept nowhere else; an account's is shown until the server has answered. */
  result: z.object({ parks: z.number(), timeMs: z.number() }).readonly().optional()
}).readonly();

export type SavedGame = z.infer<typeof savedSchema>;

/** `null` is a guest. */
type Owner = PublicKey | null;

export interface SavedGames {
  readonly today: SavedGame | null;
  /**
   * An account's cleared games the server has not answered for, of any day; today's is among
   * them too. They stay until `forgetGame`.
   */
  readonly unsent: readonly SavedGame[];
}

const keyOf = (owner: Owner): string => `domino-poker:pyramid:${owner ?? "guest"}`;

/** A list, so that the first move of a new day does not write over a result that still waits. */
function read(owner: Owner): readonly SavedGame[] {
  try {
    return z.array(savedSchema).safeParse(JSON.parse(readLocalStorage(keyOf(owner)) ?? "null")).data ?? [];
  } catch {
    return [];
  }
}

function write(owner: Owner, games: readonly SavedGame[]): void {
  if (games.length === 0) {
    removeLocalStorage(keyOf(owner));
  } else {
    writeLocalStorage(keyOf(owner), JSON.stringify(games));
  }
}

/** By the moves alone, for another day's deal is not known here any more. */
function isCleared({ moves }: SavedGame): boolean {
  const taken = { alone: 1, pair: 2, park: 0 };
  return moves.map(parseMove).reduce((tiles, move) => tiles + (move ? taken[move.kind] : 0), 0) === COVERS.length;
}

const unsentIn = (owner: Owner, games: readonly SavedGame[]): readonly SavedGame[] => (owner === null ? [] : games.filter(isCleared));

/** As in `SavedGames`, when today is not known. */
export function unsentGames(owner: Owner): readonly SavedGame[] {
  return unsentIn(owner, read(owner));
}

/** What this browser holds for the player as a page opens. Throws away what has no use any more. */
export function savedGames(owner: Owner, today: string): SavedGames {
  const games = read(owner);
  const unsent = unsentIn(owner, games);
  write(owner, games.filter((game) => game.day === today || unsent.includes(game)));
  return { today: games.find((game) => game.day === today) ?? null, unsent };
}

/**
 * After every move. Another day's game is left alone: its table may be open in another tab. So may
 * this day's: once it is cleared in one, what is played in the other does not take the result away.
 */
export function saveGame(owner: Owner, game: SavedGame): void {
  const games = read(owner);
  if (games.some((one) => one.day === game.day && isCleared(one))) return;
  write(owner, [...games.filter(({ day }) => day !== game.day), game]);
}

/** Once the server has answered for that day. */
export function forgetGame(owner: Owner, day: string): void {
  write(owner, read(owner).filter((game) => game.day !== day));
}

/** The table as it was left; the full pyramid if nothing is saved, or if a saved move is not allowed. */
export function tableFrom(deal: Deal, pockets: Pockets, saved: SavedGame | null): TableState {
  const table = newTable(deal, pockets);
  if (saved === null || replay(deal, pockets, saved.moves).error !== null) {
    return table;
  }
  return { ...table, moves: saved.moves, undos: saved.undos };
}
