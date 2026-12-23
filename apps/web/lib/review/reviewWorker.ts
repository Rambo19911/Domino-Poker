// A finished game is looked over here, in a worker of its own: not on the page's thread, which has to
// stay free, nor in the bot's, which a game may need at the same time. See `reviewRun.ts`.

/// <reference lib="webworker" />

import type { MatchReview } from "@domino-poker/shared";

import { reviewMove } from "./reviewEngine";
import type { ReviewAsk } from "./reviewRun";

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = ({ data: { review, from } }: MessageEvent<ReviewAsk>) => lookFrom(review, from);

function lookFrom(review: MatchReview, index: number): void {
  if (index >= review.decisions.length) return;
  ctx.postMessage(reviewMove(review, index));
  // A browser lets a busy worker run on for two seconds after it is told to stop; between two moves it stops at once.
  setTimeout(lookFrom, 0, review, index + 1);
}
