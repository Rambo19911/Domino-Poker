import { FIVES_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LANGUAGES, NOT_FOUND, html, linksIn, mainOf, numbersIn, params, tags, textsIn, unescape } from "./publicPageKit";

/**
 * All Fives' public rules page as a visitor and a crawler get it, in a build with All
 * Fives on, and nothing of it in a build without. The switches are read when the modules
 * load, as in a build, so each case loads the site's modules anew.
 */

const URLS = LANGUAGES.map((code) => `https://domino-poker.com/${code}/all-fives-rules`);

async function site(fivesMode: string, classicMode = "on") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", classicMode);
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", fivesMode);
  const [sitemap, registry, route, classicRoute, home, i18n, nav, texts, pageTexts, rulesPage] = await Promise.all([
    import("../app/sitemap"),
    import("../lib/publicDocuments"),
    import("../app/(public)/[locale]/all-fives-rules/page"),
    import("../app/(public)/[locale]/classic-domino-rules/page"),
    import("../app/(public)/[locale]/page"),
    import("../lib/i18n"),
    import("../lib/publicNav"),
    import("../lib/fives/texts"),
    import("../lib/fives/pageTexts"),
    import("../lib/fives/rulesPage")
  ]);
  return { sitemap: sitemap.default, registry, route, classicRoute, home, i18n, nav, texts, pageTexts, rulesPage };
}

