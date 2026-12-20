import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { ChatTranslationService, type TextTranslator } from "../../src/chat/ChatTranslationService.js";
import { createChatTranslateHandler } from "../../src/chat/chatTranslateRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";

const servers: ReturnType<typeof createHealthHttpServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
              return;
            }
            resolve();
          });
        })
    )
  );
});

describe("chat translate route", () => {
  it("translates valid chat text to the requested target language", async () => {
    const translator: TextTranslator = {
      translateText: async ({ text, targetLanguage }) => ({
        translatedText: `${text} -> ${targetLanguage}`,
        detectedSourceLanguage: "en"
      })
    };
    const server = createHealthHttpServer({
      apiHandlers: [
        createChatTranslateHandler({
          translation: new ChatTranslationService({
            translator,
            clock: () => Date.UTC(2026, 0, 1),
            dailyCharLimit: 100,
            monthlyCharLimit: 100,
            cacheMaxEntries: 10
          }),
          webOrigins: ["http://localhost:3000"],
          dev: true,
          trustProxy: false,
          clock: () => Date.UTC(2026, 0, 1),
          rateLimitPerMinute: 10
        })
      ]
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${address.port}/chat/translate`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ text: "hello", targetLanguage: "lv" })
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    await expect(response.json()).resolves.toEqual({
      translatedText: "hello -> lv",
      targetLanguage: "lv",
      detectedSourceLanguage: "en"
    });
  });

  it("rejects unsupported language tags before calling the provider", async () => {
    const server = createHealthHttpServer({
      apiHandlers: [
        createChatTranslateHandler({
          translation: new ChatTranslationService({
            translator: { translateText: async () => ({ translatedText: "bad" }) },
            clock: () => Date.UTC(2026, 0, 1),
            dailyCharLimit: 100,
            monthlyCharLimit: 100,
            cacheMaxEntries: 10
          }),
          webOrigins: [],
          dev: true,
          trustProxy: false,
          clock: () => Date.UTC(2026, 0, 1),
          rateLimitPerMinute: 10
        })
      ]
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${address.port}/chat/translate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "hello", targetLanguage: "../lv" })
    });

    expect(response.status).toBe(400);
  });

  describe("abuse limits (D8)", () => {
    async function start(
      options: { isChatText?: (text: string) => boolean; perClientDailyCharLimit?: number } = {}
    ): Promise<{ base: string; calls: string[] }> {
      const calls: string[] = [];
      const translator: TextTranslator = {
        translateText: async ({ text, targetLanguage }) => {
          calls.push(text);
          return { translatedText: `${text} -> ${targetLanguage}` };
        }
      };
      const server = createHealthHttpServer({
        apiHandlers: [
          createChatTranslateHandler({
            translation: new ChatTranslationService({
              translator,
              clock: () => Date.UTC(2026, 0, 1),
              dailyCharLimit: 1000,
              monthlyCharLimit: 1000,
              cacheMaxEntries: 10,
              ...(options.perClientDailyCharLimit !== undefined
                ? { perClientDailyCharLimit: options.perClientDailyCharLimit }
                : {})
            }),
            webOrigins: ["http://localhost:3000"],
            dev: true,
            trustProxy: true,
            clock: () => Date.UTC(2026, 0, 1),
            rateLimitPerMinute: 100,
            ...(options.isChatText ? { isChatText: options.isChatText } : {})
          })
        ]
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls };
    }

    function translate(base: string, text: string, ip: string): Promise<Response> {
      return fetch(`${base}/chat/translate`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ text, targetLanguage: "lv" })
      });
    }

    it("refuses text that was never a chat message, without spending quota", async () => {
      const { base, calls } = await start({ isChatText: (text) => text === "hello" });

      const unknown = await translate(base, "arbitrary essay", "203.0.113.9");
      expect(unknown.status).toBe(404);
      await expect(unknown.json()).resolves.toEqual({ error: "unknown_message" });
      expect(calls).toEqual([]);

      expect((await translate(base, "hello", "203.0.113.9")).status).toBe(200);
    });

    it("stops one address at its own share and keeps translating for others", async () => {
      const { base } = await start({ perClientDailyCharLimit: 10 });

      expect((await translate(base, "aaaaa", "203.0.113.9")).status).toBe(200);
      expect((await translate(base, "bbbbb", "203.0.113.9")).status).toBe(200);
      const over = await translate(base, "ccccc", "203.0.113.9");
      expect(over.status).toBe(429);
      await expect(over.json()).resolves.toEqual({ error: "quota_exceeded" });

      expect((await translate(base, "ccccc", "198.51.100.4")).status).toBe(200);
    });
  });
});
