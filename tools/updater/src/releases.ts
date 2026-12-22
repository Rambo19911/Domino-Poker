import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { isVersion } from "./shapes.ts";

/** The built releases on the disk and the `current` link that says which one runs. */
export interface Releases {
  current(): string | null;
  pointTo(version: string): void;
  has(version: string): boolean;
  builtAt(version: string): number;
  list(): string[];
  remove(version: string): void;
  /** Makes the page files `from` was built with reachable in `to`: open pages still ask for them. */
  shareStatic(from: string, to: string): void;
}

/** Where a Next.js build keeps the files its pages load by name, and the list of a release's own ones. */
export const STATIC_DIRECTORY = "apps/web/.next/static";
export const STATIC_LIST = "apps/web/.next/own-static-files.txt";

export class DiskReleases implements Releases {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  current(): string | null {
    try {
      const version = basename(readlinkSync(join(this.root, "current")));
      return isVersion(version) ? version : null;
    } catch {
      return null;
    }
  }

  /** Atomic: at every moment `current` leads to the old release or to the new one. */
  pointTo(version: string): void {
    const temporary = join(this.root, "current.tmp");
    rmSync(temporary, { force: true });
    symlinkSync(`releases/${version}`, temporary);
    renameSync(temporary, join(this.root, "current"));
  }

  /** A release counts once it says its own version: `<v>.tmp` is one that is still being built. */
  has(version: string): boolean {
    try {
      return readFileSync(this.path(version, "VERSION"), "utf8").trim() === version;
    } catch {
      return false;
    }
  }

  builtAt(version: string): number {
    return Math.round(statSync(this.path(version, "VERSION")).mtimeMs);
  }

  list(): string[] {
    return readdirSync(join(this.root, "releases")).filter(isVersion);
  }

  remove(version: string): void {
    rmSync(this.path(version), { recursive: true, force: true });
  }

  /**
   * Only the release's own files, so that they live for one generation and do not pile up.
   * Hard links take no space and outlive the release they come from.
   */
  shareStatic(from: string, to: string): void {
    for (const file of this.ownStatic(from)) {
      const target = this.path(to, STATIC_DIRECTORY, file);
      if (!existsSync(target)) {
        mkdirSync(dirname(target), { recursive: true });
        linkSync(this.path(from, STATIC_DIRECTORY, file), target);
      }
    }
  }

  private ownStatic(version: string): string[] {
    try {
      return readFileSync(this.path(version, STATIC_LIST), "utf8").split("\n").filter(Boolean);
    } catch {
      return [];
    }
  }

  private path(version: string, ...parts: string[]): string {
    return join(this.root, "releases", version, ...parts);
  }
}
