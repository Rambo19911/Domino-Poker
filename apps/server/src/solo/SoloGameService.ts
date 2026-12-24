import { randomUUID } from "node:crypto";

import { readRecord } from "@domino-poker/core/classic";
import type { SoloGameFinished, SoloGameRecord, SoloGameRefusal, SoloGameSetup, SoloGameStarted } from "@domino-poker/shared";

import type { SoloGameStore } from "../storage/SoloGameStore.js";

/** The page waits 800 ms before a bot lays a tile, so a match that took less was not played on it. */
const FASTEST_BOT_PLAY_MS = 700;
const FASTEST_MATCH_MS = 10_000;

export type SoloGameFinish =
  | { readonly ok: true; readonly answer: SoloGameFinished }
  | { readonly ok: false; readonly refusal: SoloGameRefusal };

const refused = (refusal: SoloGameRefusal): SoloGameFinish => ({ ok: false, refusal });

export interface SoloGameServiceOptions {
  readonly store: SoloGameStore;
  readonly clock: () => number;
}

/** Matches against bots: the deals come from here, and a place counts only if the plays lead to it. */
export class SoloGameService {
  constructor(private readonly options: SoloGameServiceOptions) {}

  async start({ userId, rules, target, level }: SoloGameSetup & { readonly userId: string }): Promise<SoloGameStarted> {
    const { store, clock } = this.options;
    const made = { id: randomUUID(), seed: randomUUID() };
    await store.startSoloGame({ ...made, userId, rules, target, level }, clock());
    return made;
  }

  async finish({ userId, id, plays }: SoloGameRecord & { readonly userId: string }): Promise<SoloGameFinish> {
    const { store, clock } = this.options;
    const game = await store.findSoloGame(userId, id);
    if (game === undefined) {
      return refused("not_found");
    }
    if (game.finished !== undefined) {
      return { ok: true, answer: { place: game.finished.place } };
    }
    const match = readRecord({ rules: game.rules, seed: game.seed, target: game.target }, plays);
    if (!match.ok) {
      return refused("wrong_record");
    }
    const now = clock();
    if (now - game.startedAt < Math.max(FASTEST_MATCH_MS, match.botPlays * FASTEST_BOT_PLAY_MS)) {
      return refused("too_soon");
    }
    // The place as it is stored: the same finish may have come twice at once. A new start may have removed the game meanwhile.
    const stored = await store.finishSoloGame(userId, id, match.place, now);
    return stored?.finished === undefined ? refused("not_found") : { ok: true, answer: { place: stored.finished.place } };
  }
}
