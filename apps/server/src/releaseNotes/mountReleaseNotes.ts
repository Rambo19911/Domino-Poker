import { fileURLToPath } from "node:url";

import type { TextTranslator } from "../chat/ChatTranslationService.js";
import type { ApiHandler } from "../httpServer.js";
import { isReleaseNotesStore } from "../storage/ReleaseNotesStore.js";
import { NoteTranslations } from "./NoteTranslations.js";
import { readReleaseFiles, readReleaseVersion } from "./releaseFiles.js";
import { ReleaseNotes, type ReleaseHistoryEntry } from "./ReleaseNotes.js";
import { createReleaseNotesHandler, type ReleaseNotesRoutesOptions } from "./releaseNotesRoutes.js";

/** `src/releaseNotes/` and `dist/releaseNotes/` are equally deep in the release. */
const OWN_RELEASE_DIR = fileURLToPath(new URL("../../../../", import.meta.url));

export interface MountReleaseNotesOptions extends Omit<ReleaseNotesRoutesOptions, "notes" | "store" | "auth"> {
  readonly storage: unknown;
  readonly auth: ReleaseNotesRoutesOptions["auth"] | undefined;
  /** `undefined` when translation is off: every answer is in English. */
  readonly translator: TextTranslator | undefined;
  /** Where `VERSION` and `release-notes/` are; this server's own release if left out. */
  readonly releaseDir?: string;
  readonly log?: (line: string) => void;
  readonly answerWithinMs?: number;
  readonly callWithinMs?: number;
}

export interface ReleaseNotesModule {
  /** The public routes. */
  readonly handler: ApiHandler;
  /** Every release with its internal notes: for the admin's routes only. */
  readonly history: () => Promise<readonly ReleaseHistoryEntry[]>;
}

/**
 * The release notes of this server's own release, with their routes; `undefined`
 * where the storage has no accounts and no tables for them. Reading the files and
 * the record of releases starts here, and no failure in it stops the server.
 */
export function mountReleaseNotes(options: MountReleaseNotesOptions): ReleaseNotesModule | undefined {
  const { storage, auth, translator, clock, releaseDir = OWN_RELEASE_DIR, log = (line) => console.error(line) } = options;
  if (!isReleaseNotesStore(storage) || auth === undefined) {
    return undefined;
  }
  const { answerWithinMs = 3_000, callWithinMs = 15_000 } = options;
  const notes = new ReleaseNotes({
    store: storage,
    files: readReleaseFiles(releaseDir, "players", log),
    internal: readReleaseFiles(releaseDir, "internal", log),
    current: readReleaseVersion(releaseDir, log),
    translations: translator && new NoteTranslations({ store: storage, translator, clock, log, answerWithinMs, callWithinMs }),
    clock
  });
  notes.load().catch((error: unknown) => {
    log(`[release-notes] the releases were not recorded; the next request tries again: ${String(error)}`);
  });
  return { handler: createReleaseNotesHandler({ ...options, store: storage, auth, notes }), history: () => notes.history() };
}
