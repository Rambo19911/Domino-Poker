import { update } from "@domino-poker/shared";

import type { ReleaseNotesStore } from "../storage/ReleaseNotesStore.js";
import { planAppliedReleases } from "./appliedReleases.js";
import type { NoteTranslations } from "./NoteTranslations.js";

const SOURCE_LANGUAGE = "en";

export interface ReleaseNotesOptions {
  readonly store: Pick<ReleaseNotesStore, "listAppliedReleases" | "recordAppliedReleases">;
  /** The notes this release carries. */
  readonly files: readonly update.ReleaseFile[];
  /** `undefined` when the release does not say its version: then nothing is recorded. */
  readonly current: string | undefined;
  /** `undefined` when translation is off. */
  readonly translations: Pick<NoteTranslations, "sectionsOf"> | undefined;
  readonly clock: () => number;
}

export interface NotesQuery {
  readonly lang: string;
  readonly before?: string | undefined;
  readonly limit: number;
}

interface Loaded {
  /** Every release players have had, with or without notes here. */
  readonly versions: ReadonlySet<string>;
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

  async page({ lang, before, limit }: NotesQuery): Promise<update.ReleaseNotesPage> {
    const { notes } = await this.load();
    const older = notes.filter((note) => before === undefined || update.compareVersions(note.version, before) < 0);
    const shown = older.slice(0, limit);
    const translated = lang === SOURCE_LANGUAGE ? undefined : await this.options.translations?.sectionsOf(shown, lang);
    return {
      lang: translated === undefined ? SOURCE_LANGUAGE : lang,
      notes: shown.map((note, index) => ({ ...note, sections: translated?.[index] ?? note.sections })),
      hasMore: older.length > limit
    };
  }

  /** Whether players have had this version. */
  async isApplied(version: string): Promise<boolean> {
    return (await this.load()).versions.has(version);
  }

  private async loadNow(): Promise<Loaded> {
    const { store, files, current, clock } = this.options;
    const recorded = await store.listAppliedReleases();
    const added = current === undefined ? [] : planAppliedReleases({ current, now: clock(), files, recorded });
    await store.recordAppliedReleases(added);
    const applied = new Map([...recorded, ...added].map((release) => [release.version, release]));
    const notes = files
      .flatMap(({ version, sections }) => {
        const release = applied.get(version);
        return release === undefined ? [] : [{ ...release, sections }];
      })
      .sort((a, b) => update.compareVersions(b.version, a.version));
    return { versions: new Set(applied.keys()), notes };
  }
}
