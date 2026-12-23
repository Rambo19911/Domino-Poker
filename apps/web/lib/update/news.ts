import { update } from "@domino-poker/shared";

/**
 * "What's new" as pure data: whether there is something the reader has not
 * seen, the list put together page by page, and the bold of a note's text.
 */

/** Whether a version newer than the last one seen has something for players. A reader who has seen none (`null`) is told of none. */
export function isUnread(notes: readonly update.ReleaseNote[], seen: string | null): boolean {
  return seen !== null && notes.some((note) => update.compareVersions(note.version, seen) > 0 && tellsPlayers(note.sections));
}

/** Whether a version changed anything a player would notice. */
export function tellsPlayers(sections: update.ReleaseSections): boolean {
  return [sections.new, sections.fixes, sections.changes].some((entries) => entries.length > 0);
}

/** A version's notes, and the language they are in: what the server could not translate is in English. */
export type ShownNote = update.ReleaseNote & { readonly lang: string };

export interface NewsList {
  /** Of the page asked for last; the versions that came before it stay. */
  readonly status: "loading" | "ready" | "failed";
  /** Newest first, without their notes: those come as a version is opened. */
  readonly releases: readonly update.ListedRelease[];
  readonly hasMore: boolean;
}

export type NewsEvent = { readonly type: "ask" } | { readonly type: "failed" } | { readonly type: "page"; readonly page: update.ReleaseListPage };

export const FIRST_LIST: NewsList = { status: "loading", releases: [], hasMore: false };

export function reduceNews(list: NewsList, event: NewsEvent): NewsList {
  if (event.type === "ask") return { ...list, status: "loading" };
  if (event.type === "failed") return { ...list, status: "failed" };
  const { releases, hasMore } = event.page;
  const oldest = oldestOf(list);
  // A page asked for twice comes twice; only what is older than the list goes under it.
  const older = releases.filter(({ version }) => oldest === undefined || update.compareVersions(version, oldest) < 0);
  return { status: "ready", releases: [...list.releases, ...older], hasMore };
}

/** The version the next page comes before; none for the first page. */
export function oldestOf(list: NewsList): string | undefined {
  return list.releases.at(-1)?.version;
}

export interface TextPart {
  readonly text: string;
  readonly bold: boolean;
}

/** A note's text cut at its `**bold**`; everything else in it, HTML too, is plain text. */
export function boldParts(text: string): readonly TextPart[] {
  return text
    .split(/\*\*(.+?)\*\*/u)
    .map((part, index) => ({ text: part, bold: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