const navOf = (markup: string) => linksIn(/<nav class="publicNav"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("All Fives' public rules page, in a build with All Fives on", () => {
  it("is in the sitemap and prerendered in each of the game's 21 languages", async () => {
    const { sitemap, route } = await site("on");
    expect(sitemap().map((entry) => entry.url).filter((url) => url.endsWith("/all-fives-rules"))).toEqual(URLS);
    expect(route.generateStaticParams()).toEqual(LANGUAGES.map((locale) => ({ locale })));
  });

  it("has in every language its own title and description, itself as canonical, all 21 versions with x-default, and its sharing image", async () => {
    const { route, pageTexts } = await site("on");
    const languages = { ...Object.fromEntries(LANGUAGES.map((code, at) => [code, URLS[at]])), "x-default": URLS[0] };
    for (const [index, locale] of LANGUAGES.entries()) {
      const head = await route.generateMetadata(params(locale));
      const { title, description, shareImageAlt: alt } = pageTexts.fivesPageMessagesOf(locale);
      expect(head.title, locale).toEqual({ absolute: title });
      expect(head.description, locale).toBe(description);
      expect(head.alternates, locale).toEqual({ canonical: URLS[index], languages });
      expect(head.openGraph, locale).toMatchObject({ url: URLS[index], title, description, siteName: "Domino Poker" });
      expect(head.openGraph?.images, locale).toEqual([{ url: "https://domino-poker.com/images/all-fives-open-graph.jpg", width: 1200, height: 630, alt }]);
      expect(head.robots, locale).toBeUndefined();
    }
  });

  it("says in English, under one h1, what the game is and its rules with the game's numbers", async () => {
    const { route } = await site("on");
    const markup = await html(route.default, "en");
    expect(tags(markup, "h1")).toEqual(["All Fives rules"]);
    expect(tags(markup, "h2")).toEqual([
      "Contents",
      "The game",
      "The deal",
      "The start",
      "Your turn",
      "The spinner",
      "Points for the ends",
      "The end of a round",
      "The end of the match",
      "Open rooms",
      "Entry fee and pot",
      "Lightning",
      "All Fives leaderboard"
    ]);
    const { min, max } = FIVES_CONFIG.target;
    const main = mainOf(markup);
    expect(tags(main, "p")[1]).toBe(
      `All Fives: match the open ends, score whenever they add up to a multiple of five, and play to the points you choose, from ${min} to ${max}, against bots or real players.`
    );
    expect(textsIn(main).join("\n")).toContain(`Rated games needed to appear here: ${classic.CLASSIC_LEADERBOARD_MIN_GAMES}.`);
  });

  it("says in every language the whole document, nothing left blank, and links each section from its contents", async () => {
    const { route, texts, pageTexts, rulesPage } = await site("on");
    const typed = (main: string) => numbersIn(textsIn(main).join("\n")).filter((number) => number !== 5);
    const english = typed(mainOf(await html(route.default, "en")));
    for (const locale of LANGUAGES) {
      const markup = await html(route.default, locale);
      const { lead, sections } = rulesPage.fivesRulesPage(locale);
      expect(tags(markup, "h1"), locale).toEqual([texts.fivesTexts(locale)("guideTitle")]);
      expect(tags(markup, "h2"), locale).toEqual([pageTexts.fivesPageMessagesOf(locale).contents, ...sections.map((section) => section.title)]);
      const main = textsIn(mainOf(markup));
      const said = sections.flatMap(({ blocks }) => blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items)));
      expect(main, locale).toEqual(expect.arrayContaining([lead, ...said]));
      expect(main.join("\n"), locale).not.toMatch(/[{}]/u);
      expect(typed(mainOf(markup)), locale).toEqual(english);
      const toc = /<nav class="publicToc"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "";
      expect(linksIn(toc).map((link) => link.href), locale).toEqual(sections.map(({ id }) => `#${id}`));
      for (const { id } of sections) expect(markup.split(`id="${id}"`).length - 1, `${locale} ${id}`).toBe(1);
    }
  });

  it("shows one picture of the table, in two sizes, described and captioned in the page's language", async () => {
    const { route, pageTexts } = await site("on");
    for (const locale of LANGUAGES) {
      const main = mainOf(await html(route.default, locale));
      const images = [...main.matchAll(/<img\s[^>]*>/gu)].map((match) => unescape(match[0]));
      const { tableImageAlt, tableImageCaption } = pageTexts.fivesPageMessagesOf(locale);
      expect(images, locale).toHaveLength(1);
      expect(images[0], locale).toContain('srcSet="/images/all-fives-table-800.webp 800w, /images/all-fives-table-1440.webp 1440w"');
      expect(images[0], locale).toContain(`alt="${tableImageAlt}"`);
      expect(tags(main, "figcaption"), locale).toEqual([tableImageCaption]);
    }
  });

  it("leads into the game, to a match of All Fives against bots, by the first and the last link of the page, in its language", async () => {
    const { route, pageTexts } = await site("on");
    for (const locale of LANGUAGES) {
      const text = pageTexts.fivesPageTexts(locale)("play", { game: "All Fives" });
      const links = linksIn(mainOf(await html(route.default, locale)));
      expect(links.filter((link) => link.href === "/#fives"), locale).toEqual([{ href: "/#fives", hreflang: null, text }, { href: "/#fives", hreflang: null, text }]);
    }
  });

  it("links to each of its 20 other languages, each named as that language names itself", async () => {
    const { route, i18n } = await site("on");
    const names = i18n.getAppStrings("en");
    for (const locale of LANGUAGES) {
      const menu = /<details class="publicLangMenu">([\s\S]*?)<\/details>/u.exec(await html(route.default, locale))?.[1] ?? "";
      expect(linksIn(menu), locale).toEqual(
        i18n.locales.filter(({ code }) => code !== locale).map(({ code, labelKey }) => ({ href: `/${code}/all-fives-rules`, hreflang: code, text: names[labelKey] }))
      );
    }
  });

  it("stands in the site's navigation after Classic Domino's rules, named as it is headed", async () => {
    const { route, classicRoute, home, nav, texts } = await site("on");
    for (const locale of ["en", "lv"] as const) {
      const heading = texts.fivesTexts(locale)("guideTitle");
      expect(nav.getPublicChrome(locale).nav.fivesRules, locale).toBe(heading);
      for (const page of [route, classicRoute, home]) {
        const links = navOf(await html(page.default, locale));
        expect(links.at(-2)?.href, locale).toBe(`/${locale}/classic-domino-rules`);
        expect(links.at(-1), locale).toEqual({ href: `/${locale}/all-fives-rules`, hreflang: null, text: heading });
      }
    }
  });

  it("leaves no English in another language's page", async () => {
    const { route, i18n } = await site("on");
    const english = new Set(textsIn(await html(route.default, "en")));
    const names = i18n.getAppStrings("en");
    const shared = new Set<string>(["Domino Poker", "Teams", "Daily Pyramid", "Lightning", ...i18n.locales.map((entry) => names[entry.labelKey])]);
    for (const locale of LANGUAGES.filter((code) => code !== "en")) {
      expect(textsIn(await html(route.default, locale)).filter((text) => english.has(text) && !shared.has(text)), locale).toEqual([]);
    }
  });

  it("describes itself to machines as the page it is, in its language, and claims no game entity the site does not describe", async () => {
    const { route, pageTexts } = await site("on");
    for (const [index, locale] of LANGUAGES.entries()) {
      const { title, description } = pageTexts.fivesPageMessagesOf(locale);
      const blocks = tags(await html(route.default, locale), "script").map((block) => JSON.parse(block.replace(/\\u003c/gu, "<")) as unknown);
      expect(blocks, locale).toEqual([
        { "@context": "https://schema.org", "@type": "WebPage", "@id": `${URLS[index]}#webpage`, url: URLS[index], name: title, description, inLanguage: locale }
      ]);
    }
  });

  it("is a 404 in a language the game does not have", async () => {
    const { route } = await site("on");
    await expect(route.default(params("xx"))).rejects.toEqual(NOT_FOUND);
    await expect(route.generateMetadata(params("xx"))).rejects.toEqual(NOT_FOUND);
  });
});

describe.each([
  ["without All Fives", "", "on"],
  ["with All Fives' switch but without Classic Domino", "on", ""]
])("All Fives' public rules page, in a build %s", (_name, fivesMode, classicMode) => {
  it("is at no address: not in the sitemap, not in the registry, not prerendered, a 404 in every language", async () => {
    const { sitemap, registry, route } = await site(fivesMode, classicMode);
    expect(sitemap().filter((entry) => entry.url.includes("all-fives"))).toEqual([]);
    expect(registry.PUBLIC_DOCUMENTS.filter((doc) => doc.page === "fivesRules")).toEqual([]);
    expect(route.generateStaticParams()).toEqual([]);
    for (const locale of LANGUAGES) {
      await expect(route.default(params(locale)), locale).rejects.toEqual(NOT_FOUND);
      await expect(route.generateMetadata(params(locale)), locale).rejects.toEqual(NOT_FOUND);
    }
  });

  it("is named by none of the site's pages", async () => {
    const { classicRoute, home } = await site(fivesMode, classicMode);
    const pages = [home, ...(classicMode === "on" ? [classicRoute] : [])];
    for (const locale of ["en", "lv"]) {
      for (const page of pages) expect(await html(page.default, locale), locale).not.toMatch(/all[- ]fives|#fives/iu);
    }
  });
});
