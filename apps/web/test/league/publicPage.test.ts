import { describe, expect, it } from "vitest";

import * as route from "../../app/(public)/[locale]/league/page";
import * as home from "../../app/(public)/[locale]/page";
import sitemap from "../../app/sitemap";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { LEAGUE_HASH } from "../../lib/league/brand";
import { leaguePageMessagesOf } from "../../lib/league/pageTexts";
import { leagueRules } from "../../lib/league/rulesDoc";
import { leagueTexts } from "../../lib/league/texts";
import { getPublicChrome } from "../../lib/publicNav";
import { LANGUAGES, NOT_FOUND, html, linksIn, mainOf, params, tags, textsIn, unescape } from "../publicPageKit";
import { LEAGUE } from "./word";

/**
 * The public page about the weekly league as a visitor and a crawler get it: its address in the sitemap, its head and its
 * HTML. No switch of a build is about it.
 */

const URLS = LANGUAGES.map((code) => `https://domino-poker.com/${code}/league`);
const page = (locale: string): Promise<string> => html(route.default, locale);
const navOf = (markup: string) => linksIn(/<nav class="publicNav"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "");
const nameIn = (locale: Locale): string => leagueTexts(locale)("title");
/** A text of the page with the names in its blanks. */
const named = (locale: Locale, text: string): string => text.replace("{league}", nameIn(locale)).replace("{site}", "Domino Poker").replace("{rounds}", "7");
const rulesIn = (locale: Locale) => leagueRules(leagueTexts(locale), locale);

