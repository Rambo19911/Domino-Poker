"use client";

import { LEVELS, makeDeal, type Level } from "@domino-poker/core/pyramid";
import { readPyramidDeal, type PublicKey } from "@domino-poker/shared";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import type { OpenedPyramid } from "./api";
import { forgetGame, savedGames, saveGame, tableFrom, type SavedGame } from "./saved";
import { newTable, step, view, type Action, type TableState } from "./table";

export interface DayGame {
  /** `again`: the day has its result already. This one is for oneself, and nothing of it is kept. */
  readonly kind: "day" | "again";
  readonly day: OpenedPyramid;
  /** Whose game it is; `null`: a guest. */
  readonly player: PublicKey | null;
}

/** What is played at the pyramid's table. */
export type PyramidGame = DayGame | { readonly kind: "practice"; readonly level: Level };

/** The game of a day that was just opened. `account`: who is signed in here. */
export function dayGame(day: OpenedPyramid, account: PublicKey | null): DayGame {
  // An account always has a run now: without one its login has run out, and the server took it for a guest.
  if (day.run === null) return { kind: savedGames(null, day.day).today?.result === undefined ? "day" : "again", day, player: null };
  return { kind: day.run.status === "cleared" ? "again" : "day", day, player: account };
}

/** One pyramid at the table and how long it takes, by this device's clock. */
interface Game {
  readonly table: TableState;
  readonly par: number;
  readonly since: number;
  /** When it was cleared. */
  readonly endedAt: number | null;
}

type Change = { readonly action: Action; readonly at: number } | { readonly next: Game };

const isCleared = (table: TableState): boolean => view(table).position.status === "cleared";

function change(game: Game, now: Change): Game {
  if ("next" in now) return now.next;
  const table = step(game.table, now.action);
  return { ...game, table, endedAt: game.endedAt ?? (isCleared(table) ? now.at : null) };
}

function useGame(begin: () => Game) {
  const [game, dispatch] = useReducer(change, undefined, begin);
  const { table, par, since, endedAt } = game;
  return {
    game,
    state: table,
    par,
    clock: endedAt === null ? { since } : { ms: endedAt - since },
    /** The same function at every render. */
    act: useCallback((action: Action) => dispatch({ action, at: Date.now() }), []),
    start: useCallback((next: Game) => dispatch({ next }), [])
  };
}

function beginDay({ kind, day, player }: DayGame, serverNow: () => number): Game {
  const now = Date.now();
  const deal = readPyramidDeal(day.deal);
  const saved = kind === "again" ? null : savedGames(player, day.day).today;
  const table = tableFrom(deal, day.pockets, saved);
  // Moves that this deal does not allow are of no use, and would be in the way of the new ones.
  if (saved !== null && table.moves !== saved.moves) forgetGame(player, day.day);
  const since = day.run?.status === "open" ? now - (serverNow() - day.run.startedAt) : (saved?.startedAt ?? now);
  return { table, par: day.par, since, endedAt: isCleared(table) ? now : null };
}

/** What stays in this browser. A guest's clock and result are kept nowhere else. */
function toSave({ table, since, endedAt }: Game, { day: { day }, player }: DayGame): SavedGame {
  const game = { day, moves: table.moves, undos: table.undos };
  if (player !== null) return game;
  const result = endedAt === null ? {} : { result: { parks: view(table).position.parks, timeMs: endedAt - since } };
  return { ...game, startedAt: since, ...result };
}

/** The day's pyramid at the table: it goes on where this browser left it, and every move is saved. */
export function useDayGame(played: DayGame, serverNow: () => number) {
  const { game, state, par, clock, act } = useGame(() => beginDay(played, serverNow));
  const { moves } = state;
  const latest = useRef(game);
  latest.current = game;
  useEffect(() => {
    if (played.kind === "day") saveGame(played.player, toSave(latest.current, played));
  }, [played, moves]);
  return { state, par, clock, act };
}

function practiceGame(level: Level): Game {
  const { deal, par } = makeDeal(crypto.randomUUID(), LEVELS[level]);
  return { table: newTable(deal, LEVELS[level]), par, since: Date.now(), endedAt: null };
}

/** Practice at the table: one pyramid after another, of any level. Nothing of it is kept. */
export function usePractice(first: Level) {
  const [level, setLevel] = useState(first);
  const { state, par, clock, act, start } = useGame(() => practiceGame(first));
  const onNew = useCallback(
    (next: Level): void => {
      setLevel(next);
      start(practiceGame(next));
    },
    [start]
  );
  return { state, par, clock, act, level, onNew };
}
