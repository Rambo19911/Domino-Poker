import { describe, expect, it } from "vitest";
import type { update } from "@domino-poker/shared";

import { boldParts, FIRST_LIST, isUnread, oldestOf, reduceNews, type NewsList } from "../../lib/update/news";

const NOTHING: update.ReleaseSections = { new: [], fixes: [], changes: [] };
const note = (version: string, sections: Partial<update.ReleaseSections> = { new: ["Something."] }): update.ReleaseNote => ({
  version,
  appliedAt: 1,
  appliedWith: null,
  sections: { ...NOTHING, ...sections }
});
const quiet = (version: string) => note(version, {});

describe("isUnread: the dot", () => {
  it("is there while a version with something for players is newer than the last one seen", () => {
    expect(isUnread([note("8.5"), note("8.4")], "8.4")).toBe(true);
    expect(isUnread([note("8.5"), note("8.4")], "8.5")).toBe(false);
    expect(isUnread([note("8.5")], "8.6")).toBe(false);
  });

  it("counts any of the three sections as something", () => {
    for (const section of ["new", "fixes", "changes"]) expect(isUnread([note("8.5", { [section]: ["x"] })], "8.4"), section).toBe(true);
  });

  it("is not there for a version players would not notice, but such a version hides no other", () => {
    expect(isUnread([quiet("8.5"), note("8.4")], "8.4")).toBe(false);
    expect(isUnread([quiet("8.6"), note("8.5"), note("8.4")], "8.4")).toBe(true);
  });

  it("orders versions by their numbers: 8.10 is after 8.9", () => {
    expect(isUnread([note("8.10")], "8.9")).toBe(true);
    expect(isUnread([note("8.9")], "8.10")).toBe(false);
  });

  it("is not there for a reader who has never been here, nor without notes", () => {
    expect(isUnread([note("8.5")], null)).toBe(false);
    expect(isUnread([], "8.4")).toBe(false);
  });
});

describe("reduceNews: the list, page by page", () => {
  const page = (versions: readonly string[], hasMore: boolean, lang = "lv") => ({ type: "page", page: { lang, hasMore, notes: versions.map((version) => note(version)) } }) as const;
  const versions = (list: NewsList) => list.notes.map((one) => one.version);

  it("begins by loading, from the newest", () => {
    expect(FIRST_LIST).toEqual({ status: "loading", notes: [], hasMore: false });
    expect(oldestOf(FIRST_LIST)).toBeUndefined();
  });

  it("puts older pages under the ones it has and asks for what is before the last", () => {
    const first = reduceNews(FIRST_LIST, page(["8.10", "8.9"], true));
    expect(first).toMatchObject({ status: "ready", hasMore: true });
    expect(oldestOf(first)).toBe("8.9");
    const asked = reduceNews(first, { type: "ask" });
    expect(asked).toEqual({ ...first, status: "loading" });
    const second = reduceNews(asked, page(["8.8", "8.7"], false));
    expect(second).toMatchObject({ status: "ready", hasMore: false });
    expect(versions(second)).toEqual(["8.10", "8.9", "8.8", "8.7"]);
  });

  it("takes a page that comes twice once", () => {
    const first = reduceNews(FIRST_LIST, page(["8.10", "8.9"], true));
    expect(versions(reduceNews(first, page(["8.10", "8.9"], true)))).toEqual(["8.10", "8.9"]);
  });

  it("keeps each note's own language: a later page may not be translated", () => {
    const both = reduceNews(reduceNews(FIRST_LIST, page(["8.5"], true, "lv")), page(["8.4"], false, "en"));
    expect(both.notes.map((one) => one.lang)).toEqual(["lv", "en"]);
  });

  it("keeps what it has when a page does not come", () => {
    const first = reduceNews(FIRST_LIST, page(["8.5"], true));
    expect(reduceNews(first, { type: "failed" })).toEqual({ ...first, status: "failed" });
  });
});

describe("boldParts", () => {
  it("tells the bold from the plain, and leaves nothing empty", () => {
    expect(boldParts("**What's new**: a new icon, **here**.")).toEqual([
      { text: "What's new", bold: true },
      { text: ": a new icon, ", bold: false },
      { text: "here", bold: true },
      { text: ".", bold: false }
    ]);
    expect(boldParts("Plain.")).toEqual([{ text: "Plain.", bold: false }]);
    expect(boldParts("**All**")).toEqual([{ text: "All", bold: true }]);
    expect(boldParts("")).toEqual([]);
  });

  it("leaves markup without a pair, and HTML, as the text it is", () => {
    expect(boldParts("2 ** 3")).toEqual([{ text: "2 ** 3", bold: false }]);
    expect(boldParts("<b>no</b>")).toEqual([{ text: "<b>no</b>", bold: false }]);
  });
});
