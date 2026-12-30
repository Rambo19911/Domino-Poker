"use client";

import { createContext, useMemo, useState } from "react";

/**
 * The line of the chat whose film plays, by its number; `null`: none. One film plays at a time in the whole layer, the last one
 * that was asked for: while this one does, all that moves in the hall stands still, and what begins there ends it.
 */
export interface ChatFilm {
  readonly seq: number | null;
  readonly play: (seq: number | null) => void;
}

/** Where the chat is by itself nothing plays in it: that is a phone. */
export const ChatFilmContext = createContext<ChatFilm>({ seq: null, play: () => undefined });

/** `isHeld`: nobody can look at it now, or the hall has something greater to show. Then it is over. */
export function useChatFilm(isHeld: boolean): ChatFilm {
  const [seq, play] = useState<number | null>(null);
  if (isHeld && seq !== null) play(null);
  return useMemo(() => ({ seq, play }), [seq]);
}
