import { readFileSync } from "node:fs";

import { CRYSTAL_BONUSES, TEAM_CONFIG } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import * as home from "../../app/(public)/[locale]/page";
import * as route from "../../app/(public)/[locale]/teams/page";
import sitemap from "../../app/sitemap";
import { SCENES } from "../../components/teams/TeamShow";
import { getAppStrings, locales } from "../../lib/i18n";
import { leagueTexts } from "../../lib/league/texts";
import { getPublicChrome } from "../../lib/publicNav";
import { TEAMS_HASH, TEAMS_NAME } from "../../lib/teams/brand";
import { teamsPageMessagesOf } from "../../lib/teams/pageTexts";
import { isBonusList, isLevelTable, teamRules, type LevelCells, type TeamRuleSection } from "../../lib/teams/rulesDoc";
import { teamsPage } from "../../lib/teams/rulesPage";
import { teamTexts } from "../../lib/teams/texts";
import { LANGUAGES, NOT_FOUND, html, linksIn, mainOf, params, tags, textsIn, unescape } from "../publicPageKit";

/**
 * The public page about Teams as a visitor and a crawler get it: its address in the sitemap, its head and its HTML.
 * No switch of a build is about it.
 */

const URLS = LANGUAGES.map((code) => `https://domino-poker.com/${code}/teams`);
const page = (locale: string): Promise<string> => html(route.default, locale);
const navOf = (markup: string) => linksIn(/<nav class="publicNav"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "");
/** The words of a heading or a paragraph, whatever is marked in it. */
const plain = (markup: string): string => markup.replace(/<[^>]+>/gu, "").trim();
const headings = (markup: string): string[] => tags(markup, "h2").map(plain);
/** The cells of a row: the level, and after it what it costs, asks and pays. */
const cellsOf = ({ level, costs, days, pays }: LevelCells): readonly string[] => [level, costs, days, pays];
/** What a section of the game's rules says. */
const saidBy = (section: TeamRuleSection): readonly string[] =>
  isLevelTable(section)
    ? [section.heads, ...section.rows].flatMap(cellsOf)
    : isBonusList(section)
      ? [section.intro, ...section.bonuses.flatMap(({ title, says }) => [title, says])]
      : section.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items));

