import { describe, expect, it } from "vitest";

import { update } from "../../src/index.js";

const { foldRelease, hasOnlyWholeBold, parseChangeNote, parseReleaseFile, writeReleaseFile } = update;

const FILE = "changes/unreleased/note.md";
const RELEASE = "release-notes/8.4.md";

const note = (body: string, head = "type: feature\naudience: players"): string => `---\n${head}\n---\n${body}`;
const release = (body: string, head = "version: 8.4\nbuilt: 2026-12-21"): string => `---\n${head}\n---\n${body}`;
const parsed = (body: string): readonly string[] => parseChangeNote(note(body), FILE).entries;

describe("a change note", () => {
  it("is a type, an audience and its text", () => {
    expect(parseChangeNote(note("Spectators can now chat at Weekly Cup tables.\n"), FILE)).toEqual({
      type: "feature",
      audience: "players",
      entries: ["Spectators can now chat at Weekly Cup tables."]
    });
    expect(parseChangeNote(note("Faster start.", "audience: internal\ntype: change"), FILE)).toEqual({
      type: "change",
      audience: "internal",
      entries: ["Faster start."]
    });
    expect(parseChangeNote(note("x", "type: fix\naudience: players"), FILE).type).toBe("fix");
  });

  it("may explain its fields with comments, as the example in changes/README.md does", () => {
    const text = note("x", "type: fix        # feature | fix | change\naudience: players    # players | internal");
    expect(parseChangeNote(text, FILE)).toMatchObject({ type: "fix", audience: "players" });
  });

  it("reads the same with Windows line ends and a byte order mark", () => {
    const text = note("One line\nand its end.\n\n- A bullet\n  and its end.\n");
    expect(parseChangeNote(`\uFEFF${text.replaceAll("\n", "\r\n")}`, FILE)).toEqual(parseChangeNote(text, FILE));
  });

  it("makes one entry of each paragraph and each bullet, however many lines it takes", () => {
    expect(parsed("\nA sentence\nthat goes on.\n\nAnother one.\n- First\n  still first\n- Second\nstill second\n")).toEqual([
      "A sentence that goes on.",
      "Another one.",
      "First still first",
      "Second still second"
    ]);
  });

  it("keeps bold, and keeps HTML as the plain text it is", () => {
    expect(parsed("**Weekly Cup**: now <b>with</b> <script>alert(1)</script> chat & more")).toEqual([
      "**Weekly Cup**: now <b>with</b> <script>alert(1)</script> chat & more"
    ]);
  });

  it.each([
    ["no frontmatter", "Just a sentence.", 1, /must begin with "---"/],
    ["an empty file", "", 1, /must begin with "---"/],
    ["frontmatter without its end", "---\ntype: fix\naudience: players\n", 1, /has no closing "---"/],
    ["a line that is no field", note("x", "type: fix\nplayers"), 3, /expected "key: value"/],
    ["an unknown field", note("x", "type: fix\naudience: players\nauthor: me"), 4, /unknown field "author"/],
    ["a field given twice", note("x", "type: fix\ntype: fix\naudience: players"), 3, /"type" is given twice/],
    ["a block without fields", "---\n---\nx", 2, /"type" is missing/],
    ["a missing field", note("x", "type: fix"), 3, /"audience" is missing/],
    ["an unknown type", note("x", "type: bug\naudience: players"), 2, /"type" must be feature, fix or change, not "bug"/],
    ["an unknown audience", note("x", "type: fix\naudience: all"), 3, /"audience" must be players or internal, not "all"/],
    ["no text", note("\n\n"), 4, /has no text/],
    ["a heading", note("Text.\n\n## New\n"), 7, /headings are not allowed/],
    ["an empty bullet", note("- \n"), 5, /empty bullet/],
    ["a nested bullet", note("- One\n  - Two\n"), 6, /lists cannot be nested/],
    ["another kind of bullet", note("* One\n"), 5, /start a bullet with "- "/],
    ["a numbered list", note("Text\n1. One\n"), 6, /start a bullet with "- "/],
    ["bold that does not end", note("Fine.\n\nThe **Weekly Cup is on.\n"), 7, /"\*\*" without its pair/],
    ["code", note("The `turnTimer` is longer.\n"), 5, /only \*\*bold\*\*/],
    ["a link", note("See [the page](https://example.com).\n"), 5, /only \*\*bold\*\*/]
  ])("refuses %s and names the file and the line", (_what, text, line, problem) => {
    expect(() => parseChangeNote(text, FILE)).toThrow(problem);
    expect(() => parseChangeNote(text, FILE)).toThrow(`${FILE}:${line}: `);
  });

  it("names the line an entry begins on, not the one it ends on", () => {
    expect(() => parsed("- One\n- The **cup\n  is on\n")).toThrow(`${FILE}:6: `);
  });
});

