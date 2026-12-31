import { RECENT_REVIEWS } from "@domino-poker/shared";
import { z } from "zod";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { REVIEW_ENGINE_VERSION, type Findings } from "./gameAnalysis";

/** What was found in the last games looked at to the end, so that opening one again takes no time. */
const STORAGE_KEY = "domino-poker-analyses";

/** More than are listed, for games of several accounts may be opened in one browser. */
const KEPT = 2 * RECENT_REVIEWS;

const keptSchema = z.object({
  /** Another one's is not read, and the game is looked at again. Until 10.3 a `version` stood here, that counted by itself. */
  engine: z.literal(REVIEW_ENGINE_VERSION),
  games: z.array(z.object({ matchId: z.string(), findings: z.object({ bids: z.array(z.looseObject({ round: z.number() })), moves: z.array(z.looseObject({ index: z.number() })) }) }))
});

interface KeptGame {
  readonly matchId: string;
  readonly findings: Findings;
}

export const keptAnalysis = (matchId: string): Findings | null => keptGames().find((game) => game.matchId === matchId)?.findings ?? null;

/** Keeps it before the earlier ones. A full storage keeps fewer of them, and none if there is no room for even this one. */
export function keepAnalysis(matchId: string, findings: Findings): void {
  const games = [{ matchId, findings }, ...keptGames().filter((game) => game.matchId !== matchId)].slice(0, KEPT);
  while (games.length > 0 && !writeLocalStorage(STORAGE_KEY, JSON.stringify({ engine: REVIEW_ENGINE_VERSION, games }))) games.pop();
}

function keptGames(): readonly KeptGame[] {
  try {
    const kept = keptSchema.safeParse(JSON.parse(readLocalStorage(STORAGE_KEY) ?? "null"));
    return kept.success ? (kept.data.games as unknown as readonly KeptGame[]) : [];
  } catch {
    return [];
  }
}
