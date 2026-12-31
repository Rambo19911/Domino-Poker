import { cup } from "@domino-poker/shared";
import type { Metadata } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";

import { leagueTexts } from "../lib/league/texts";
import { LANGUAGES, NOT_FOUND, SITE_URLS, html, linksIn, mainOf, params, tags, textsIn } from "./publicPageKit";

/**
 * The public page about the Weekly Cup as a visitor and a crawler get it: the
 * addresses in the sitemap, the page's head and its HTML, in a build with the
 * cup on, and nothing of it in a build without. And the builds there are: with
 * and without the cup, each without Classic Domino, with it, and with All Fives too.
 *
 * The switches are read when the modules load, as in a build, so each case
 * loads the site's modules anew under the switches it is about.
 */

const CONFIG = cup.CUP_CONFIG;

const urlsOf = (slug: string): string[] => LANGUAGES.map((code) => `https://domino-poker.com/${code}/${slug}`);
const CUP_URLS = urlsOf("weekly-cup");
/** Every build has these. */
const EVERY_BUILDS_URLS = [...urlsOf("teams"), ...urlsOf("league"), ...urlsOf("daily-pyramid")];
const CLASSIC_URLS = urlsOf("classic-domino-rules");
const FIVES_URLS = urlsOf("all-fives-rules");

type Switch = "on" | "";

async function site(cupMode: Switch, classicMode: Switch = "", fivesMode: Switch = "") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CUP_MODE", cupMode);
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", classicMode);
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", fivesMode);
  const [sitemap, registry, pages, publicPage, shell, route, classicRoute, fivesRoute, home, i18n, texts, pageTexts, rulesPage] = await Promise.all([
    import("../app/sitemap"),
    import("../lib/publicDocuments"),
    import("../lib/publicPages"),
    import("../lib/publicPage"),
    import("../lib/publicShell"),
    import("../app/(public)/[locale]/weekly-cup/page"),
    import("../app/(public)/[locale]/classic-domino-rules/page"),
    import("../app/(public)/[locale]/all-fives-rules/page"),
    import("../app/(public)/[locale]/page"),
    import("../lib/i18n"),
    import("../lib/cup/texts"),
    import("../lib/cup/pageTexts"),
    import("../lib/cup/rulesPage")
  ]);
  return { sitemap: sitemap.default, registry, pages, publicPage, shell, route, classicRoute, fivesRoute, home, i18n, texts, pageTexts, rulesPage };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.useRealTimers();
});

const navOf = (markup: string): string | undefined => /<nav class="publicNav"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1];
const factsOf = (markup: string): string[][] =>
  [...markup.matchAll(/<div class="publicFact"><dt>([\s\S]*?)<\/dt><dd>([\s\S]*?)<\/dd><\/div>/gu)].map((match) => [match[1] ?? "", match[2] ?? ""]);

