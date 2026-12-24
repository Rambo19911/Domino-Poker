import { z } from "zod";

import { classicTargetSchema } from "./classic/protocol.js";

/**
 * A match against bots that the server can check: it gives the deals, the page sends every play
 * back, and the server plays the match over to find the place.
 */

/** The body of `POST /classic/solo/start`. */
export const startSoloGameSchema = z.object({
  /** All Fives is refused by a server that has its switch off. */
  rules: z.enum(["classic", "fives"]),
  target: classicTargetSchema,
  level: z.enum(["easy", "normal", "hard"])
});

export type SoloGameSetup = z.infer<typeof startSoloGameSchema>;

/** The answer to `POST /classic/solo/start`: the match's id and the seed of its deals. */
export const soloGameStartedSchema = z.object({ id: z.uuid(), seed: z.uuid() });

export type SoloGameStarted = z.infer<typeof soloGameStartedSchema>;

/** The body of `POST /classic/solo/finish`: the plays of all four seats as `playText` of the core writes them. */
export const finishSoloGameSchema = z.object({
  id: z.uuid(),
  /** Room for 1,000 plays; the longest match seen had 716. */
  plays: z.string().max(3_000)
});

export type SoloGameRecord = z.infer<typeof finishSoloGameSchema>;

/** The answer to `POST /classic/solo/finish`: the player's place. Sent again, the same one. */
export const soloGameFinishedSchema = z.object({ place: z.number().int().min(1).max(4) });

export type SoloGameFinished = z.infer<typeof soloGameFinishedSchema>;

/** Why a finish was refused, as `error` says it. */
export type SoloGameRefusal = "not_found" | "wrong_record" | "too_soon";
