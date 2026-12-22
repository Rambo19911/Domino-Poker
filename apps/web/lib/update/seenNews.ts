import { update } from "@domino-poker/shared";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { isUnread } from "./news";
import { fetchNews, fetchSeen, sendSeen } from "./newsApi";

/** The last version whose notes were seen in this browser: all there is for a guest, a start for a new account. */
export const NEWS_SEEN_KEY = "domino-poker-news-seen";

/**
 * Whether the server has something the reader has not seen. `token`: the
 * account's; none for a guest.
 *
 * A reader who has never been here starts at the newest version, without a dot:
 * the past is not news to somebody who comes for the first time. The first dot
 * comes with the next version. (A browser that keeps nothing makes every visit
 * the first, so there is no dot that could never go away.)
 */
export async function lookForNews(token: string | undefined): Promise<boolean> {
  const [page, kept] = await Promise.all([fetchNews("en"), token === undefined ? { version: null } : fetchSeen(token)]);
  const newest = page?.notes[0]?.version;
  if (page === null || newest === undefined || kept === null) return false;
  const seen = kept.version ?? seenHere();
  if (kept.version === null) keepSeen(seen ?? newest, token);
  return isUnread(page.notes, seen);
}

/** Keeps the version as seen: in this browser, and on the account. Neither is ever lowered. */
export function keepSeen(version: string, token: string | undefined): void {
  const here = seenHere();
  if (here === null || update.compareVersions(version, here) > 0) writeLocalStorage(NEWS_SEEN_KEY, version);
  if (token !== undefined) void sendSeen(token, version);
}

function seenHere(): string | null {
  const parsed = update.versionSchema.safeParse(readLocalStorage(NEWS_SEEN_KEY));
  return parsed.success ? parsed.data : null;
}