describe("the public page about Teams", () => {
  it("is in the sitemap in each of the game's 21 languages", () => {
    expect(sitemap().map(({ url }) => url).filter((url) => url.endsWith("/teams"))).toEqual(URLS);
  });

  it("has in every language its own title and description, itself as canonical, all 21 versions with x-default, and its sharing image", async () => {
    const alternates = { ...Object.fromEntries(LANGUAGES.map((code, at) => [code, URLS[at]])), "x-default": URLS[0] };
    for (const [index, locale] of LANGUAGES.entries()) {
      const head = await route.generateMetadata(params(locale));
      const { shareImageAlt: alt, ...messages } = teamsPageMessagesOf(locale);
      const [title, description] = [messages.title, messages.description].map((text) => text.replace("{site}", "Domino Poker"));
      expect(head.title, locale).toEqual({ absolute: title });
      expect(head.description, locale).toBe(description);
      expect(head.alternates, locale).toEqual({ canonical: URLS[index], languages: alternates });
      expect(head.openGraph, locale).toMatchObject({ url: URLS[index], title, description, siteName: "Domino Poker" });
      expect(head.openGraph?.images, locale).toEqual([{ url: "https://domino-poker.com/images/teams-open-graph.jpg", width: 1200, height: 630, alt }]);
      expect(head.robots, locale).toBeUndefined();
    }
  });

  it("says in English, under one h1, what a team is, what it gives, that its coins are play money, and the rules", async () => {
    const markup = await page("en");
    expect(tags(markup, "h1")).toEqual(["Teams"]);
    expect(headings(markup)).toEqual(["Ten players, one crest", "One bank for all", "A crystal that pays every day", "Bonuses nobody can buy", "Above all teams", "Contents", "The team", "Joining", "Bank", "Requests", "Crystal", "What each level costs and pays", "Bonuses", "Crystal Eye", "Who can deposit and invest", "Leader", "Leaving", "Disbanding", "Rating"]);
    const [, lead, crest, bank, crystal, bonuses, rank, coins] = tags(mainOf(markup), "p");
    expect([lead, crest, bank, crystal, bonuses, rank, coins]).toEqual([
      "In Domino Poker up to 10 players can form a team. They share a bank of coins and a crystal that grows and opens bonuses for all of them.",
      "Found your own team or join one.",
      "Anyone can put coins in.",
      "Grow it together.",
      "The crystal opens one with each level from 21 on.",
      "Climb past the other teams together.",
      "The coins are play money. They cannot be bought or sold and have no value outside the game."
    ]);
    // The lead says it by the configuration, the titles in words.
    expect(TEAM_CONFIG.maxMembers).toBe(10);
  });

  it("says in every language the whole document, nothing left blank, and links each section of the rules from its contents", async () => {
    for (const locale of LANGUAGES) {
      const markup = await page(locale);
      const { lead, coins, scenes } = teamsPage(locale);
      const sections = teamRules(teamTexts(locale), locale);
      expect(tags(markup, "h1"), locale).toEqual([TEAMS_NAME]);
      expect(headings(markup), locale).toEqual([...scenes.map(({ title }) => title.join(" ")), teamsPageMessagesOf(locale).contents, ...sections.map(({ title }) => title)]);
      const main = textsIn(mainOf(markup));
      expect(main, locale).toEqual(expect.arrayContaining([lead, coins, ...scenes.map(({ more }) => more), ...sections.flatMap(saidBy)]));
      expect(main.join("\n"), locale).not.toMatch(/[{}|]/u);
      const toc = /<nav class="publicToc"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "";
      expect(linksIn(toc).map((link) => link.href), locale).toEqual(sections.map(({ id }) => `#${id}`));
      for (const { id } of sections) expect(markup.split(`id="${id}"`).length - 1, `${locale} ${id}`).toBe(1);
    }
  });

  it("says of each bonus its name, its level and what it does, and of the Eye who sees what", async () => {
    const terms = (markup: string) => [...markup.matchAll(/<dt>([\s\S]*?)<\/dt><dd>([\s\S]*?)<\/dd>/gu)].map(([, name, says]) => [unescape(name!), unescape(says!)]);
    for (const locale of LANGUAGES) {
      const { bonuses } = teamRules(teamTexts(locale), locale).find(isBonusList)!;
      expect(terms(mainOf(await page(locale))), locale).toEqual(bonuses.map(({ title, says }) => [title, says]));
    }
    const english = terms(mainOf(await page("en")));
    expect([english.length, english[0]![0], english[9]![0]]).toEqual([10, "Frozen Crest, level 21", "Crystal Eye, level 30"]);
  });

  it("has what each level of the crystal costs, asks and pays as a table, named as its section and with heads for its columns and its rows, in every language", async () => {
    for (const locale of LANGUAGES) {
      const table = teamRules(teamTexts(locale), locale).find(isLevelTable)!;
      const main = mainOf(await page(locale));
      const [whole, ...others] = [...main.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gu)].map(([markup]) => markup);
      expect(others, locale).toEqual([]);
      expect(unescape(/ aria-label="([^"]*)"/u.exec(whole!)?.[1] ?? ""), locale).toBe(table.title);
      const [heads = "", ...rows] = tags(whole!, "tr");
      expect([...heads.matchAll(/<th scope="col">([^<]*)<\/th>/gu)].map(([, text]) => unescape(text!)), locale).toEqual(cellsOf(table.heads));
      expect(rows.map((row) => [...tags(row, "th"), ...tags(row, "td")]), locale).toEqual(table.rows.map(cellsOf));
      expect(rows.every((row) => row.startsWith('<th scope="row">')), locale).toBe(true);
    }
  });

  it("tells every scene of the game's own presentation, each with its words and a still picture as large as the page says", async () => {
    for (const locale of LANGUAGES) {
      const t = teamTexts(locale);
      const { scenes } = teamsPage(locale);
      expect(scenes.map(({ title, more }) => [title.join("|"), more]), locale).toEqual(SCENES.map(({ words }) => words(t)));
      const { crestImageAlt, bankImageAlt, crystalImageAlt, bonusesImageAlt, rankImageAlt } = teamsPageMessagesOf(locale);
      const shown = [...mainOf(await page(locale)).matchAll(/<img\s[^>]*src="\/assets[^>]*>/gu)].map(([tag]) => unescape(/ alt="([^"]*)"/u.exec(tag)?.[1] ?? ""));
      expect(shown, locale).toEqual([crestImageAlt, bankImageAlt, crystalImageAlt, bonusesImageAlt, rankImageAlt]);
    }
    const markup = mainOf(await page("en"));
    expect(teamsPage("en").scenes.map(({ picture }) => /page\/(\w+)\.webp$/u.exec(picture.src)?.[1])).toEqual(["crest", "bank", "crystal", "bonuses", "rank"]);
    for (const { picture } of teamsPage("en").scenes) {
      expect(markup).toContain(`<img src="${picture.src}" width="${picture.width}" height="${picture.height}"`);
      const bytes = readFileSync(new URL(`../../public${picture.src}`, import.meta.url));
      // On clear ground: the extended form of WebP, which says its size in 24 bits, less one.
      expect(bytes.toString("ascii", 12, 16), picture.src).toBe("VP8X");
      expect([bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1], picture.src).toEqual([picture.width, picture.height]);
    }
    expect(markup).not.toMatch(/\.avif|<video/u);
  });

  it("shows one picture of the real screen, in two sizes, described and captioned in the page's language", async () => {
    for (const locale of LANGUAGES) {
      const main = mainOf(await page(locale));
      const figures = [.../<figure[\s\S]*<\/figure>/u.exec(main)![0].matchAll(/<img\s[^>]*>/gu)].map((match) => unescape(match[0]));
      const { tableImageAlt, tableImageCaption } = teamsPageMessagesOf(locale);
      expect(figures, locale).toHaveLength(1);
      expect(figures[0], locale).toContain('srcSet="/images/teams-800.webp 800w, /images/teams-1440.webp 1440w"');
      expect(figures[0], locale).toContain(`alt="${tableImageAlt}"`);
      expect(tags(main, "figcaption"), locale).toEqual([tableImageCaption]);
    }
  });

  it("leads into the game, to Teams, by the first and the last link of the page, in its language", async () => {
    for (const locale of LANGUAGES) {
      const { play } = teamsPageMessagesOf(locale);
      const way = { href: `/${TEAMS_HASH}`, hreflang: null, text: play };
      const links = linksIn(mainOf(await page(locale)));
      expect([links[0], links.at(-1)], locale).toEqual([way, way]);
      expect(links.filter(({ href }) => href === way.href), locale).toHaveLength(2);
    }
  });

  it("links to each of its 20 other languages, each named as that language names itself", async () => {
    const names = getAppStrings("en");
    for (const locale of LANGUAGES) {
      const menu = /<details class="publicLangMenu">([\s\S]*?)<\/details>/u.exec(await page(locale))?.[1] ?? "";
      expect(linksIn(menu), locale).toEqual(locales.filter(({ code }) => code !== locale).map(({ code, labelKey }) => ({ href: `/${code}/teams`, hreflang: code, text: names[labelKey] })));
    }
  });

  it("is named by the game's own name in the navigation of every language, before the pages of the league and the games", async () => {
    const own = (locale: string) => ({ href: `/${locale}/teams`, hreflang: null, text: TEAMS_NAME });
    for (const locale of LANGUAGES) expect(navOf(await page(locale)).slice(-3), locale).toEqual([own(locale), { href: `/${locale}/league`, hreflang: null, text: leagueTexts(locale)("title") }, { href: `/${locale}/daily-pyramid`, hreflang: null, text: "Daily Pyramid" }]);
    for (const locale of ["en", "lv"] as const) {
      expect(getPublicChrome(locale).nav.teams, locale).toBe(TEAMS_NAME);
      expect(navOf(await html(home.default, locale)), locale).toContainEqual(own(locale));
    }
  });

  it("says nothing of what a team does not have yet", async () => {
    const all = async (locale: string): Promise<string> => {
      const { title, description } = await route.generateMetadata(params(locale));
      return [JSON.stringify(title), description, mainOf(await page(locale))].join("\n").toLowerCase();
    };
    expect(await all("en")).not.toMatch(/soon/u);
  });

  it("leaves no English in another language's page", async () => {
    const english = new Set(textsIn(await page("en")));
    const names = getAppStrings("en");
    const shared = new Set<string>(["Domino Poker", TEAMS_NAME, "Daily Pyramid", "Crystal Eye", ...locales.map((entry) => names[entry.labelKey])]);
    for (const locale of LANGUAGES.filter((code) => code !== "en")) {
      const same = textsIn(await page(locale)).filter((text) => english.has(text) && !shared.has(text) && /\p{L}/u.test(text));
      // A bank is a bank in more languages than one, a level is one in Dutch, and a rating in Polish.
      const alike = ["Bank", "Level", "Rating", ...CRYSTAL_BONUSES.map(({ name, level }) => `${name}, level ${level}`)];
      expect(same.filter((text) => !alike.includes(text)), locale).toEqual([]);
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