describe("the public page about the weekly league", () => {
  it("is in the sitemap in each of the game's 21 languages", () => {
    expect(sitemap().map(({ url }) => url).filter((url) => url.endsWith("/league"))).toEqual(URLS);
  });

  it("has in every language its own title and description, itself as canonical, all 21 versions with x-default, and its sharing image", async () => {
    const alternates = { ...Object.fromEntries(LANGUAGES.map((code, at) => [code, URLS[at]])), "x-default": URLS[0] };
    for (const [index, locale] of LANGUAGES.entries()) {
      const head = await route.generateMetadata(params(locale));
      const { shareImageAlt: alt, ...messages } = leaguePageMessagesOf(locale);
      const [title, description] = [messages.title, messages.description].map((text) => named(locale, text));
      expect(head.title, locale).toEqual({ absolute: title });
      expect(head.description, locale).toBe(description);
      expect(head.alternates, locale).toEqual({ canonical: URLS[index], languages: alternates });
      expect(head.openGraph, locale).toMatchObject({ url: URLS[index], title, description, siteName: "Domino Poker" });
      expect(head.openGraph?.images, locale).toEqual([{ url: "https://domino-poker.com/images/league-open-graph.jpg", width: 1200, height: 630, alt }]);
      expect(head.robots, locale).toBeUndefined();
    }
  });

  it("says in English, under one h1, what the league is, that it needs a free account, that its coins are play money, and the rules", async () => {
    const markup = await page("en");
    expect(tags(markup, "h1")).toEqual(["Weekly League"]);
    expect(tags(markup, "h2")).toEqual(["Contents", "The week", "The day's game", "Points", "Up and down", "The group", "The prize", "Help", "Rating"]);
    expect(tags(mainOf(markup), "p").slice(1, 4)).toEqual([
      "In the weekly league of Domino Poker you play 7 rounds a day against bots. Everybody in your group gets the same tiles, so the results can be compared.",
      "You need a free account to play in the league.",
      "The coins are play money. They cannot be bought or sold and have no value outside the game."
    ]);
  });

  it("says in every language the whole document, nothing left blank, and links each section of the rules from its contents", async () => {
    for (const locale of LANGUAGES) {
      const markup = await page(locale);
      const { lead, account, coins, contents, footer } = leaguePageMessagesOf(locale);
      const sections = rulesIn(locale);
      expect(tags(markup, "h1"), locale).toEqual([nameIn(locale)]);
      expect(tags(markup, "h2"), locale).toEqual([contents, ...sections.map(({ title }) => title)]);
      const main = textsIn(mainOf(markup));
      const rules = sections.flatMap(({ blocks }) => blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items)));
      expect(main, locale).toEqual(expect.arrayContaining([named(locale, lead), account, coins, ...rules]));
      expect(account, locale).toMatch(LEAGUE);
      expect(main.join("\n"), locale).not.toMatch(/[{}]/u);
      expect(tags(markup, "footer").map((foot) => tags(foot, "p")), locale).toEqual([[named(locale, footer)]]);
      const toc = /<nav class="publicToc"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "";
      expect(linksIn(toc).map((link) => link.href), locale).toEqual(sections.map(({ id }) => `#${id}`));
      for (const { id } of sections) expect(markup.split(`id="${id}"`).length - 1, `${locale} ${id}`).toBe(1);
    }
  });

  it("shows one picture of the real window, in two sizes, described and captioned in the page's language", async () => {
    for (const locale of LANGUAGES) {
      const main = mainOf(await page(locale));
      const images = [...main.matchAll(/<img\s[^>]*>/gu)].map((match) => unescape(match[0]));
      const { tableImageAlt, tableImageCaption } = leaguePageMessagesOf(locale);
      expect(images, locale).toHaveLength(1);
      expect(images[0], locale).toContain('srcSet="/images/league-800.webp 800w, /images/league-1440.webp 1440w"');
      expect(images[0], locale).toContain(`alt="${tableImageAlt}"`);
      expect(tags(main, "figcaption"), locale).toEqual([tableImageCaption]);
    }
  });

  it("leads into the game, to the league, by the first and the last link of the page, in its language", async () => {
    for (const locale of LANGUAGES) {
      const way = { href: `/${LEAGUE_HASH}`, hreflang: null, text: leaguePageMessagesOf(locale).play };
      const links = linksIn(mainOf(await page(locale)));
      expect([links[0], links.at(-1)], locale).toEqual([way, way]);
      expect(links.filter(({ href }) => href === way.href), locale).toHaveLength(2);
    }
  });

  it("links to each of its 20 other languages, each named as that language names itself", async () => {
    const names = getAppStrings("en");
    for (const locale of LANGUAGES) {
      const menu = /<details class="publicLangMenu">([\s\S]*?)<\/details>/u.exec(await page(locale))?.[1] ?? "";
      expect(linksIn(menu), locale).toEqual(locales.filter(({ code }) => code !== locale).map(({ code, labelKey }) => ({ href: `/${code}/league`, hreflang: code, text: names[labelKey] })));
    }
  });

  it("is named in the navigation of every language as the league's own window is, between Teams and the Daily Pyramid", async () => {
    const own = (locale: Locale) => ({ href: `/${locale}/league`, hreflang: null, text: nameIn(locale) });
    for (const locale of LANGUAGES) {
      const nav = navOf(await page(locale));
      expect(nav.slice(-3).map(({ href }) => href), locale).toEqual([`/${locale}/teams`, `/${locale}/league`, `/${locale}/daily-pyramid`]);
      expect(nav.at(-2), locale).toEqual(own(locale));
    }
    for (const locale of ["en", "lv"] as const) {
      expect(getPublicChrome(locale).nav.league, locale).toBe(nameIn(locale));
      expect(navOf(await html(home.default, locale)), locale).toContainEqual(own(locale));
    }
  });

  it("says nothing of what the league does not have yet", async () => {
    const { title, description } = await route.generateMetadata(params("en"));
    expect([JSON.stringify(title), description, await page("en")].join("\n").toLowerCase()).not.toMatch(/soon|puzzle|letter|coming/u);
  });

  it("leaves no English in another language's page", async () => {
    const english = new Set(textsIn(await page("en")));
    const names = getAppStrings("en");
    const shared = new Set<string>(["Domino Poker", "Teams", "Daily Pyramid", ...locales.map((entry) => names[entry.labelKey])]);
    for (const locale of LANGUAGES.filter((code) => code !== "en")) {
      const same = textsIn(await page(locale)).filter((text) => english.has(text) && !shared.has(text) && /\p{L}/u.test(text));
      // French has points too, and more languages than one a rating.
      expect(same.filter((text) => !["Points", "Rating"].includes(text)), locale).toEqual([]);
    }
  });

  it("describes itself to machines as the page it is, in its language, and claims no game entity the site does not describe", async () => {
    for (const [index, locale] of LANGUAGES.entries()) {
      const { title, description } = await route.generateMetadata(params(locale));
      const blocks = tags(await page(locale), "script").map((block) => JSON.parse(block.replace(/\\u003c/gu, "<")) as unknown);
      expect(blocks, locale).toEqual([
        { "@context": "https://schema.org", "@type": "WebPage", "@id": `${URLS[index]}#webpage`, url: URLS[index], name: (title as { absolute: string }).absolute, description, inLanguage: locale }
      ]);
    }
  });

  it("is a 404 in a language the game does not have", async () => {
    await expect(route.default(params("xx"))).rejects.toEqual(NOT_FOUND);
    await expect(route.generateMetadata(params("xx"))).rejects.toEqual(NOT_FOUND);
  });
});
