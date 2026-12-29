import { describe, expect, it } from "vitest";

import * as route from "../app/(public)/[locale]/daily-pyramid/page";
import * as home from "../app/(public)/[locale]/page";
import sitemap from "../app/sitemap";
import { PYRAMID_NAME } from "../components/pyramid/PyramidPanel";
import { getAppStrings, locales } from "../lib/i18n";
import { getPublicChrome } from "../lib/publicNav";
import { pyramidPageMessagesOf, pyramidPageTexts } from "../lib/pyramid/pageTexts";
import { PYRAMID_NUMBERS } from "../lib/pyramid/rulesDoc";
import { pyramidRulesPage } from "../lib/pyramid/rulesPage";
import { LANGUAGES, NOT_FOUND, html, linksIn, mainOf, numbersIn, params, tags, textsIn, unescape } from "./publicPageKit";

/**
 * The public page about the Daily Pyramid as a visitor and a crawler get it: its
 * address in the sitemap, its head and its HTML. No switch of a build is about it.
 */

const URLS = LANGUAGES.map((code) => `https://domino-poker.com/${code}/daily-pyramid`);
const page = (locale: string): Promise<string> => html(route.default, locale);
const navOf = (markup: string) => linksIn(/<nav class="publicNav"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "");

describe("the Daily Pyramid's public page", () => {
  it("is in the sitemap in each of the game's 21 languages", () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(urls.filter((url) => url.endsWith("/daily-pyramid"))).toEqual(URLS);
  });

  it("has in every language its own title and description, itself as canonical, all 21 versions with x-default, and its sharing image", async () => {
    const alternates = { ...Object.fromEntries(LANGUAGES.map((code, at) => [code, URLS[at]])), "x-default": URLS[0] };
    for (const [index, locale] of LANGUAGES.entries()) {
      const head = await route.generateMetadata(params(locale));
      const { title, description, shareImageAlt: alt } = pyramidPageMessagesOf(locale);
      expect(head.title, locale).toEqual({ absolute: title });
      expect(head.description, locale).toBe(description);
      expect(head.alternates, locale).toEqual({ canonical: URLS[index], languages: alternates });
      expect(head.openGraph, locale).toMatchObject({ url: URLS[index], title, description, siteName: "Domino Poker" });
      expect(head.openGraph?.images, locale).toEqual([{ url: "https://domino-poker.com/images/daily-pyramid-open-graph.jpg", width: 1200, height: 630, alt }]);
      expect(head.robots, locale).toBeUndefined();
      // The two numbers the description has, not its lead, are typed in it.
      expect(numbersIn(description), locale).toEqual([PYRAMID_NUMBERS.make, PYRAMID_NUMBERS.tiles]);
    }
  });

  it("says in English, under one h1, what the game is and its rules", async () => {
    const markup = await page("en");
    expect(tags(markup, "h1")).toEqual(["Daily Pyramid"]);
    expect(tags(markup, "h2")).toEqual(["Contents", "The goal", "Taking tiles away", "The pockets", "The minimum", "The daily pyramid", "Practice"]);
    expect(tags(mainOf(markup), "p")[1]).toBe("Daily Pyramid is a domino puzzle for one: 28 tiles face up in 7 rows, 2 pockets, and one question. How few parks do you need?");
  });

  it("says in every language the whole document, nothing left blank, and links each section from its contents", async () => {
    for (const locale of LANGUAGES) {
      const markup = await page(locale);
      const { lead, sections } = pyramidRulesPage(locale);
      expect(tags(markup, "h1"), locale).toEqual(["Daily Pyramid"]);
      expect(tags(markup, "h2"), locale).toEqual([pyramidPageMessagesOf(locale).contents, ...sections.map((section) => section.title)]);
      const main = textsIn(mainOf(markup));
      const said = sections.flatMap(({ blocks }) => blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items)));
      expect(main, locale).toEqual(expect.arrayContaining([lead, ...said]));
      expect(main.join("\n"), locale).not.toMatch(/[{}]/u);
      const toc = /<nav class="publicToc"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "";
      expect(linksIn(toc).map((link) => link.href), locale).toEqual(sections.map(({ id }) => `#${id}`));
      for (const { id } of sections) expect(markup.split(`id="${id}"`).length - 1, `${locale} ${id}`).toBe(1);
    }
  });

  it("shows one picture of the table, in two sizes, described and captioned in the page's language", async () => {
    for (const locale of LANGUAGES) {
      const main = mainOf(await page(locale));
      const images = [...main.matchAll(/<img\s[^>]*>/gu)].map((match) => unescape(match[0]));
      const { tableImageAlt, tableImageCaption } = pyramidPageMessagesOf(locale);
      expect(images, locale).toHaveLength(1);
      expect(images[0], locale).toContain('srcSet="/images/daily-pyramid-table-800.webp 800w, /images/daily-pyramid-table-1440.webp 1440w"');
      expect(images[0], locale).toContain(`alt="${tableImageAlt}"`);
      expect(tags(main, "figcaption"), locale).toEqual([tableImageCaption]);
    }
  });

  it("leads into the game, to the day's pyramid, by the first and the last link of the page, in its language", async () => {
    for (const locale of LANGUAGES) {
      const text = pyramidPageTexts(locale)("play", { game: PYRAMID_NAME });
      const links = linksIn(mainOf(await page(locale)));
      expect(links.filter((link) => link.href === "/#daily-pyramid"), locale).toEqual([{ href: "/#daily-pyramid", hreflang: null, text }, { href: "/#daily-pyramid", hreflang: null, text }]);
    }
    expect(linksIn(mainOf(await page("en"))).at(-1)?.text).toBe("Play the Daily Pyramid");
  });

  it("links to each of its 20 other languages, each named as that language names itself", async () => {
    const names = getAppStrings("en");
    for (const locale of LANGUAGES) {
      const menu = /<details class="publicLangMenu">([\s\S]*?)<\/details>/u.exec(await page(locale))?.[1] ?? "";
      expect(linksIn(menu), locale).toEqual(
        locales.filter(({ code }) => code !== locale).map(({ code, labelKey }) => ({ href: `/${code}/daily-pyramid`, hreflang: code, text: names[labelKey] }))
      );
    }
  });

  it("is named by the game's own name, as the page is headed, in the site's navigation of either language", async () => {
    for (const locale of ["en", "lv"] as const) {
      expect(getPublicChrome(locale).nav.dailyPyramid, locale).toBe(PYRAMID_NAME);
      expect(tags(await page(locale), "h1"), locale).toEqual([PYRAMID_NAME]);
      for (const markup of [await page(locale), await html(home.default, locale)]) {
        expect(navOf(markup).at(-1), locale).toEqual({ href: `/${locale}/daily-pyramid`, hreflang: null, text: PYRAMID_NAME });
      }
    }
  });

  it("leaves no English in another language's page", async () => {
    const english = new Set(textsIn(await page("en")));
    const names = getAppStrings("en");
    const shared = new Set<string>(["Domino Poker", "Teams", PYRAMID_NAME, ...locales.map((entry) => names[entry.labelKey])]);
    for (const locale of LANGUAGES.filter((code) => code !== "en")) {
      expect(textsIn(await page(locale)).filter((text) => english.has(text) && !shared.has(text)), locale).toEqual([]);
    }
  });

  it("describes itself to machines as the page it is, in its language, and claims no game entity the site does not describe", async () => {
    for (const [index, locale] of LANGUAGES.entries()) {
      const { title, description } = pyramidPageMessagesOf(locale);
      const blocks = tags(await page(locale), "script").map((block) => JSON.parse(block.replace(/\\u003c/gu, "<")) as unknown);
      expect(blocks, locale).toEqual([
        { "@context": "https://schema.org", "@type": "WebPage", "@id": `${URLS[index]}#webpage`, url: URLS[index], name: title, description, inLanguage: locale }
      ]);
    }
  });

  it("is a 404 in a language the game does not have", async () => {
    await expect(route.default(params("xx"))).rejects.toEqual(NOT_FOUND);
    await expect(route.generateMetadata(params("xx"))).rejects.toEqual(NOT_FOUND);
  });
});
