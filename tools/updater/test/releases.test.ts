import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { DiskReleases, STATIC_DIRECTORY, STATIC_LIST } from "../src/releases.ts";

let root: string;
let releases: DiskReleases;

function file(path: string, text: string): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "releases-"));
  releases = new DiskReleases(root);
  file("releases/8.3/VERSION", "8.3\n");
  file("releases/8.4/VERSION", "8.4\n");
  file("releases/8.5.tmp/VERSION", "8.5\n");
});

it("knows finished releases only", () => {
  expect(releases.list().sort()).toEqual(["8.3", "8.4"]);
  expect(["8.3", "8.5", "9.9"].map((version) => releases.has(version))).toEqual([true, false, false]);
  file("releases/8.6/VERSION", "8.5\n");
  expect(releases.has("8.6")).toBe(false);
});

it("says when a release was built", () => {
  expect(releases.builtAt("8.4")).toBe(Math.round(statSync(join(root, "releases/8.4/VERSION")).mtimeMs));
});

it("deletes one release, and a missing one is no error", () => {
  releases.remove("8.3");
  releases.remove("8.3");
  expect(releases.list()).toEqual(["8.4"]);
});

describe("sharing the page files", () => {
  const at = (version: string, name: string) => join(root, "releases", version, STATIC_DIRECTORY, name);

  beforeEach(() => {
    file(`releases/8.3/${STATIC_DIRECTORY}/chunks/old.js`, "old");
    file(`releases/8.3/${STATIC_DIRECTORY}/chunks/both.js`, "both of 8.3");
    file(`releases/8.3/${STATIC_DIRECTORY}/chunks/older.js`, "from 8.2");
    file(`releases/8.3/${STATIC_LIST}`, "chunks/old.js\nchunks/both.js\n");
    file(`releases/8.4/${STATIC_DIRECTORY}/chunks/both.js`, "both of 8.4");
  });

  it("adds the old release's own files, overwrites nothing, and can be repeated", () => {
    releases.shareStatic("8.3", "8.4");
    releases.shareStatic("8.3", "8.4");
    expect(readFileSync(at("8.4", "chunks/old.js"), "utf8")).toBe("old");
    expect(readFileSync(at("8.4", "chunks/both.js"), "utf8")).toBe("both of 8.4");
    expect(existsSync(at("8.4", "chunks/older.js"))).toBe(false);
  });

  it("keeps them when the old release is deleted", () => {
    releases.shareStatic("8.3", "8.4");
    releases.remove("8.3");
    expect(readFileSync(at("8.4", "chunks/old.js"), "utf8")).toBe("old");
  });

  it("does nothing for a release without the list", () => {
    releases.shareStatic("8.4", "8.3");
    expect(existsSync(at("8.3", "chunks/both.js"))).toBe(true);
    expect(readFileSync(at("8.3", "chunks/both.js"), "utf8")).toBe("both of 8.3");
  });
});

it("knows no current release when there is no link", () => {
  expect(releases.current()).toBeNull();
});

// Windows lets only administrators make symbolic links; `npm run update:vps` proves it under Linux too.
describe.skipIf(process.platform === "win32")("the current link", () => {
  it("is flipped, also over a leftover of a killed flip", () => {
    releases.pointTo("8.3");
    expect(releases.current()).toBe("8.3");
    releases.pointTo("8.4");
    releases.pointTo("8.4");
    expect(readlinkSync(join(root, "current"))).toBe("releases/8.4");
    expect(lstatSync(join(root, "current")).isSymbolicLink()).toBe(true);
  });
});
