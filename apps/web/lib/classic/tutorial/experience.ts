import type { classic } from "@domino-poker/shared";

import type { StandingsRead } from "../standingsApi";
import type { Experience } from "./hints";

/**
 * Whether the one at the table has played Classic Domino before, as far as an
 * account tells: an account that has Classic games in its statistics is no
 * beginner on any device. A guest has nothing to ask. Pure.
 */

/** Who is at the table: an account with the token it is signed in by, a guest, or not known yet (the app is still signing the player in). */
export type TutorialPlayer = { readonly kind: "unknown" } | { readonly kind: "guest" } | { readonly kind: "account"; readonly id: string; readonly token: string | null };

/** Who is at the table, from the app's sign-in: not known while it is still signing the player in. */
export function tutorialPlayerOf(auth: {
  readonly status: "loading" | "anonymous" | "authenticated";
  readonly user: { readonly id: string } | null;
  readonly token: string | null;
}): TutorialPlayer {
  if (auth.status === "loading") return { kind: "unknown" };
  return auth.status === "authenticated" && auth.user !== null ? { kind: "account", id: auth.user.id, token: auth.token } : { kind: "guest" };
}

/** What an account's statistics said. */
export interface AccountAnswer {
  readonly of: string;
  readonly played: boolean;
}

/** How long the first hint waits for the account's statistics before it goes on without them. */
export const ASK_MS = 1_500;

/** Whether the statistics tell of a Classic game: one sat down to, a game left too. Statistics that did not come tell of none. */
export function playedBefore(read: StandingsRead<classic.ClassicStats>): boolean {
  return read.kind === "ready" && read.data.games > 0;
}

/**
 * What is known of the player now. Once `waited` (`ASK_MS`), a player whose
 * answer has not come is taken as new; an answer that comes later still counts.
 */
export function experienceOf(player: TutorialPlayer, answer: AccountAnswer | null, waited: boolean): Experience {
  if (player.kind === "guest") return "new";
  const known = player.kind === "account" && answer?.of === player.id ? answer : null;
  if (known !== null) return known.played ? "played" : "new";
  return waited ? "new" : "asking";
}
