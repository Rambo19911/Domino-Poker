/**
 * The one reader and writer of release notes: `changes/unreleased/*.md`, which
 * whoever makes a change writes, and `release-notes/<version>.md`, which
 * `scripts/release-notes.ts` folds them into and the game server shows.
 *
 * Strict on purpose: what this file does not know is an error with the file and
 * the line, so a slip stops a deployment and never reaches a player. The text is
 * plain with `**bold**`; HTML in it is only text.
 *
 * Node runs the script without a build, so this file may import types only.
 */
import type { ReleaseSections } from "./index.js";

const NOTE_TYPES = ["feature", "fix", "change"] as const;
const NOTE_AUDIENCES = ["players", "internal"] as const;

export type ChangeNoteType = (typeof NOTE_TYPES)[number];
export type ChangeNoteAudience = (typeof NOTE_AUDIENCES)[number];

/** One file of `changes/unreleased/`. */
export interface ChangeNote {
  readonly type: ChangeNoteType;
  readonly audience: ChangeNoteAudience;
  /** One for each paragraph and each bullet. */
  readonly entries: readonly string[];
}

/** One file of `release-notes/`. */
export interface ReleaseFile {
  readonly version: string;
  /** The day it was built, `YYYY-MM-DD`. */
  readonly built: string;
  readonly sections: ReleaseSections;
}

/** The sections in the order they are written, with their headings. */
const SECTIONS = [
  { key: "new", title: "New", type: "feature" },
  { key: "fixes", title: "Fixes", type: "fix" },
  { key: "changes", title: "Changes", type: "change" }
] as const satisfies readonly { key: keyof ReleaseSections; title: string; type: ChangeNoteType }[];

export class ReleaseNotesError extends Error {
  constructor(file: string, line: number, problem: string) {
    super(`${file}:${line}: ${problem}`);
    this.name = "ReleaseNotesError";
  }
}

type Fail = (line: number, problem: string) => never;

interface Line {
  readonly no: number;
  readonly text: string;
}

export function parseChangeNote(text: string, file: string): ChangeNote {
  const fail = failIn(file);
  const { fields, endLine, body } = readFrontmatter(text, ["type", "audience"], fail);
  const type = oneOf(fields.type, NOTE_TYPES, '"type" must be feature, fix or change', fail);
  const audience = oneOf(fields.audience, NOTE_AUDIENCES, '"audience" must be players or internal', fail);
  const entries = readEntries(body, true, fail);
  if (entries.length === 0) {
    fail(endLine, "the note has no text");
  }
  return { type, audience, entries };
}

/** `file` ends in `<version>.md`: a release's file is named by its version. */
export function parseReleaseFile(text: string, file: string): ReleaseFile {
  const fail = failIn(file);
  const { fields, body } = readFrontmatter(text, ["version", "built"], fail);
  const expected = file.replace(/^.*[\\/]/u, "").replace(/\.md$/u, "");
  const version = oneOf(fields.version, [expected], `"version" must be ${expected}, as the file's name says`, fail);
  if (!isDay(fields.built.text)) {
    fail(fields.built.no, `"built" must be a day like 2026-12-21, not "${fields.built.text}"`);
  }
  return { version, built: fields.built.text, sections: readSections(body, fail) };
}

