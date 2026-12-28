import { FRIENDS_CONFIG, inviteCodeSchema, publicKeySchema, type PublicKey } from "@domino-poker/shared";
import { z } from "zod";

import { readLocalStorage, readSessionStorage, removeLocalStorage, writeLocalStorage } from "../safeStorage";

/**
 * By whose link somebody came to the game, as the browser keeps it. A guest has the friend's code for thirty days, the
 * latest alone. The first account that is made here takes it, as a claim that is due until the server has answered it:
 * a page that is closed on the way loses nothing, and whoever makes the next account here has no part in it.
 */

const linkSchema = z.object({
  code: inviteCodeSchema,
  at: z.number(),
  /** The window to create an account has come by itself for it: it does so once. */
  hasAsked: z.boolean()
});
export type KeptLink = z.infer<typeof linkSchema>;
const claimSchema = z.object({ code: inviteCodeSchema, at: z.number(), who: publicKeySchema });

const LINK_KEY = "domino-poker-friend-link";
const CLAIM_KEY = "domino-poker-friend-claim";
const LINK_MS = FRIENDS_CONFIG.inviteDays * 86_400_000;
/** The server hears it no longer than this. */
const CLAIM_MS = FRIENDS_CONFIG.claimHours * 3_600_000;

/** What the browser would not keep: the page does, for as long as it is open. */
const inPage = new Map<string, string>();

function keep(key: string, value: object): void {
  const text = JSON.stringify(value);
  if (writeLocalStorage(key, text)) inPage.delete(key);
  else inPage.set(key, text);
}

function forget(key: string): void {
  inPage.delete(key);
  removeLocalStorage(key);
}

function kept<T extends { readonly at: number }>(key: string, schema: z.ZodType<T>, lifeMs: number): T | null {
  const value = schema.safeParse(parsed(inPage.get(key) ?? readLocalStorage(key))).data;
  if (value === undefined) return null;
  const age = Date.now() - value.at;
  return age >= 0 && age < lifeMs ? value : null;
}

function parsed(text: string | null): unknown {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
}

export const keptLink = (): KeptLink | null => kept(LINK_KEY, linkSchema, LINK_MS);
export const forgetLink = (): void => forget(LINK_KEY);

/** Whether that is a code: anybody can write an address. The same link once more has its thirty days anew, and does not ask anew. */
export function keepLink(typed: string): boolean {
  const { data: code } = inviteCodeSchema.safeParse(typed.toUpperCase());
  if (code === undefined) return false;
  const before = keptLink();
  keep(LINK_KEY, { code, at: Date.now(), hasAsked: before?.code === code && before.hasAsked } satisfies KeptLink);
  return true;
}

export function noteAsked(): void {
  const link = keptLink();
  if (link !== null) keep(LINK_KEY, { ...link, hasAsked: true });
}

/** `who` is the account that was made here just now. */
export function giveLinkTo(who: PublicKey): void {
  const link = keptLink();
  if (link === null) return;
  keep(CLAIM_KEY, { code: link.code, at: Date.now(), who });
  forgetLink();
}

/** The code the account has still to claim; null: none. */
export function dueClaim(who: PublicKey): string | null {
  const claim = kept(CLAIM_KEY, claimSchema, CLAIM_MS);
  return claim !== null && claim.who === who ? claim.code : null;
}
/** The server has answered this account. By now the claim may be that of the next one. */
export function forgetClaim(who: PublicKey): void {
  if (dueClaim(who) !== null) forget(CLAIM_KEY);
}

/** Where the counter of visits notes how far this tab has come: every table of every game tells it (`useCountedGame`). */
const VISIT_KEY = "domino-poker-visit";
const visitSchema = z.object({ told: z.array(z.string()) });

/** Whether a game was played to its end in this tab. */
export const hasFinishedAGame = (): boolean => visitSchema.safeParse(parsed(readSessionStorage(VISIT_KEY))).data?.told.includes("finish") ?? false;
