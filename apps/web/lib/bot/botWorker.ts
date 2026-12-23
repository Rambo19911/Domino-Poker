// Web Worker, kas hostē apmācīto botu (ISMCTS) ĀRPUS galvenā pavediena. Gan solīšanas Monte Carlo
// (chooseInclusionBid), gan gājienu meklēšana (IsmctsSearcher) ir CPU-smaga un sinhrona; palaižot to
// šeit, galvenais pavediens (UI) nekad nebloķējas. `botBridge.ts` (galvenais pavediens) būvē vieglo
// `PlayerView`, atsūta to šurp, un saņem atpakaļ tikai solījumu/gājienu.
//
// SVARĪGI: tikai ŠIS fails importē smago `@domino-poker/ai` pakotni → tā nonāk tikai worker bundle-ā,
// nevis galvenajā lobby/spēles chunk-ā.

/// <reference lib="webworker" />

import { mulberry32 } from "@domino-poker/engine";
import type { Move, PlayerView, Seat } from "@domino-poker/engine";
import { adviseMove, chooseInclusionBid, createBehaviorReward, IsmctsSearcher } from "@domino-poker/ai";
import type { BotObjective, RevealedTile, SeatBehavior } from "@domino-poker/ai";

type BidRequest = {
  readonly id: number;
  readonly kind: "bid";
  readonly view: PlayerView;
  readonly bidSamples: number;
  readonly seed: number;
};

type MoveRequest = {
  readonly id: number;
  readonly kind: "move";
  readonly view: PlayerView;
  readonly moveIterations: number;
  readonly seed: number;
  /**
   * Opcionāla uz cilvēku vērsta uzvedība (sk. `docs/bot-behaviors.md`). Kad padota, būvē
   * `RewardFn`, kas pārraksta `rewardKind` TIKAI šī bota sēdvietai. Kad NAV (parasta
   * spēle) → `inclusion`. `botSeat` = `view.seat` (nav jāsūta).
   */
  readonly behavior?: {
    readonly objective: BotObjective;
    readonly targetSeat: Seat;
    readonly weight?: number;
  };
};

/** What The Sage advises the player at `view.seat`. */
type AdviceRequest = {
  readonly id: number;
  readonly kind: "advice";
  readonly view: PlayerView;
  readonly moveIterations: number;
  readonly seed: number;
  /** By the seat: who hunts the player. */
  readonly behaviors: readonly SeatBehavior[];
  readonly revealed: readonly RevealedTile[];
};

type WorkerRequest = BidRequest | MoveRequest | AdviceRequest;

// ISMCTS iterē pa blokiem; off-thread nav jāatdod vadība UI, tāpēc bloks ir tikai cilpas granularitāte.
const MOVE_CHUNK = 64;

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (request.kind === "bid") {
      const bid = chooseInclusionBid(request.view, mulberry32(request.seed), {
        samples: request.bidSamples
      }).bid;
      ctx.postMessage({ id: request.id, bid });
      return;
    }

    if (request.kind === "advice") {
      const { view, moveIterations: iterations, behaviors, revealed } = request;
      ctx.postMessage({ id: request.id, move: adviseMove(view, mulberry32(request.seed), { iterations, behaviors, revealed }) });
      return;
    }

    // Uz cilvēku vērsta uzvedība (ja padota) būvē RewardFn, kas pārraksta `rewardKind` tikai šī
    // bota sēdvietai. Bez tās → `inclusion` kā šobrīd. `weight` padod tikai, ja definēts.
    const behavior = request.behavior;
    const searcher = new IsmctsSearcher(mulberry32(request.seed), {
      rewardKind: "inclusion",
      ...(behavior === undefined
        ? {}
        : {
            reward: createBehaviorReward({
              objective: behavior.objective,
              botSeat: request.view.seat,
              targetSeat: behavior.targetSeat,
              ...(behavior.weight === undefined ? {} : { weight: behavior.weight })
            })
          })
    });
    searcher.sync(request.view);
    // Fiksēts iterāciju budžets (NE pulksteņa) → reproducējams spēks neatkarīgi no ierīces. Cilpa
    // vienmēr beidzas; off-thread tā nevar iesaldēt UI, tāpēc nav vajadzīgi pulksteņa griesti.
    let iterations = 0;
    while (iterations < request.moveIterations) {
      searcher.iterate(MOVE_CHUNK);
      iterations += MOVE_CHUNK;
    }
    const move: Move = searcher.bestMove();
    ctx.postMessage({ id: request.id, move });
  } catch (error) {
    ctx.postMessage({ id: request.id, error: String(error) });
  }
};
