import { RECENT_REVIEWS } from "@domino-poker/shared";
import { z } from "zod";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { REVIEW_ENGINE_VERSION, type Findings } from "./gameAnalysis";

/** What was found in the last games looked at to the end, so that opening one again takes no time. */
const STORAGE_KEY = "domino-poker-analyses";

/** More than are listed, for games of several accounts may be opened in one browser. */
const KEPT = 2 * RECENT_REVIEWS;

/** Another engine's is not read, and the game is looked at again. */
const engineSchema = z.literal(REVIEW_ENGINE_VERSION);
/** Of another form only where something else is written: the rest is the engine's own, and is taken as it is. */
const findingsSchema = z
  .object({ bids: z.array(z.looseObject({ round: z.number() })), moves: z.array(z.looseObject({ index: z.number() })) })
  .transform((found) => found as unknown as Findings);

/** Until 10.3 a `version` stood here in place of `engine`, that counted by itself. */
const keptSchema = z.object({ engine: engineSchema, games: z.array(z.object({ matchId: z.string(), findings: findingsSchema })) });
/** `GET /review/<match>/findings` */
const serversSchema = z.object({ engine: engineSchema, findings: findingsSchema });

interface KeptGame {
  readonly matchId: string;
  readonly findings: Findings;
}

/** What the server found, for as long as the page is open: the browser's storage may take nothing. */
const ofServer = new Map<string, Findings>();

/** The server's goes before the browser's own: that is the one the ranking counts. */
export const keptAnalysis = (matchId: string): Findings | null => ofServer.get(matchId) ?? keptGames().find((game) => game.matchId === matchId)?.findings ?? null;

/** Keeps it before the earlier ones. A full storage keeps fewer of them, and none if there is no room for even this one. */
export function keepAnalysis(matchId: string, findings: Findings): void {
  const games = [{ matchId, findings }, ...keptGames().filter((game) => game.matchId !== matchId)].slice(0, KEPT);
  while (games.length > 0 && !writeLocalStorage(STORAGE_KEY, JSON.stringify({ engine: REVIEW_ENGINE_VERSION, games }))) games.pop();
}

/** Keeps what the server says of a game, if this page can read it. */
export function keepServersAnalysis(matchId: string, answer: unknown): void {
  const found = serversSchema.safeParse(answer);
  if (!found.success) return;
  ofServer.set(matchId, found.data.findings);
  keepAnalysis(matchId, found.data.findings);
}

function keptGames(): readonly KeptGame[] {
  try {
    const kept = keptSchema.safeParse(JSON.parse(readLocalStorage(STORAGE_KEY) ?? "null"));
    return kept.success ? kept.data.games : [];
  } catch {
    return [];
  }
}
