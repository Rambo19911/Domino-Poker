import { TranslationServiceClient } from "@google-cloud/translate";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GoogleCloudTranslator } from "../../src/chat/GoogleCloudTranslator.js";

/** What is sent to Google. The client is Google's own; only its network call is replaced. */
describe("GoogleCloudTranslator", () => {
  afterEach(() => vi.restoreAllMocks());

  function sent(): ReturnType<typeof vi.spyOn> {
    return vi
      .spyOn(TranslationServiceClient.prototype, "translateText")
      .mockImplementation((async () => [{ translations: [{ translatedText: "Sveiki" }] }]) as never);
  }
  const translator = (): GoogleCloudTranslator => new GoogleCloudTranslator({ projectId: "p", location: "global" });

  it("sends a chat message as plain text in a language Google finds out", async () => {
    const call = sent();
    expect(await translator().translateText({ text: "Hi", targetLanguage: "lv" })).toEqual({ translatedText: "Sveiki" });
    expect(call.mock.calls[0]?.[0]).toEqual({
      parent: "projects/p/locations/global",
      contents: ["Hi"],
      mimeType: "text/plain",
      targetLanguageCode: "lv"
    });
  });

  it("sends a release note as HTML in English", async () => {
    const call = sent();
    await translator().translateText({ text: "<b>Hi</b>", targetLanguage: "lv", sourceLanguage: "en", mimeType: "text/html" });
    expect(call.mock.calls[0]?.[0]).toMatchObject({ contents: ["<b>Hi</b>"], mimeType: "text/html", sourceLanguageCode: "en" });
  });
});