export function writeReleaseFile(release: ReleaseFile): string {
  const lines = ["---", `version: ${release.version}`, `built: ${release.built}`, "---"];
  for (const { key, title } of SECTIONS) {
    const entries = release.sections[key];
    if (entries.length > 0) {
      lines.push(`## ${title}`, ...entries.map((entry) => `- ${entry}`));
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Puts notes into a release. `earlier` is what the release's file already holds:
 * it stays, and an entry it has is not added again, so a fold that was cut short
 * or is run twice ends in the same file.
 */
export function foldRelease(
  release: { readonly version: string; readonly built: string },
  notes: readonly ChangeNote[],
  earlier?: ReleaseFile
): ReleaseFile {
  const sections: ReleaseSections = { new: [], fixes: [], changes: [] };
  for (const { key, type } of SECTIONS) {
    const added = notes.filter((note) => note.type === type).flatMap((note) => note.entries);
    sections[key] = [...new Set([...(earlier?.sections[key] ?? []), ...added])];
  }
  return { version: release.version, built: earlier?.built ?? release.built, sections };
}

/** Whether every `**` has its pair around some text, so that nothing of the markup is ever shown. */
export function hasOnlyWholeBold(text: string): boolean {
  const parts = text.split("**");
  const bold = parts.filter((_part, index) => index % 2 === 1);
  return parts.length % 2 === 1 && bold.every((part) => part !== "" && part === part.trim() && !part.includes("*"));
}

function failIn(file: string): Fail {
  return (line, problem) => {
    throw new ReleaseNotesError(file, line, problem);
  };
}

function oneOf<T extends string>(field: Line, allowed: readonly T[], rule: string, fail: Fail): T {
  return allowed.find((value) => value === field.text) ?? fail(field.no, `${rule}, not "${field.text}"`);
}

function isDay(value: string): boolean {
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(`${value}T`);
}

/** The fields between the two `---` lines, each exactly once, and the lines after them. */
function readFrontmatter<K extends string>(
  text: string,
  keys: readonly K[],
  fail: Fail
): { readonly fields: Record<K, Line>; readonly endLine: number; readonly body: readonly Line[] } {
  const lines = text
    .replace(/^\uFEFF/u, "")
    .split(/\r?\n/u)
    .map((line, index) => ({ no: index + 1, text: line.trimEnd() }));
  if (lines[0]?.text !== "---") {
    fail(1, 'the file must begin with "---" and its fields');
  }
  const end = lines.findIndex((line, index) => index > 0 && line.text === "---");
  if (end === -1) {
    fail(1, 'the block of fields has no closing "---"');
  }
  const fields: Partial<Record<K, Line>> = {};
  for (const line of lines.slice(1, end)) {
    const { key, value } = readField(line, keys, fail);
    if (fields[key] !== undefined) {
      fail(line.no, `"${key}" is given twice`);
    }
    fields[key] = { no: line.no, text: value };
  }
  for (const key of keys) {
    if (fields[key] === undefined) {
      fail(end + 1, `"${key}" is missing`);
    }
  }
  return { fields: fields as Record<K, Line>, endLine: end + 1, body: lines.slice(end + 1) };
}

function readField<K extends string>(line: Line, keys: readonly K[], fail: Fail): { readonly key: K; readonly value: string } {
  const [, name, value] = /^(\w+):\s*(.*)$/u.exec(line.text) ?? fail(line.no, 'expected "key: value"');
  const key = keys.find((known) => known === name) ?? fail(line.no, `unknown field "${name}"`);
  // The example every note is copied from explains its fields with comments.
  return { key, value: value!.replace(/\s+#.*$/u, "") };
}

function readSections(body: readonly Line[], fail: Fail): ReleaseSections {
  const sections: ReleaseSections = { new: [], fixes: [], changes: [] };
  const headings = body.filter((line) => /^#+\s/u.test(line.text));
  const preface = body.find((line) => line.text !== "");
  if (preface !== undefined && preface !== headings[0]) {
    fail(preface.no, `text belongs under ${SECTIONS.map(({ title }) => `"## ${title}"`).join(", ")}`);
  }
  const seen = new Set<string>();
  headings.forEach((heading, index) => {
    const section =
      SECTIONS.find(({ title }) => heading.text === `## ${title}`) ??
      fail(heading.no, `unknown section "${heading.text.replace(/^#+\s+/u, "")}"; use ${SECTIONS.map(({ title }) => title).join(", ")}, each as "## New"`);
    if (seen.has(section.key)) {
      fail(heading.no, `section "${section.title}" is given twice`);
    }
    seen.add(section.key);
    const next = headings[index + 1]?.no ?? Infinity;
    sections[section.key] = readEntries(body.filter((line) => line.no > heading.no && line.no < next), false, fail);
  });
  return sections;
}

/** What a line that is no text, bullet or blank line is, and why it is refused. */
const REFUSED_LINES: readonly { readonly pattern: RegExp; readonly problem: string }[] = [
  { pattern: /^\s*#{1,6}\s/u, problem: "headings are not allowed here" },
  { pattern: /^-$/u, problem: "an empty bullet" },
  { pattern: /^\s+-(\s|$)/u, problem: "lists cannot be nested" },
  { pattern: /^\s*([*+]|\d+[.)])(\s|$)/u, problem: 'start a bullet with "- "' }
];

/**
 * The entries of some lines. A bullet goes on over the lines after it until a
 * blank line or the next bullet; so does a paragraph, where those are allowed.
 */
function readEntries(lines: readonly Line[], paragraphs: boolean, fail: Fail): string[] {
  const entries: { no: number; text: string }[] = [];
  let open = false;
  for (const line of lines) {
    const refused = REFUSED_LINES.find(({ pattern }) => pattern.test(line.text));
    if (refused !== undefined) {
      fail(line.no, refused.problem);
    }
    const last = entries.at(-1);
    if (line.text === "") {
      open = false;
    } else if (open && last !== undefined && !line.text.startsWith("- ")) {
      last.text += ` ${line.text.trim()}`;
    } else {
      entries.push({ no: line.no, text: entryStart(line, paragraphs, fail) });
      open = true;
    }
  }
  return entries.map((entry) => checkedText(entry, fail));
}

function entryStart(line: Line, paragraphs: boolean, fail: Fail): string {
  if (line.text.startsWith("- ")) {
    return line.text.slice(2).trim();
  }
  return paragraphs ? line.text.trim() : fail(line.no, 'start a bullet with "- "');
}

function checkedText(entry: Line, fail: Fail): string {
  if (!hasOnlyWholeBold(entry.text)) {
    fail(entry.no, 'there is a "**" without its pair');
  }
  if (/`|\]\(/u.test(entry.text)) {
    fail(entry.no, "only **bold** may be used: no code and no links");
  }
  return entry.text;
}
