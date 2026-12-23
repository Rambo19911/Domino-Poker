import { profileChoiceSchema, publicProfileSchema, type OwnProfile, type ProfileChoice, type PublicKey, type PublicProfile } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";

/** The server's answers about players' cards (`/profile/*`), checked as they come in. */

/** `missing`: no account has this key. */
export type ProfileAnswer = { readonly kind: "ready"; readonly profile: PublicProfile } | { readonly kind: "missing" } | { readonly kind: "failed" };

/** What anyone may read of the player with this key. */
export async function fetchProfile(key: PublicKey): Promise<ProfileAnswer> {
  const answer = await requestJson<unknown>(`/profile/${key}`, jsonInit("GET"));
  if (!answer.ok) return { kind: answer.status === 404 ? "missing" : "failed" };
  const profile = publicProfileSchema.safeParse(answer.data);
  return profile.success ? { kind: "ready", profile: profile.data } : { kind: "failed" };
}

const ownProfileSchema = profileChoiceSchema.extend({ earned: publicProfileSchema.shape.trophies.unwrap().array() });

/** What the player who is signed in shows, and may show; `undefined`: it did not come. */
export async function fetchOwnProfile(token: string): Promise<OwnProfile | undefined> {
  return ownProfileIn(await requestJson<unknown>("/profile/me", jsonInit("GET", undefined, token)));
}

/** Replaces the whole choice; `undefined`: it was not saved. */
export async function saveProfileChoice(token: string, choice: ProfileChoice): Promise<OwnProfile | undefined> {
  return ownProfileIn(await requestJson<unknown>("/profile/me", jsonInit("PUT", choice, token)));
}

function ownProfileIn(answer: Awaited<ReturnType<typeof requestJson<unknown>>>): OwnProfile | undefined {
  return answer.ok ? ownProfileSchema.safeParse(answer.data).data : undefined;
}
