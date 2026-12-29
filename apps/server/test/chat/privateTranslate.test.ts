import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatTranslationService } from "../../src/chat/ChatTranslationService.js";
import { PrivateTranslation, type PrivateMessage } from "../../src/chat/privateTranslate.js";

/** What `translateFor` promises to whoever keeps private messages. Over HTTP it is proved with the chat of a team (`teams/teamTranslate.test.ts`). */

const HOUR = 3_600_000;

describe("a private message in another language", () => {
  /** What the outside service was asked. */
  let asked: string[];
  let answer: (text: string) => Promise<string>;
  let logged: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    [asked, logged] = [[], []];
    answer = async (text) => `${text}!`;
  });
  afterEach(() => vi.useRealTimers());

  const outside = () =>
    new ChatTranslationService({
      translator: {
        translateText: async ({ text }) => {
          asked.push(text);
          return { translatedText: await answer(text) };
        }
      },
      clock: Date.now, dailyCharLimit: 10_000, monthlyCharLimit: 10_000, cacheMaxEntries: 10
    });
  const translation = (options: Partial<ConstructorParameters<typeof PrivateTranslation>[0]> = {}) =>
    new PrivateTranslation({ service: outside(), isOn: () => true, maxKept: 10, log: (line) => logged.push(line), ...options });
  const message = (text: string | undefined, id = "one"): PrivateMessage => ({ id, read: async () => text });
  const made = (translatedText: string) => ({ translatedText, targetLanguage: "lv", detectedSourceLanguage: null });

  it("is remembered for an hour from when it was made, and then made anew", async () => {
    const service = translation();
    expect(await service.translateFor(message("Hello"), "lv")).toEqual(made("Hello!"));
    await vi.advanceTimersByTimeAsync(HOUR - 1);
    expect(await service.translateFor(message("Hello"), "lv")).toEqual(made("Hello!"));
    expect(asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await service.translateFor(message("Hello"), "lv")).toEqual(made("Hello!"));
    expect(asked).toHaveLength(2);
  });

  it("is remembered for this message alone, and as long as it has these words", async () => {
    const service = translation();
    for (const [text, id] of [["Hello", "one"], ["Hello", "other"], ["Hello again", "one"]] as const) expect(await service.translateFor(message(text, id), "lv")).toEqual(made(`${text}!`));
    expect(asked).toEqual(["Hello", "Hello", "Hello again"]);
    // Who can not read it any more gets nothing from memory either.
    expect(await service.translateFor(message(undefined), "lv")).toBe("unknown_message");
  });

  it("the oldest is forgotten when too many are remembered", async () => {
    const service = translation({ maxKept: 2 });
    for (const id of ["one", "two", "three", "two", "one"]) await service.translateFor(message(id, id), "lv");
    expect(asked).toEqual(["one", "two", "three", "one"]);
  });

  it("two who ask at once are one question, and share its failure; the next one asks again", async () => {
    const service = translation();
    let fail = (_error: Error): void => undefined;
    answer = () => new Promise((_resolve, reject) => (fail = reject));
    const both = Promise.all([service.translateFor(message("Hello"), "lv"), service.translateFor(message("Hello"), "lv")]);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    fail(new Error("Hello could not be translated"));
    expect(await both).toEqual(["translation_failed", "translation_failed"]);
    expect(logged).toEqual(["[private-translate] the service failed: Error"]);
    answer = async () => "Sveiki";
    expect(await service.translateFor(message("Hello"), "lv")).toEqual(made("Sveiki"));
    expect(asked).toHaveLength(2);
  });

  it("a service that does not answer has failed after 8 seconds, before the page gives up, and can be asked again", async () => {
    const service = translation();
    answer = () => new Promise(() => undefined);
    let heard: unknown;
    const waiting = service.translateFor(message("Hello"), "lv").then((result) => (heard = result));
    await vi.advanceTimersByTimeAsync(7_999);
    expect(heard).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect([heard, logged]).toEqual(["translation_failed", ["[private-translate] no answer in time"]]);
    answer = async () => "Sveiki";
    expect(await service.translateFor(message("Hello"), "lv")).toEqual(made("Sveiki"));
  });

  it("has 500 characters at most, as a player counts them", async () => {
    const service = translation();
    const longest = "\u{1F3C6}".repeat(500);
    expect(await service.translateFor(message(longest), "lv")).toEqual(made(`${longest}!`));
    expect(await service.translateFor(message(`${longest}a`), "lv")).toBe("too_long");
    expect(asked).toHaveLength(1);
  });

  it("is not even read when nothing can be translated, or not into this language", async () => {
    const read = vi.fn(async () => "Hello");
    for (const [options, language, refusal] of [[{ isOn: () => false }, "lv", "switched_off"], [{ isOn: () => false }, "xx", "switched_off"], [{}, "xx", "language_not_served"]] as const) {
      expect(await translation(options).translateFor({ id: "one", read }, language)).toBe(refusal);
    }
    expect(read).not.toHaveBeenCalled();
    expect(await translation({ service: undefined }).translateFor(message("Hello"), "lv")).toBe("switched_off");
    expect(asked).toEqual([]);
  });

  it("a message that can not be read for a fault is that fault, and no refusal", async () => {
    const read = () => Promise.reject(new Error("no database"));
    await expect(translation().translateFor({ id: "one", read }, "lv")).rejects.toThrow("no database");
    expect([asked, logged]).toEqual([[], []]);
  });
});
