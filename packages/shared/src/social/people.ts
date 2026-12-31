import { z } from "zod";

import { publicKeySchema } from "../avatarCatalog.js";
import { moment } from "./reading.js";

/** Somebody with an account, as others see them. `avatar`: as `publicAvatarKey` makes it. */
export const personSchema = z.object({ u: publicKeySchema, name: z.string(), avatar: z.string() });
export type Person = z.infer<typeof personSchema>;

/**
 * Where somebody sits. A private room is only that: neither its game nor its code is told. `join` is there
 * for a public room with a free seat. A game against bots in the browser is no place: the server does not see it.
 */
const placeSchema = z.union([
  z.object({
    kind: z.enum(["poker", "classic", "fives"]),
    state: z.literal("waiting"),
    taken: z.number().int().nonnegative(),
    seats: z.number().int().positive(),
    join: z.object({ roomId: z.string().min(1), fee: z.number().int().nonnegative() }).nullable().catch(null)
  }),
  z.object({ kind: z.enum(["poker", "classic", "fives"]), state: z.literal("playing") }),
  z.object({ kind: z.literal("private") }),
  z.object({ kind: z.literal("cup") }),
  /** Their own game of the day in the weekly league: nobody can sit down there. */
  z.object({ kind: z.literal("league") })
]);
export type Place = z.infer<typeof placeSchema>;

/** `friend`: false for who is only in the same team. */
const known = { u: publicKeySchema, friend: z.boolean() };

/** Somebody of the reader's circle, friends and team, as they are now. */
export const personStateSchema = z.discriminatedUnion("online", [
  /** `null`: at no table, or at a place this page does not know; either way they are online. */
  z.object({ ...known, online: z.literal(true), place: placeSchema.nullable().catch(null) }),
  /** The last visit is told of team mates only; `null` for everybody else. */
  z.object({ ...known, online: z.literal(false), seenAt: moment.nullable().catch(null) })
]);
export type PersonState = z.infer<typeof personStateSchema>;
