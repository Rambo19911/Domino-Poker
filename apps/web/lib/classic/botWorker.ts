// The Classic bots think here, off the page's thread, so the table never waits for
// a move (the `hard` bot plays 64 rounds out per move). The page sends a `BotAsk`
// and gets back the move; see `botThinker.ts`.

/// <reference lib="webworker" />

import { botMove, type BotAsk } from "./botMove";

const ctx = self as unknown as DedicatedWorkerGlobalScope & { classicMovesAnswered: number };

/** How many moves this Worker has answered: the end-to-end test reads it to prove the moves come from here. */
ctx.classicMovesAnswered = 0;

ctx.onmessage = (event: MessageEvent<{ readonly id: number } & BotAsk>) => {
  const { id, ...ask } = event.data;
  try {
    const play = botMove(ask);
    ctx.classicMovesAnswered += 1;
    ctx.postMessage({ id, play });
  } catch (error) {
    ctx.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
