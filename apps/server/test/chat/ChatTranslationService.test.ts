import { describe, expect, it, vi } from "vitest";

import { ChatTranslationService, type TextTranslator } from "../../src/chat/ChatTranslationService.js";

const baseTime = Date.UTC(2026, 0, 1, 12, 0, 0);

describe("ChatTranslationService", () => {
  it("caches repeated translations by text and target language", async () => {
    const translator: TextTranslator = {
      translateText: vi.fn(async ({ text, targetLanguage }) => ({
        translatedText: `${text}:${targetLanguage}`,
        detectedSourceLanguage: "en"
      }))
    };
    const service = new ChatTranslationService({
      translator,
      clock: () => baseTime,
      dailyCharLimit: 100,
      monthlyCharLimit: 100,
      cacheMaxEntries: 10
    });

    await expect(service.translate({ text: "hello", targetLanguage: "lv" })).resolves.toEqual({
      ok: true,
      translation: { translatedText: "hello:lv", detectedSourceLanguage: "en" }
    });
    await service.translate({ text: "hello", targetLanguage: "lv" });

    expect(translator.translateText).toHaveBeenCalledTimes(1);
  });

  it("rejects requests beyond the configured daily character limit", async () => {
    const translator: TextTranslator = {
      translateText: vi.fn(async ({ text }) => ({ translatedText: text }))
    };
    const service = new ChatTranslationService({
      translator,
      clock: () => baseTime,
      dailyCharLimit: 4,
      monthlyCharLimit: 100,
      cacheMaxEntries: 10
    });

    await expect(service.translate({ text: "abcd", targetLanguage: "lv" })).resolves.toMatchObject({
      ok: true
    });
    await expect(service.translate({ text: "ef", targetLanguage: "lv" })).resolves.toEqual({
      ok: false,
      error: "quota_exceeded"
    });
  });

  it("words that not everybody may read count in the same characters, and stay out of the cache", async () => {
    const translator: TextTranslator = { translateText: vi.fn(async ({ text }) => ({ translatedText: `${text}!` })) };
    const service = new ChatTranslationService({ translator, clock: () => baseTime, dailyCharLimit: 10, monthlyCharLimit: 100, cacheMaxEntries: 10 });
    const hello = { text: "hi", targetLanguage: "lv" };
    const made = { ok: true, translation: { translatedText: "hi!" } };

    expect([await service.translateUnkept(hello), await service.translateUnkept(hello)]).toEqual([made, made]);
    expect(translator.translateText).toHaveBeenCalledTimes(2);
    // Nobody in public can see from a quick answer that it was asked before.
    expect([await service.translate(hello), await service.translate(hello)]).toEqual([made, made]);
    expect(translator.translateText).toHaveBeenCalledTimes(3);
    expect(await service.translateUnkept(hello)).toEqual(made);
    expect(await service.translateUnkept({ text: "bye", targetLanguage: "lv" })).toEqual({ ok: false, error: "quota_exceeded" });
  });

  it("many who ask at once do not get past the limit together, and what failed is given back", async () => {
    let fails = true;
    const translator: TextTranslator = {
      translateText: vi.fn(async ({ text }) => {
        await Promise.resolve();
        if (fails) throw new Error("not there");
        return { translatedText: text };
      })
    };
    let now = baseTime;
    const service = new ChatTranslationService({ translator, clock: () => now, dailyCharLimit: 10, monthlyCharLimit: 24, cacheMaxEntries: 10 });
    const askAll = async (): Promise<readonly string[]> => {
      const all = await Promise.allSettled(["one1", "two2", "thr3", "fou4"].map((text) => service.translateUnkept({ text, targetLanguage: "lv" })));
      return all.map((one) => (one.status === "rejected" ? "failed" : one.value.ok ? "ok" : one.value.error));
    };

    expect(await askAll()).toEqual(["failed", "failed", "quota_exceeded", "quota_exceeded"]);
    fails = false;
    expect(await askAll()).toEqual(["ok", "ok", "quota_exceeded", "quota_exceeded"]);
    now += 86_400_000;
    expect(await askAll()).toEqual(["ok", "ok", "quota_exceeded", "quota_exceeded"]);
    // The month has room for two more texts, and then for none.
    now += 86_400_000;
    expect(await askAll()).toEqual(["ok", "ok", "quota_exceeded", "quota_exceeded"]);
    now += 86_400_000;
    expect(await askAll()).toEqual(Array(4).fill("quota_exceeded"));
  });

  it("an address gets the characters of its share back when the translation failed", async () => {
    const translateText = vi.fn<TextTranslator["translateText"]>().mockRejectedValueOnce(new Error("not there")).mockImplementation(async ({ text }) => ({ translatedText: text }));
    const service = new ChatTranslationService({ translator: { translateText }, clock: () => baseTime, dailyCharLimit: 100, monthlyCharLimit: 100, cacheMaxEntries: 10, perClientDailyCharLimit: 4 });
    const ask = (text: string) => service.translate({ text, targetLanguage: "lv" }, "203.0.113.9");

    await expect(ask("abcd")).rejects.toThrow("not there");
    expect(await ask("abcd")).toMatchObject({ ok: true });
    expect(await ask("e")).toEqual({ ok: false, error: "quota_exceeded" });
  });

  it.each(["before", "after"])("a translation of last month that fails %s the first question of the new day leaves an address its share, and no more", async (when) => {
    let now = Date.UTC(2026, 0, 31, 23, 59, 59);
    let failLate = (): void => undefined;
    const late = new Promise<never>((_, reject) => { failLate = () => reject(new Error("not there")); });
    const translateText = vi.fn<TextTranslator["translateText"]>().mockReturnValueOnce(late).mockImplementation(async ({ text }) => ({ translatedText: text }));
    const service = new ChatTranslationService({ translator: { translateText }, clock: () => now, dailyCharLimit: 100, monthlyCharLimit: 100, cacheMaxEntries: 10, perClientDailyCharLimit: 4 });
    const ask = (text: string) => service.translate({ text, targetLanguage: "lv" }, "203.0.113.9");
    const lateAnswer = expect(ask("abcd")).rejects.toThrow("not there");
    const fail = async (): Promise<void> => { failLate(); await lateAnswer; };

    now += 2_000;
    if (when === "before") await fail();
    expect(await ask("e")).toMatchObject({ ok: true });
    if (when === "after") await fail();
    expect(await ask("fgh")).toMatchObject({ ok: true });
    expect(await ask("i")).toEqual({ ok: false, error: "quota_exceeded" });
  });
});
