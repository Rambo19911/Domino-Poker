import { update } from "@domino-poker/shared";
import type { Locale } from "../i18n";
import { serverHttpBase } from "../mp/serverHttpBase";

/** The server answers within seconds, translation included; after this it is not going to. */
const GIVE_UP_MS = 15_000;

/** A page of the release notes, newest first: from the newest, or from before a version. `null`: no answer that makes sense. */
export async function fetchNews(lang: Locale, before?: string): Promise<update.ReleaseNotesPage | null> {
  const query = new URLSearchParams({ lang, ...(before === undefined ? {} : { before }) });
  const parsed = update.releaseNotesPageSchema.safeParse(await answerOf(`/update/notes?${query.toString()}`));
  return parsed.success ? parsed.data : null;
}

/** The last version the account has seen: `{ version: null }` when it has seen none, `null` when the server did not say. */
export async function fetchSeen(token: string): Promise<{ readonly version: string | null } | null> {
  const body = await answerOf("/update/seen", { headers: { authorization: `Bearer ${token}` } });
  const version = (body as { readonly version?: unknown } | null)?.version;
  if (version === null) return { version };
  const parsed = update.versionSchema.safeParse(version);
  return parsed.success ? { version: parsed.data } : null;
}

/** Keeps the version on the account; the server never lowers it. Lost without a word: the dot then comes back once. */
export async function sendSeen(token: string, version: string): Promise<void> {
  await answerOf("/update/seen", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ version })
  });
}

/** The JSON of a good answer; `undefined` for every other one, and for none. */
async function answerOf(path: string, init: RequestInit = {}): Promise<unknown> {
  try {
    const response = await fetch(`${serverHttpBase()}${path}`, { cache: "no-store", signal: AbortSignal.timeout(GIVE_UP_MS), ...init });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}
