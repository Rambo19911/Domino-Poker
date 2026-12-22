import type { update } from "@domino-poker/shared";

/** A release this server has run, or that came to the players inside a later one. */
export interface AppliedRelease {
  readonly version: string;
  readonly appliedAt: number;
  /** The version it came with, when it never ran by itself. */
  readonly appliedWith: string | null;
}

export interface ReleaseNoteTranslation {
  readonly version: string;
  readonly lang: string;
  /** Of the English text it was made from: another text makes it worthless. */
  readonly sourceHash: string;
  readonly sections: update.ReleaseSections;
}

/** The rows of the release notes (migration 0022). The notes themselves are files of the release. */
export interface ReleaseNotesStore {
  /** In no particular order. */
  listAppliedReleases(): Promise<readonly AppliedRelease[]>;
  /** All or none. A version that is already recorded keeps its first record. */
  recordAppliedReleases(releases: readonly AppliedRelease[]): Promise<void>;
  getReleaseNoteTranslations(lang: string, versions: readonly string[]): Promise<readonly ReleaseNoteTranslation[]>;
  /** Takes the place of an earlier translation of the same version and language. */
  putReleaseNoteTranslation(translation: ReleaseNoteTranslation): Promise<void>;
  /** The newest release whose notes the account has seen; `null` if none, or no such account. */
  getLastSeenRelease(userId: string): Promise<string | null>;
  /** Only ever forward: an older version changes nothing. */
  raiseLastSeenRelease(userId: string, version: string): Promise<void>;
}

export function isReleaseNotesStore(value: unknown): value is ReleaseNotesStore {
  return typeof value === "object" && value !== null && typeof (value as ReleaseNotesStore).listAppliedReleases === "function";
}
