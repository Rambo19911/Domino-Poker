// A finished game is looked over here, in workers of its own: not on the page's thread, which has to
// stay free, nor in the bot's, which a game may need at the same time. See `reviewRun.ts`.

/// <reference lib="webworker" />

import { judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import type { MatchReview } from "@domino-poker/shared";

import type { ReviewAnswer, ReviewAsk } from "./reviewRun";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let review: MatchReview;

ctx.onmessage = ({ data }: MessageEvent<ReviewAsk>) => {
  if ("review" in data) review = data.review;
  else ctx.postMessage(answer(data));
};

const answer = (task: Exclude<ReviewAsk, { review: MatchReview }>): ReviewAnswer =>
  task.kind === "bid" ? { kind: "bid", found: judgeBid(review, task.round, task.depth) } : { kind: "move", found: judgeMove(review, task.index, task.depth) };
