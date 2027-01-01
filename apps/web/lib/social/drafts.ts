"use client";

import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";

import { newUuid } from "../newUuid";
import { reloadGate } from "../pwa/reloadGate";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import { Kept } from "./Kept";

const sentSchema = z.object({
  /** Sent again, the same words have the same id: the server then knows that it has them. */
  id: z.string(),
  text: z.string(),
  /** The last line of the talk as they went; `null`: that was not known. */
  after: z.number().nullable()
});
/** Words that went, and nobody knows yet whether they came. */
export type Sent = z.infer<typeof sentSchema>;

const keptSchema = z.object({ text: z.string(), sent: sentSchema.nullable() });

export interface DraftNow {
  /** What stands in the field. */
  readonly text: string;
  /** `isOnWay`: the answer is awaited. Else there was none, or a no, and the words are back in the field. */
  readonly sent: (Sent & { readonly isOnWay: boolean }) | null;
  /** Why they did not go, for the player to read. */
  readonly problem: string | null;
}

const together = (...words: readonly string[]): string => words.filter(Boolean).join(" ");

/** What the player writes in one talk. It outlives the field, and in the tab's storage the page. */
export class Draft extends Kept<DraftNow> {
  constructor(private readonly key: string) {
    const { text, sent } = keptIn(key);
    super({ text, sent: sent && { ...sent, isOnWay: false }, problem: null });
  }

  type(text: string): void {
    this.put({ ...this.get(), text, problem: null });
  }

  /** Sends what stands in the field, which is empty again at once. What does not go is back in it, before whatever was written since. */
  async send(after: number | null, go: (text: string, id: string) => Promise<string | null>): Promise<void> {
    const { text: written, sent: before } = this.get();
    const text = written.trim();
    const sent = before?.text === text ? before : { id: newUuid(), text, after };
    this.put({ text: "", sent: { ...sent, isOnWay: true }, problem: null });
    const problem = await go(text, sent.id);
    const now = this.get();
    // The words were seen in the talk before the answer came.
    if (now.sent?.id !== sent.id) return;
    this.put(problem === null ? { ...now, sent: null } : { text: together(text, now.text), sent: { ...sent, isOnWay: false }, problem });
  }

  /** The words that went stand in the talk: they are not to be sent again. */
  cameThrough(): void {
    const { text, sent } = this.get();
    if (sent === null) return;
    const isBack = !sent.isOnWay && `${text} `.startsWith(`${sent.text} `);
    this.put({ text: isBack ? text.slice(sent.text.length).trimStart() : text, sent: null, problem: null });
  }

  private put(next: DraftNow): void {
    const { text, sent } = next;
    // Whoever loads the page anew before the answer finds the words in the field again.
    writeSessionStorage(this.key, JSON.stringify({ text: sent?.isOnWay ? together(sent.text, text) : text, sent }));
    this.become(next);
  }
}

function keptIn(key: string): z.infer<typeof keptSchema> {
  try {
    return keptSchema.parse(JSON.parse(readSessionStorage(key) ?? ""));
  } catch {
    return { text: "", sent: null };
  }
}

const drafts = new Map<string, Draft>();

function draftOf(talk: string): Draft {
  const known = drafts.get(talk) ?? new Draft(`domino-poker-draft:${talk}`);
  drafts.set(talk, known);
  return known;
}

/** Whether the player has begun to write in this talk and not sent it. */
export const hasDraft = (talk: string): boolean => draftOf(talk).get().text !== "";

/** The writer's own words stand in the talk after all that was there as they went. `ownWords`: of a line; none of another's. */
export const cameAmong = <Line extends { readonly seq: number }>(lines: readonly Line[], ownWords: (line: Line) => string | null | undefined, { text, after }: Sent): boolean =>
  after !== null && lines.some((line) => line.seq > after && ownWords(line) === text);

/**
 * What the player has begun to write in a talk, and what of theirs is on its way. It is there again when the talk is opened
 * again, or the page is loaded again, until the tab is closed; and as long as there is any the page does not load itself anew.
 */
export function useDraft(talk: string): { readonly now: DraftNow; readonly draft: Draft } {
  const draft = draftOf(talk);
  const now = useSyncExternalStore(draft.subscribe, draft.get, draft.get);
  const isEmpty = now.text === "" && now.sent?.isOnWay !== true;
  useEffect(() => (isEmpty ? undefined : reloadGate.hold()), [isEmpty]);
  return { now, draft };
}
