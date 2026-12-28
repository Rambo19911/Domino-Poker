import { z } from "zod";

import { publicKeySchema } from "../avatarCatalog.js";
import { personSchema } from "./people.js";
import { coins, lineNumber, moment } from "./reading.js";

/** Whom an event tells of. The name is the one of that day, and stays when the account is gone; the key does not. */
const named = z.object({ u: publicKeySchema.nullable(), name: z.string() });

const inChat = { seq: lineNumber, at: moment };
const event = { ...inChat, player: named };

const knownLine = z.discriminatedUnion("kind", [
  /** `null`: the account is gone. */
  z.object({ ...inChat, kind: z.literal("text"), author: personSchema.nullable(), text: z.string() }),
  z.object({ ...event, kind: z.literal("created") }),
  z.object({ ...event, kind: z.literal("joined") }),
  z.object({ ...event, kind: z.literal("left") }),
  z.object({ ...event, kind: z.literal("removed") }),
  /** `by`: who handed the team over; `null`: the game chose the next leader. */
  z.object({ ...event, kind: z.literal("leader"), by: named.nullable() }),
  /** What has become of the request is not told here: that changes, and a line does not. */
  z.object({ ...event, kind: z.literal("request"), requestId: z.string(), amount: coins, reason: z.string() }),
  /** From the bank to `player`. `by`: who gave; `null`: the leader took it. */
  z.object({ ...event, kind: z.literal("granted"), by: named.nullable(), amount: coins }),
  /** The leader gave everybody in the team the same. `amount`: what each of them got. */
  z.object({ ...inChat, kind: z.literal("gaveEach"), by: named, amount: coins }),
  /** `player`: who had asked. */
  z.object({ ...event, kind: z.literal("declined"), requestId: z.string(), amount: coins }),
  z.object({ ...event, kind: z.literal("deposit"), amount: coins }),
  z.object({ ...event, kind: z.literal("invested"), amount: coins }),
  z.object({ ...inChat, kind: z.literal("level"), level: z.number().int().positive() }),
  z.object({ ...event, kind: z.literal("disband"), closesAt: moment }),
  /** The team is not disbanded after all. `saved`: by a member; else the leader took it back. */
  z.object({ ...event, kind: z.literal("kept"), saved: z.boolean() }),
  /** The house changed the name, the tag or the crest. */
  z.object({ ...inChat, kind: z.literal("renamed") })
]);

/** A line of a later release. Nothing is drawn for it, but it has its number: what is unread is counted by the numbers. */
const laterLine = z.object({ ...inChat, kind: z.string() }).transform(({ seq, at }) => ({ seq, at, kind: "unknown" as const }));

/** One row of the team's chat, said or an event. An event says what happened in numbers, and each page words it in its own language. */
export const teamLineSchema = z.union([knownLine, laterLine]);
export type TeamLine = z.infer<typeof teamLineSchema>;
export type TeamLineKind = TeamLine["kind"];
