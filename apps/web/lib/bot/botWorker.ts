// Web Worker, kas hostē apmācīto botu (ISMCTS) ĀRPUS galvenā pavediena. Gan solīšanas Monte Carlo
// (chooseInclusionBid), gan gājienu meklēšana (IsmctsSearcher) ir CPU-smaga un sinhrona; palaižot to
// šeit, galvenais pavediens (UI) nekad nebloķējas. `botBridge.ts` (galvenais pavediens) būvē vieglo
// `PlayerView`, atsūta to šurp, un saņem atpakaļ tikai solījumu/gājienu.
//
// SVARĪGI: tikai ŠIS fails importē smago `@domino-poker/ai` pakotni (arī caur `@domino-poker/analyst/bots`)
// → tā nonāk tikai worker bundle-ā, nevis galvenajā lobby/spēles chunk-ā.

/// <reference lib="webworker" />

import { adviseMove, type RevealedTile } from "@domino-poker/ai";
import { decideAsBot, type Hunt } from "@domino-poker/analyst/bots";
import { mulberry32, type Move, type PlayerView } from "@domino-poker/engine";

import type { BotDifficulty } from "./difficulty";

/** What a bot of that level bids or plays; a boss hunts somebody. */
type ChoiceRequest = { readonly kind: "choice"; readonly view: PlayerView; readonly level: BotDifficulty; readonly hunt?: Hunt };

/** What The Sage advises the player at `view.seat`. */
type AdviceRequest = {
  readonly kind: "advice";
  readonly view: PlayerView;
  readonly moveIterations: number;
  readonly seed: number;
  readonly revealed: readonly RevealedTile[];
};

export type BotRequest = ChoiceRequest | AdviceRequest;
export type BotAnswer = { readonly bid?: number; readonly move?: Move; readonly error?: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = ({ data: { id, ...request } }: MessageEvent<BotRequest & { readonly id: number }>) => {
  let answer: BotAnswer;
  try {
    answer = answerTo(request);
  } catch (error) {
    answer = { error: String(error) };
  }
  ctx.postMessage({ id, ...answer });
};

function answerTo(request: BotRequest): BotAnswer {
  if (request.kind === "choice") return decideAsBot(request.view, request.level, request.hunt);
  const { view, seed, moveIterations: iterations, revealed } = request;
  return { move: adviseMove(view, mulberry32(seed), { iterations, revealed }) };
}