describe("the Weekly Cup's public page, in a build with the cup on", () => {
  it("is in the sitemap in each of the game's 21 languages, beside the addresses the site had", async () => {
    const { sitemap } = await site("on");
    const urls = sitemap().map((entry) => entry.url);
    expect([...urls].sort()).toEqual([...SITE_URLS, ...EVERY_BUILDS_URLS, ...CUP_URLS].sort());
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("is one more document of the registry in every language, and the registry stays whole", async () => {
    const { registry, pages, i18n } = await site("on");
    expect(i18n.locales.map((entry) => entry.code)).toEqual([...LANGUAGES]);
    expect(pages.PUBLIC_PAGES).toEqual(["home", "rules", "howToPlay", "strategy", "about", "teams", "league", "dailyPyramid", "weeklyCup"]);
    const own = registry.PUBLIC_DOCUMENTS.filter((doc) => doc.page === "weeklyCup");
    expect(own.map((doc) => doc.url)).toEqual(CUP_URLS);
    expect(own.map((doc) => doc.locale)).toEqual([...LANGUAGES]);
    expect(registry.writtenIn("weeklyCup")).toEqual([...LANGUAGES]);
    expect(registry.PUBLIC_DOCUMENTS).toHaveLength(SITE_URLS.length - 1 + EVERY_BUILDS_URLS.length + CUP_URLS.length);
    expect(registry.validatePublicDocuments(registry.PUBLIC_DOCUMENTS)).toEqual([]);
  });

  it("is prerendered at exactly those 21 addresses", async () => {
    const { route, classicRoute } = await site("on");
    expect(route.generateStaticParams()).toEqual(LANGUAGES.map((locale) => ({ locale })));
    // The cup's switch builds the cup's page, and no other.
    expect(classicRoute.generateStaticParams()).toEqual([]);
  });

  it("has in every language its own title and description, itself as canonical, and all 21 versions with x-default as alternates", async () => {
    const { route, pageTexts, texts } = await site("on");
    const heads: Metadata[] = [];
    for (const [index, locale] of LANGUAGES.entries()) {
      const head = await route.generateMetadata(params(locale));
      heads.push(head);
      const names = { cup: texts.cupTexts(locale)("title"), site: "Domino Poker" };
      const own = pageTexts.cupPageTexts(locale);
      expect(head.title, locale).toEqual({ absolute: own("title", names) });
      expect(head.description, locale).toBe(own("description", names));
      expect(head.description?.length, locale).toBeGreaterThanOrEqual(50);
      expect(head.description?.length, locale).toBeLessThanOrEqual(160);
      expect(head.alternates?.canonical, locale).toBe(CUP_URLS[index]);
      expect(head.alternates?.languages, locale).toEqual({
        ...Object.fromEntries(LANGUAGES.map((code, at) => [code, CUP_URLS[at]])),
        "x-default": CUP_URLS[0]
      });
      expect(head.openGraph, locale).toMatchObject({ url: CUP_URLS[index], title: own("title", names), description: own("description", names), siteName: "Domino Poker" });
      expect(head.openGraph?.images, locale).toEqual([
        { url: "https://domino-poker.com/images/weekly-cup-open-graph.jpg", width: 1200, height: 630, alt: own("shareImageAlt", names) }
      ]);
      expect(head.robots, locale).toBeUndefined();
    }
    expect(heads[0]?.title).toEqual({ absolute: "Weekly Challenge — the Weekly Domino Poker Tournament" });
    expect(heads[1]?.title).toEqual({ absolute: "Nedēļas izaicinājums — iknedēļas Domino Poker turnīrs" });
    expect(new Set(heads.map((head) => JSON.stringify(head.title))).size).toBe(LANGUAGES.length);
    expect(new Set(heads.map((head) => head.description)).size).toBe(LANGUAGES.length);
  });

  it("says in English, under one h1, the facts and the rules with the numbers the cup is played by", async () => {
    const { route } = await site("on");
    const markup = await html(route.default, "en");
    expect(tags(markup, "h1")).toEqual(["Weekly Challenge"]);
    expect(tags(markup, "h2")).toEqual([
      "Contents",
      "The format",
      "How the bracket is built",
      "The runners-up race",
      "Ties",
      "Clocks",
      "Registration, check-in, refunds",
      "If you lose connection, leave or stop playing",
      "Bots",
      "Watching",
      "Fair play",
      "Prizes",
      "If something breaks on our side"
    ]);
    const main = mainOf(markup);
    expect(tags(main, "p")[1]).toBe(
      "Weekly Challenge is the weekly Domino Poker tournament: a live knockout open to every player with an account. The entry fee and the prizes are gold coins, the game's virtual currency with no real-world value."
    );
    const fee = CONFIG.entryFee.toLocaleString("en-GB");
    const guarantee = CONFIG.guarantee.toLocaleString("en-GB");
    expect(factsOf(main).slice(0, 3)).toEqual([
      ["Starts every week", "Saturday 10:00 (Eastern European Time)"],
      ["Prize pool", `${guarantee} guaranteed, plus every entry fee of ${fee} and half of what patrons give.`],
      ["Join this week&#x27;s challenge", `Log in to register. The entry fee is ${fee}.`]
    ]);
    const read = textsIn(main).join("\n");
    const { heats, roundOf, semifinals, final } = CONFIG.roundsByStage;
    expect(read).toContain(`Rounds in a match: heats ${heats}, round-of stages ${roundOf}, semifinals ${semifinals}, final ${final}.`);
    expect(read).toContain(`Minimum number of players: ${CONFIG.minField}.`);
    expect(read).toContain(`Time for a move: ${CONFIG.moveClockMs / 1000}`);
    expect(read).toContain(`The entry fee of ${fee} is taken when you register.`);
    expect(read).toContain(`The pool is the guaranteed ${guarantee} plus every entry fee`);
    expect(read).toContain(`in percent: ${CONFIG.prizeWeights.slice(0, -1).map((weight) => `${weight}%`).join(", ")} and ${CONFIG.prizeWeights.at(-1)}%.`);
    expect(read).toContain("Internet drops");
    // What the arena says of its own screens is not said to a reader who is not in it.
    expect(read).not.toMatch(/this page|on the Overview/u);
    expect(tags(markup, "h2")).not.toContain("When your match ends");
    expect(tags(markup, "h2")).not.toContain("Results");
  });

  it("says in every language the whole document: one h1, the facts, every section under its heading, nothing left blank", async () => {
    const { route, texts, rulesPage, pageTexts } = await site("on");
    for (const locale of LANGUAGES) {
      const markup = await html(route.default, locale);
      const page = rulesPage.cupRulesPage(locale, Date.now());
      expect(tags(markup, "h1"), locale).toEqual([texts.cupTexts(locale)("title")]);
      expect(tags(markup, "h2"), locale).toEqual([pageTexts.cupPageMessagesOf(locale).contents, ...page.sections.map((section) => section.title)]);
      const main = textsIn(mainOf(markup));
      expect(main, locale).toContain(page.lead);
      for (const fact of page.facts.flat()) expect(main, locale).toContain(fact);
      for (const section of page.sections) {
        for (const block of section.blocks) {
          const said = block.kind === "text" ? [block.text] : block.kind === "list" ? block.items : block.terms.flat();
          for (const text of said) expect(main, `${locale} ${section.id}`).toContain(text);
        }
      }
      expect(main.join("\n"), locale).not.toMatch(/[{}]/u);
      expect(markup, locale).not.toContain("<img");
    }
  });

  it("names the day, the hour and the zone of the start whenever it is built, and no date", async () => {
    const { route } = await site("on");
    const starts: string[] = [];
    for (const now of ["2026-01-05T03:00:00Z", "2026-07-11T07:30:00Z", "2026-12-19T08:00:00Z"]) {
      vi.useFakeTimers({ now: Date.parse(now) });
      starts.push(factsOf(mainOf(await html(route.default, "en")))[0]?.[1] ?? "");
    }
    expect(starts).toEqual(Array.from({ length: 3 }, () => "Saturday 10:00 (Eastern European Time)"));
  });

  it("links every section from its table of contents", async () => {
    const { route, rulesPage } = await site("on");
    const markup = await html(route.default, "lv");
    const ids = rulesPage.cupRulesPage("lv", Date.now()).sections.map((section) => section.id);
    const toc = /<nav class="publicToc"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "";
    expect(linksIn(toc).map((link) => link.href)).toEqual(ids.map((id) => `#${id}`));
    for (const id of ids) expect(markup.split(`id="${id}"`).length - 1, id).toBe(1);
  });

  it("leads into the game, at the tournament's own screen, by the first and the last link of the page, in its language", async () => {
    const { route, pageTexts } = await site("on");
    const labels: string[] = [];
    for (const locale of LANGUAGES) {
      const main = mainOf(await html(route.default, locale));
      const label = pageTexts.cupPageMessagesOf(locale).play;
      labels.push(label);
      expect(linksIn(main).filter((link) => link.href === "/#cup"), locale).toEqual([{ href: "/#cup", hreflang: null, text: label }, { href: "/#cup", hreflang: null, text: label }]);
    }
    expect(labels[0]).toBe("Open the tournament in the game");
    expect(new Set(labels).size).toBe(LANGUAGES.length);
  });

  it("links to each of its 20 other languages, each named as that language names itself", async () => {
    const { route, i18n } = await site("on");
    const names = i18n.getAppStrings("en");
    for (const locale of LANGUAGES) {
      const markup = await html(route.default, locale);
      const menu = /<details class="publicLangMenu">([\s\S]*?)<\/details>/u.exec(markup)?.[1] ?? "";
      expect(tags(menu, "summary"), locale).toEqual([i18n.getAppStrings(locale).language]);
      expect(linksIn(menu), locale).toEqual(
        i18n.locales
          .filter((entry) => entry.code !== locale)
          .map((entry) => ({ href: `/${entry.code}/weekly-cup`, hreflang: entry.code, text: names[entry.labelKey] }))
      );
    }
  });

  it("stands in the site's navigation in English and Latvian, where the site's other pages are written", async () => {
    const { route, home } = await site("on");
    expect(linksIn(navOf(await html(route.default, "en")) ?? "")).toEqual([
      { href: "/en", hreflang: null, text: "Overview" },
      { href: "/en/rules", hreflang: null, text: "Rules" },
      { href: "/en/how-to-play", hreflang: null, text: "How to play" },
      { href: "/en/strategy", hreflang: null, text: "Strategy" },
      { href: "/en/about", hreflang: null, text: "About" },
      { href: "/en/teams", hreflang: null, text: "Teams" },
      { href: "/en/league", hreflang: null, text: "Weekly League" },
      { href: "/en/daily-pyramid", hreflang: null, text: "Daily Pyramid" },
      { href: "/en/weekly-cup", hreflang: null, text: "Weekly Challenge" }
    ]);
    expect(navOf(await html(route.default, "en"))).toContain('href="/en/weekly-cup" aria-current="page"');
    // The site's own pages lead to it, too, and its home page tells of the tournament.
    expect(tags(await html(home.default, "en"), "h2")).toContain("The Weekly Challenge");
    expect(linksIn(navOf(await html(home.default, "lv")) ?? "").at(-1)).toEqual({ href: "/lv/weekly-cup", hreflang: null, text: "Nedēļas izaicinājums" });
    // In a language the site's section is not written in, only the pages of every build are beside this one.
    expect(linksIn(navOf(await html(route.default, "de")) ?? "").map((link) => link.href)).toEqual(["/de/teams", "/de/league", "/de/daily-pyramid", "/de/weekly-cup"]);
  });

  it("names its navigation link as the page itself is headed: by the tournament's own name", async () => {
    const { shell, registry, texts } = await site("on");
    for (const locale of ["en", "lv"] as const) {
      const doc = registry.findPublicDocument(locale, "weeklyCup");
      expect(doc, locale).toBeDefined();
      if (doc === undefined) continue;
      expect(shell.shellNav(doc)?.items.at(-1)?.label, locale).toBe(texts.cupTexts(locale)("title"));
      expect(doc.heading, locale).toBe(texts.cupTexts(locale)("title"));
    }
  });

  it("describes itself to machines as the page it is, in its language: no game entity, and no event it could not date", async () => {
    const { route } = await site("on");
    for (const [index, locale] of LANGUAGES.entries()) {
      const markup = await html(route.default, locale);
      const blocks = tags(markup, "script").map((block) => JSON.parse(block.replace(/\\u003c/gu, "<")) as Record<string, unknown>);
      const head = await route.generateMetadata(params(locale));
      expect(blocks, locale).toEqual([
        {
          "@context": "https://schema.org",
          "@type": "WebPage",
          "@id": `${CUP_URLS[index]}#webpage`,
          url: CUP_URLS[index],
          name: (head.title as { absolute: string }).absolute,
          description: head.description,
          inLanguage: locale
        }
      ]);
    }
  });

  it("is a 404 in a language the game does not have", async () => {
    const { route } = await site("on");
    await expect(route.default(params("xx"))).rejects.toEqual(NOT_FOUND);
    await expect(route.generateMetadata(params("xx"))).rejects.toEqual(NOT_FOUND);
  });
});

describe("the Weekly Cup's public page, in a build without the cup", () => {
  it("is not in the sitemap: the site's addresses are the ones it had", async () => {
    const { sitemap } = await site("");
    expect(sitemap().map((entry) => entry.url).sort()).toEqual([...SITE_URLS, ...EVERY_BUILDS_URLS].sort());
  });

  it("is no document of the registry, and is built at no address", async () => {
    const { registry, pages, route } = await site("");
    expect(pages.PUBLIC_PAGES).toEqual(["home", "rules", "howToPlay", "strategy", "about", "teams", "league", "dailyPyramid"]);
    expect(registry.PUBLIC_DOCUMENTS.filter((doc) => doc.page === "weeklyCup")).toEqual([]);
    expect(route.generateStaticParams()).toEqual([]);
  });

  it("is a 404 in every language, with no head of its own", async () => {
    const { route } = await site("");
    for (const locale of LANGUAGES) {
      await expect(route.default(params(locale)), locale).rejects.toEqual(NOT_FOUND);
      await expect(route.generateMetadata(params(locale)), locale).rejects.toEqual(NOT_FOUND);
    }
  });

  it("is linked from none of the site's pages", async () => {
    const { home } = await site("");
    for (const locale of ["en", "lv"]) {
      const markup = await html(home.default, locale);
      expect(linksIn(markup).filter((link) => link.href.includes("weekly-cup") || link.href.includes("#cup")), locale).toEqual([]);
      expect(linksIn(navOf(markup) ?? ""), locale).toHaveLength(8);
      expect(tags(markup, "h2"), locale).not.toContain(locale === "en" ? "The Weekly Challenge" : "Nedēļas izaicinājums");
    }
  });

  it("is switched on by the word the client's other switches take, and by nothing else", async () => {
    for (const value of ["ON", " on "] as const) {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_CUP_MODE", value);
      expect((await import("../lib/publicPages")).PUBLIC_PAGES).toContain("weeklyCup");
    }
    for (const value of ["1", "true", "off"] as const) {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_CUP_MODE", value);
      expect((await import("../lib/publicPages")).PUBLIC_PAGES).not.toContain("weeklyCup");
    }
  });
});

describe("the builds there are: with and without the cup, Classic Domino and All Fives", () => {
  const SITE = ["home", "rules", "howToPlay", "strategy", "about", "teams", "league", "dailyPyramid"];
  const ALWAYS = [...SITE_URLS, ...EVERY_BUILDS_URLS];
  const BUILDS: readonly { cupMode: Switch; classicMode: Switch; fivesMode: Switch; pages: string[]; urls: string[] }[] = [
    { cupMode: "", classicMode: "", fivesMode: "", pages: SITE, urls: ALWAYS },
    { cupMode: "", classicMode: "on", fivesMode: "", pages: [...SITE, "classicRules"], urls: [...ALWAYS, ...CLASSIC_URLS] },
    { cupMode: "", classicMode: "on", fivesMode: "on", pages: [...SITE, "classicRules", "fivesRules"], urls: [...ALWAYS, ...CLASSIC_URLS, ...FIVES_URLS] },
    { cupMode: "on", classicMode: "", fivesMode: "", pages: [...SITE, "weeklyCup"], urls: [...ALWAYS, ...CUP_URLS] },
    // All Fives is a game of Classic Domino's module: without Classic its switch means nothing.
    { cupMode: "on", classicMode: "", fivesMode: "on", pages: [...SITE, "weeklyCup"], urls: [...ALWAYS, ...CUP_URLS] },
    { cupMode: "on", classicMode: "on", fivesMode: "", pages: [...SITE, "classicRules", "weeklyCup"], urls: [...ALWAYS, ...CLASSIC_URLS, ...CUP_URLS] },
    { cupMode: "on", classicMode: "on", fivesMode: "on", pages: [...SITE, "classicRules", "fivesRules", "weeklyCup"], urls: [...ALWAYS, ...CLASSIC_URLS, ...FIVES_URLS, ...CUP_URLS] }
  ];

  it.each(BUILDS)("cup '$cupMode', Classic '$classicMode', All Fives '$fivesMode': the pages, the sitemap and the prerendered addresses agree", async ({ cupMode, classicMode, fivesMode, pages, urls }) => {
    const { sitemap, pages: built, registry, route, classicRoute, fivesRoute } = await site(cupMode, classicMode, fivesMode);
    expect(built.PUBLIC_PAGES).toEqual(pages);
    expect(sitemap().map((entry) => entry.url).sort()).toEqual([...urls].sort());
    expect(registry.validatePublicDocuments(registry.PUBLIC_DOCUMENTS)).toEqual([]);
    expect(route.generateStaticParams()).toHaveLength(cupMode === "on" ? LANGUAGES.length : 0);
    expect(classicRoute.generateStaticParams()).toHaveLength(classicMode === "on" ? LANGUAGES.length : 0);
    expect(fivesRoute.generateStaticParams()).toHaveLength(pages.includes("fivesRules") ? LANGUAGES.length : 0);
    expect(urls).toHaveLength(ALWAYS.length + (pages.length - SITE.length) * LANGUAGES.length);
  });

  it("with both, the navigation names Classic Domino's rules and then the tournament, on each of the two pages and on the site's own", async () => {
    const { route, classicRoute, home } = await site("on", "on");
    const expected = [
      { href: "/en", hreflang: null, text: "Overview" },
      { href: "/en/rules", hreflang: null, text: "Rules" },
      { href: "/en/how-to-play", hreflang: null, text: "How to play" },
      { href: "/en/strategy", hreflang: null, text: "Strategy" },
      { href: "/en/about", hreflang: null, text: "About" },
      { href: "/en/teams", hreflang: null, text: "Teams" },
      { href: "/en/league", hreflang: null, text: "Weekly League" },
      { href: "/en/daily-pyramid", hreflang: null, text: "Daily Pyramid" },
      { href: "/en/classic-domino-rules", hreflang: null, text: "Classic Domino rules" },
      { href: "/en/weekly-cup", hreflang: null, text: "Weekly Challenge" }
    ];
    for (const page of [route.default, classicRoute.default, home.default]) expect(linksIn(navOf(await html(page, "en")) ?? "")).toEqual(expected);
    expect(linksIn(navOf(await html(home.default, "lv")) ?? "").slice(-2).map((link) => link.text)).toEqual(["Classic Domino noteikumi", "Nedēļas izaicinājums"]);
  });

  it("with both, the two pages lead to each other, and to those of every build, in every other language too, each named as it is headed", async () => {
    const { route, classicRoute } = await site("on", "on");
    for (const locale of LANGUAGES.filter((code) => code !== "en" && code !== "lv")) {
      const cupPage = await html(route.default, locale);
      const rulesPage = await html(classicRoute.default, locale);
      const expected = [
        { href: `/${locale}/teams`, hreflang: null, text: "Teams" },
        { href: `/${locale}/league`, hreflang: null, text: leagueTexts(locale)("title") },
        { href: `/${locale}/daily-pyramid`, hreflang: null, text: "Daily Pyramid" },
        { href: `/${locale}/classic-domino-rules`, hreflang: null, text: tags(rulesPage, "h1")[0] },
        { href: `/${locale}/weekly-cup`, hreflang: null, text: tags(cupPage, "h1")[0] }
      ];
      expect(linksIn(navOf(cupPage) ?? ""), locale).toEqual(expected);
      expect(linksIn(navOf(rulesPage) ?? ""), locale).toEqual(expected);
      expect(navOf(cupPage), locale).toContain(`href="/${locale}/weekly-cup" aria-current="page"`);
    }
  });
});
