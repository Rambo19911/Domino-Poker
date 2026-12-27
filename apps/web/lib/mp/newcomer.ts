"use client";

import { useCallback, useEffect, useState } from "react";

import { SP_REVIEWS_KEY } from "../review/spReviews";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import type { ClientView } from "./clientView";

/**
 * Whether this browser has never seen the game: no game was finished here, and its rules have not opened by themselves
 * yet. They do so once, for a player who comes to a table by its code.
 */

const KNOWN_KEY = "domino-poker-knows-rules";
/** The browser could not keep it (private browsing): the page does, so the rules do not open again at the next table. */
let isUnstored = false;

export function isNewcomer(): boolean {
  // The games against the computer finished here are kept for their review, those from before this note too.
  return !isUnstored && readLocalStorage(KNOWN_KEY) === null && readLocalStorage(SP_REVIEWS_KEY) === null;
}

/** An online game was finished here, or the rules have opened. */
export function noteRulesKnown(): void {
  if (!writeLocalStorage(KNOWN_KEY, "1")) isUnstored = true;
}

export interface RulesWindow {
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

/**
 * The window with the rules of the multiplayer lobby. For a newcomer it opens by itself as they sit down at the table
 * they came for (`isAtTable`), once. Nobody waits for who still reads: it gives way to the match, and is not there after it.
 */
export function useRulesWindow({ room, game }: Pick<ClientView, "room" | "game">, isAtTable: boolean, hasPlayed: boolean): RulesWindow {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  useEffect(() => {
    if (!isAtTable || hasPlayed || !isNewcomer()) return;
    noteRulesKnown();
    open();
  }, [isAtTable, hasPlayed, open]);
  const hasBegun = room !== undefined && room.status !== "WAITING";
  useEffect(() => {
    if (hasBegun) close();
  }, [hasBegun, close]);
  const isOver = game.snapshot?.phase === "gameEnd";
  useEffect(() => {
    if (isOver) noteRulesKnown();
  }, [isOver]);
  return { isOpen, open, close };
}