describe("bold", () => {
  it.each(["plain", "**a**", "x **a b** y **c**", "2 * 3"])("is whole in %j", (text) => {
    expect(hasOnlyWholeBold(text)).toBe(true);
  });
  it.each(["**", "****", "**a", "a** b", "**a** b **", "** **", "***a**"])("is broken in %j", (text) => {
    expect(hasOnlyWholeBold(text)).toBe(false);
  });
});

describe("a release's file", () => {
  const full = {
    version: "8.4",
    built: "2026-12-21",
    sections: { new: ["Chat at **cup** tables.", "Slots."], fixes: ["No player twice."], changes: ["20 seconds."] }
  };
  const text = `---
version: 8.4
built: 2026-12-21
---
## New
- Chat at **cup** tables.
- Slots.
## Fixes
- No player twice.
## Changes
- 20 seconds.
`;

  it("is written in one shape and read back the same", () => {
    expect(writeReleaseFile(full)).toBe(text);
    expect(parseReleaseFile(text, RELEASE)).toEqual(full);
    expect(parseReleaseFile(text.replaceAll("\n", "\r\n"), RELEASE)).toEqual(full);
  });

  it("leaves out sections without entries, and has none when players would notice nothing", () => {
    const quiet = { ...full, sections: { new: [], fixes: [], changes: [] } };
    expect(writeReleaseFile(quiet)).toBe("---\nversion: 8.4\nbuilt: 2026-12-21\n---\n");
    expect(parseReleaseFile(writeReleaseFile(quiet), RELEASE)).toEqual(quiet);
    expect(writeReleaseFile({ ...quiet, sections: { ...quiet.sections, fixes: ["One."] } })).toBe(
      "---\nversion: 8.4\nbuilt: 2026-12-21\n---\n## Fixes\n- One.\n"
    );
  });

  it("reads a bullet of several lines as one entry", () => {
    expect(parseReleaseFile(release("## Fixes\n\n- One\n  goes on\n\n- Two\n"), RELEASE).sections.fixes).toEqual([
      "One goes on",
      "Two"
    ]);
  });

  it.each([
    ["an unknown section", release("## New\n- a\n## Security\n- b\n"), 7, /unknown section "Security"; use New, Fixes, Changes/],
    ["a section given twice", release("## New\n- a\n## New\n- b\n"), 7, /section "New" is given twice/],
    ["another level of heading", release("# New\n- a\n"), 5, /unknown section/],
    ["a bullet outside a section", release("- a\n"), 5, /belongs under/],
    ["text that is no bullet", release("## New\nText\n"), 6, /start a bullet with "- "/],
    ["text after a bullet's end", release("## New\n- a\n\nText\n"), 8, /start a bullet with "- "/],
    ["a wrong version", release("", "version: 8.4.1\nbuilt: 2026-12-21"), 2, /"version" must be 8\.4, as the file's name says, not "8\.4\.1"/],
    ["another file's version", release("", "version: 8.5\nbuilt: 2026-12-21"), 2, /must be 8\.4/],
    ["a day that is no day", release("", "version: 8.4\nbuilt: 2026-02-30"), 3, /"built" must be a day like 2026-12-21, not "2026-02-30"/],
    ["a day in another shape", release("", "version: 8.4\nbuilt: 21.12.2026"), 3, /"built" must be a day/],
    ["no frontmatter", "## New\n- a\n", 1, /must begin with "---"/],
    ["broken bold", release("## New\n- **a\n"), 6, /"\*\*" without its pair/]
  ])("refuses %s and names the file and the line", (_what, broken, line, problem) => {
    expect(() => parseReleaseFile(broken, RELEASE)).toThrow(problem);
    expect(() => parseReleaseFile(broken, RELEASE)).toThrow(`${RELEASE}:${line}: `);
  });
});

describe("folding notes into a release", () => {
  const of = (type: "feature" | "fix" | "change", ...entries: string[]) => ({ type, audience: "players" as const, entries });

  it("puts each type in its section, in the notes' order", () => {
    expect(foldRelease({ version: "8.4", built: "2026-12-21" }, [of("fix", "f1"), of("feature", "n1", "n2"), of("change", "c1"), of("feature", "n3")])).toEqual({
      version: "8.4",
      built: "2026-12-21",
      sections: { new: ["n1", "n2", "n3"], fixes: ["f1"], changes: ["c1"] }
    });
  });

  it("adds to what the release has, never twice, and keeps its day: a fold can be repeated", () => {
    const first = foldRelease({ version: "8.4", built: "2026-12-21" }, [of("feature", "a"), of("feature", "b"), of("fix", "a")]);
    const start = { version: "8.4", built: "2026-12-22" };
    expect(foldRelease(start, [], first)).toEqual(first);
    expect(foldRelease(start, [of("feature", "b"), of("fix", "c")], first)).toEqual({
      ...first,
      sections: { new: ["a", "b"], fixes: ["a", "c"], changes: [] }
    });
  });
});
