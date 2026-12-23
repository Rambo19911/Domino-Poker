import { update } from "@domino-poker/shared";
import type { Locale } from "../i18n";
import { serverHttpBase } from "../mp/serverHttpBase";
import type { ShownNote } from "./news";

/** The server answers within seconds, translation included; after this it is not going to. */
const GIVE_UP_MS = 15_000;

/** The newest release notes, whole: what the dot is told from. `null`: no answer that makes sense. */
export function fetchNews(lang: Locale): Promise<update.ReleaseNotesPage | null> {
  return notesOf({ lang });
}

/** The notes of one version; `null` when the server does not have them, or does not answer. */
export async function fetchNote(lang: Locale, version: string): Promise<ShownNote | null> {
  const page = await notesOf({ lang, version });
  const note = page?.notes.find((one) => one.version === version);
  return page === null || note === undefined ? null : { ...note, lang: page.lang };
}

async function notesOf(query: Readonly<Record<string, string>>): Promise<update.ReleaseNotesPage | null> {
  const parsed = update.releaseNotesPageSchema.safeParse(await answerOf(`/update/notes?${new URLSearchParams(query).toString()}`));
  return parsed.success ? parsed.data : null;
}

/** A page of the versions that have notes, without them, newest first: from the newest, or from before a version. */
export async function fetchReleases(before?: string): Promise<update.ReleaseListPage | null> {
  const parsed = update.releaseListPageSchema.safeParse(await answerOf(`/update/releases${before === undefined ? "" : `?before=${before}`}`));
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
