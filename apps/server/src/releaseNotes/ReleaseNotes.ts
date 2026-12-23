import { update } from "@domino-poker/shared";

import type { AppliedRelease, ReleaseNotesStore } from "../storage/ReleaseNotesStore.js";
import { isHourKnown, planAppliedReleases } from "./appliedReleases.js";
import type { NoteTranslations } from "./NoteTranslations.js";

const SOURCE_LANGUAGE = "en";
const NO_NOTES: update.ReleaseSections = { new: [], fixes: [], changes: [] };

export interface ReleaseNotesOptions {
  readonly store: Pick<ReleaseNotesStore, "listAppliedReleases" | "recordAppliedReleases">;
  /** The players' notes this release carries. */
  readonly files: readonly update.ReleaseFile[];
  /** The notes for the admin. Only `history` reads them. */
  readonly internal: readonly update.ReleaseFile[];
  /** `undefined` when the release does not say its version: then nothing is recorded. */
  readonly current: string | undefined;
  /** `undefined` when translation is off. */
  readonly translations: Pick<NoteTranslations, "sectionsOf"> | undefined;
  readonly clock: () => number;
}

export interface ReleasesQuery {
  readonly before?: string | undefined;
  readonly limit: number;
}

export interface NotesQuery extends ReleasesQuery {
  readonly lang: string;
  /** The notes of this version alone. */
  readonly version?: string | undefined;
}

/** A release as the admin sees it. No notes for somebody are three empty lists. */
export interface ReleaseHistoryEntry extends AppliedRelease {
  readonly players: update.ReleaseSections;
  readonly internal: update.ReleaseSections;
}

interface Loaded {
  /** Every release players have had, with or without notes here, newest first. */
  readonly releases: readonly AppliedRelease[];
  /** Newest first. */
  readonly notes: readonly update.ReleaseNote[];
}

/** The release notes as players read them: the files of the release, with the record of when each was applied. */
export class ReleaseNotes {
  private loaded: Promise<Loaded> | undefined;

  constructor(private readonly options: ReleaseNotesOptions) {}

  /**
   * Records the releases that are new and puts the notes together, once: they do
   * not change while the server runs. If the database fails, the next call tries again.
   */
  load(): Promise<Loaded> {
    this.loaded ??= this.loadNow().catch((error: unknown) => {
      this.loaded = undefined;
      throw error;
    });
    return this.loaded;
  }

  /** The versions that have notes, without the notes: as long as the history is, the list stays light. */
  async list(query: ReleasesQuery): Promise<update.ReleaseListPage> {
    const { shown, hasMore } = pageOf((await this.load()).notes, query);
    return { releases: shown.map(({ version, appliedAt }) => ({ version, appliedAt, hourKnown: isHourKnown(appliedAt) })), hasMore };
  }

  async page({ lang, version, ...query }: NotesQuery): Promise<update.ReleaseNotesPage> {
    const { notes } = await this.load();
    const { shown, hasMore } = pageOf(version === undefined ? notes : notes.filter((note) => note.version === version), query);
    const translated = lang === SOURCE_LANGUAGE ? undefined : await this.options.translations?.sectionsOf(shown, lang);
    return {
      lang: translated === undefined ? SOURCE_LANGUAGE : lang,
      notes: shown.map((note, index) => ({ ...note, sections: translated?.[index] ?? note.sections })),
      hasMore
    };
  }

  /** Whether players have had this version. */
  async isApplied(version: string): Promise<boolean> {
    return (await this.load()).releases.some((release) => release.version === version);
  }

  /** For the admin alone: it carries the internal notes. */
  async history(): Promise<readonly ReleaseHistoryEntry[]> {
    const { files, internal } = this.options;
    const { releases } = await this.load();
    return releases.map((release) => ({
      ...release,
      players: sectionsIn(files, release.version) ?? NO_NOTES,
      internal: sectionsIn(internal, release.version) ?? NO_NOTES
    }));
  }

  private async loadNow(): Promise<Loaded> {
    const { store, files, current, clock } = this.options;
    const recorded = await store.listAppliedReleases();
    const added = current === undefined ? [] : planAppliedReleases({ current, now: clock(), files, recorded });
    await store.recordAppliedReleases(added);
    const releases = [...recorded, ...added].sort((a, b) => update.compareVersions(b.version, a.version));
    const notes = releases.flatMap((release) => {
      const sections = sectionsIn(files, release.version);
      return sections === undefined ? [] : [{ ...release, sections }];
    });
    return { releases, notes };
  }
}

/** The newest `limit` of the notes, from before a version if one is given. */
function pageOf(notes: readonly update.ReleaseNote[], { before, limit }: ReleasesQuery): { readonly shown: readonly update.ReleaseNote[]; readonly hasMore: boolean } {
  const older = notes.filter((note) => before === undefined || update.compareVersions(note.version, before) < 0);
  return { shown: older.slice(0, limit), hasMore: older.length > limit };
}

function sectionsIn(files: readonly update.ReleaseFile[], version: string): update.ReleaseSections | undefined {
  return files.find((file) => file.version === version)?.sections;
}
