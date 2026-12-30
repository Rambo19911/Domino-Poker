"use client";

import { useState } from "react";

import type { TableEmblem } from "./tableEmblem";

interface Held {
  readonly emblem: TableEmblem;
  readonly match: string;
}

/**
 * The emblem of a table during its matches (`match`: the one that is played now, null between two). An emblem goes with its
 * host, but a crest that once stands there stays until the match is over, whoever leaves, becomes the host or changes their
 * team: it never jumps to another.
 */
export function useSteadyEmblem(emblem: TableEmblem, match: string | null): TableEmblem {
  const [held, setHeld] = useState<Held | null>(null);
  if (held !== null && held.match === match) return held.emblem;
  // While the table is drawn, not after it: another crest must not be seen for one picture.
  const next = match === null || emblem.crest === undefined ? null : { emblem, match };
  if (next !== null || held !== null) setHeld(next);
  return emblem;
}
