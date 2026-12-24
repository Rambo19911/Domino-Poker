"use client";

import { LEVELS, makeDeal, type Level } from "@domino-poker/core/pyramid";
import { readPyramidDeal, type PublicKey } from "@domino-poker/shared";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import type { OpenedPyramid } from "./api";
import { endOf, type Ended, type EndView, type Player } from "./endView";
import { forgetGame, savedGames, saveGame, tableFrom, type SavedGame } from "./saved";
import { newTable, step, view, type Action, type TableState } from "./table";
import { deliveryKey, type PyramidResults } from "./usePyramidDay";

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

const endedOf = ({ table, since, endedAt }: Game): Ended | null => (endedAt === null ? null : { parks: view(table).position.parks, timeMs: endedAt - since, undos: table.undos });

function useGame(begin: () => Game) {
  const [game, dispatch] = useReducer(change, undefined, begin);
  const { table, par, since, endedAt } = game;
  return {
    game,
    state: table,
    par,
    ended: endedOf(game),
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
  return { table, par: day.par, since, endedAt: isCleared(table) ? since + (saved?.result?.timeMs ?? now - since) : null };
}

/** What stays in this browser. A guest's clock is kept nowhere else. */
function toSave(game: Game, { day: { day }, player }: DayGame): SavedGame {
  const { moves, undos } = game.table;
  const ended = endedOf(game);
  return {
    day,
    moves,
    undos,
    ...(player === null ? { startedAt: game.since } : {}),
    ...(ended === null ? {} : { result: { parks: ended.parks, timeMs: ended.timeMs } })
  };
}

function whoPlays({ kind, player }: DayGame): Player {
  if (kind === "again") return "oneself";
  return player === null ? "guest" : "account";
}

/** What the table shows of a game and of its end. */
export interface PlayedGame {
  readonly state: TableState;
  readonly par: number;
  readonly clock: { readonly since: number } | { readonly ms: number };
  readonly act: (action: Action) => void;
  /** `null` until it is cleared. */
  readonly end: EndView | null;
}

/** The day's pyramid at the table: it goes on where this browser left it, every move is saved, and an account's result is sent. */
export function useDayGame(played: DayGame, serverNow: () => number, { deliveries, send }: PyramidResults): PlayedGame {
  const { game, state, par, ended, clock, act, start } = useGame(() => beginDay(played, serverNow));
  const { moves } = state;
  const account = played.kind === "day" ? played.player : null;
  const delivery = account === null ? undefined : deliveries[deliveryKey(account, played.day.day)];
  const latest = useRef(game);
  latest.current = game;
  useEffect(() => {
    if (played.kind !== "day") return;
    const saved = toSave(latest.current, played);
    saveGame(played.player, saved);
    if (account !== null && saved.result !== undefined) void send(account, saved);
  }, [played, account, moves, send]);

  // The full pyramid again, with the clock where it is.
  useEffect(() => {
    const { table, endedAt } = latest.current;
    if (delivery?.kind === "wrong" && endedAt !== null) start({ ...latest.current, table: newTable(table.deal, table.pockets), endedAt: null });
  }, [delivery, start]);

  const end = ended && endOf(whoPlays(played), par, ended, delivery);
  // Two clocks never agree to the second: once the server has told its time, that one stands.
  const isTold = delivery?.kind === "saved" && delivery.isOwn && end !== null;
  return { state, par, clock: isTold ? { ms: end.timeMs } : clock, act, end };
}

function practiceGame(level: Level): Game {
  const { deal, par } = makeDeal(crypto.randomUUID(), LEVELS[level]);
  return { table: newTable(deal, LEVELS[level]), par, since: Date.now(), endedAt: null };
}

/** Practice at the table: one pyramid after another, of any level. Nothing of it is kept. */
export function usePractice(first: Level): PlayedGame & { readonly level: Level; readonly onNew: (level: Level) => void } {
  const [level, setLevel] = useState(first);
  const { state, par, ended, clock, act, start } = useGame(() => practiceGame(first));
  const onNew = useCallback(
    (next: Level): void => {
      setLevel(next);
      start(practiceGame(next));
    },
    [start]
  );
  return { state, par, clock, act, end: ended && endOf("oneself", par, ended, undefined), level, onNew };
}
