import { createHash } from "node:crypto";

import type { update } from "@domino-poker/shared";

import { ChatTranslationService, type TextTranslator } from "../chat/ChatTranslationService.js";
import type { ReleaseNotesStore } from "../storage/ReleaseNotesStore.js";
import { fromTranslatedHtml, namesIn, toTranslatableHtml } from "./noteMarkup.js";
import { within } from "./within.js";

/**
 * Characters a day and a month for the notes alone, so that they never use up the
 * chat's (16 000 a day). A text is paid for once in each language: a release of
 * 800 characters takes 16 000 for all twenty.
 */
const DAILY_CHARS = 20_000;
const MONTHLY_CHARS = 200_000;
/** After a failure a version and language are left alone, so a broken translator costs players no waiting. */
const RETRY_AFTER_MS = 5 * 60_000;

export type Note = Pick<update.ReleaseNote, "version" | "sections">;

export interface NoteTranslationsOptions {
  readonly store: Pick<ReleaseNotesStore, "getReleaseNoteTranslations" | "putReleaseNoteTranslation">;
  readonly translator: TextTranslator;
  readonly clock: () => number;
  readonly log: (line: string) => void;
  /** How long an answer may wait for all its translations. */
  readonly answerWithinMs: number;
  /** How long one call to the translator may take. */
  readonly callWithinMs: number;
}

/**
 * The notes in a player's language: from the database, or translated when they are
 * first asked for. For each version and language one translation runs at a time,
 * text after text, however many players wait for it; it goes on after the answer
 * has stopped waiting, so the next one has it.
 */
export class NoteTranslations {
  /** The chat's service as it is, with a budget of its own. It remembers texts, so a version cut short is not paid twice. */
  private readonly texts: ChatTranslationService;
  private readonly running = new Map<string, Promise<update.ReleaseSections | undefined>>();
  private readonly failedAt = new Map<string, number>();

  constructor(private readonly options: NoteTranslationsOptions) {
    this.texts = new ChatTranslationService({
      translator: options.translator,
      clock: options.clock,
      dailyCharLimit: DAILY_CHARS,
      monthlyCharLimit: MONTHLY_CHARS,
      cacheMaxEntries: 1_000
    });
  }

  /** The sections of every note in `lang`, or `undefined` when one of them cannot be had now. */
  async sectionsOf(notes: readonly Note[], lang: string): Promise<readonly update.ReleaseSections[] | undefined> {
    const all = this.collect(notes, lang).catch((error: unknown) => {
      this.options.log(`[release-notes] translations into ${lang} could not be read: ${reasonOf(error)}`);
      return undefined;
    });
    return within(all, this.options.answerWithinMs);
  }

  private async collect(notes: readonly Note[], lang: string): Promise<readonly update.ReleaseSections[] | undefined> {
    const stored = await this.options.store.getReleaseNoteTranslations(lang, notes.map((note) => note.version));
    const translated = await Promise.all(
      notes.map((note) => {
        const kept = stored.find((row) => row.version === note.version && row.sourceHash === hashOf(note));
        return kept?.sections ?? this.translateOnce(note, lang);
      })
    );
    const whole = translated.filter((sections) => sections !== undefined);
    return whole.length === notes.length ? whole : undefined;
  }

  private translateOnce(note: Note, lang: string): Promise<update.ReleaseSections | undefined> {
    const key = `${note.version} into ${lang}`;
    const running = this.running.get(key);
    if (running !== undefined) {
      return running;
    }
    const failedAt = this.failedAt.get(key);
    if (failedAt !== undefined && this.options.clock() < failedAt + RETRY_AFTER_MS) {
      return Promise.resolve(undefined);
    }
    const work = this.translate(note, lang)
      .catch((error: unknown) => {
        this.failedAt.set(key, this.options.clock());
        this.options.log(`[release-notes] ${key} was not translated: ${reasonOf(error)}`);
        return undefined;
      })
      .finally(() => this.running.delete(key));
    this.running.set(key, work);
    return work;
  }

  private async translate(note: Note, lang: string): Promise<update.ReleaseSections> {
    const sections: update.ReleaseSections = { new: [], fixes: [], changes: [] };
    for (const key of ["new", "fixes", "changes"] as const) {
      for (const text of note.sections[key]) {
        sections[key].push(await this.translateText(text, lang));
      }
    }
    if (hasText(note)) {
      await this.options.store.putReleaseNoteTranslation({ version: note.version, lang, sourceHash: hashOf(note), sections });
    }
    return sections;
  }

  private async translateText(text: string, lang: string): Promise<string> {
    const call = this.texts.translate({
      text: toTranslatableHtml(text),
      targetLanguage: lang,
      sourceLanguage: "en",
      mimeType: "text/html"
    });
    const result = await within(call, this.options.callWithinMs);
    if (result === undefined) {
      throw new Error("no answer from the translator");
    }
    if (!result.ok) {
      throw new Error("the budget of characters is used up");
    }
    const translated = fromTranslatedHtml(result.translation.translatedText);
    const lost = namesIn(text).find((name) => !translated.includes(name));
    if (translated === "" || lost !== undefined) {
      throw new Error(`the translation lost ${lost ?? "its text"}`);
    }
    return translated;
  }
}

function hasText({ sections }: Note): boolean {
  return [sections.new, sections.fixes, sections.changes].some((texts) => texts.length > 0);
}

function hashOf(note: Note): string {
  const { new: added, fixes, changes } = note.sections;
  return createHash("sha256").update(JSON.stringify([added, fixes, changes])).digest("hex");
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
