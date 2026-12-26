import { afterEach, describe, expect, it, vi } from "vitest";

// What a search engine and a shared link are told about `/`. Nothing of it is on the page.

async function site(parts: { readonly classic?: string; readonly fives?: string }) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", parts.classic ?? "");
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", parts.fives ?? "");
  const [layout, page, manifest, documents] = await Promise.all([
    import("../app/(game)/layout"),
    import("../app/(game)/page"),
    import("../app/manifest"),
    import("../lib/publicDocuments")
  ]);
  return { layout: layout.metadata, page: page.metadata, manifest: manifest.default(), documents: documents.PUBLIC_DOCUMENTS };
}

afterEach(() => vi.unstubAllEnvs());

const TITLE = "Domino Poker: Free Online Domino Game, No Download";
const FULL = "Play free in your browser against bots or real people. Classic Domino, All Fives and a daily solitaire too. No sign-up, no real money.";

describe("the game's title and description for search engines", () => {
  it("say the same to a search engine, a shared link and an installed game", async () => {
    const { layout, page, manifest } = await site({ classic: "on", fives: "on" });
    expect(layout.title).toMatchObject({ default: TITLE });
    expect(layout.description).toBe(FULL);
    expect(page.openGraph).toMatchObject({ title: TITLE, description: FULL });
    expect(page.twitter).toMatchObject({ title: TITLE, description: FULL });
    expect(manifest.description).toBe(FULL);
  });

  it("name only the games the build has", async () => {
    expect((await site({ classic: "on" })).layout.description).toContain("people. Classic Domino and a daily solitaire too. No");
    expect((await site({})).layout.description).toContain("people. A daily solitaire too. No");
  });

  it("fit in a search result, and are no public page's own", async () => {
    expect(TITLE.length).toBeLessThanOrEqual(60);
    expect(FULL.length).toBeLessThanOrEqual(155);
    const { documents } = await site({ classic: "on", fives: "on" });
    expect(documents.map(({ title }) => title)).not.toContain(TITLE);
    expect(documents.map(({ description }) => description)).not.toContain(FULL);
  });
});
