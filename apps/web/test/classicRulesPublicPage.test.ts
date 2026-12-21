import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Classic Domino's public rules page (J24) as a visitor and a crawler get it:
 * the addresses in the sitemap, the page's head and its HTML, in a build with
 * Classic on, and nothing of it in a build without.
 *
 * The switch is read when the modules load, as in a build, so each case loads
 * the site's modules anew under the switch it is about.
 */

/** The game's 21 languages, written out: the anchor the registry is held against. */
const LANGUAGES = ["en", "lv", "et", "lt", "pl", "de", "fr", "es", "sv", "no", "fi", "da", "it", "nl", "cs", "uk", "ro", "pt", "sk", "hu", "be"] as const;

const RULES_URLS = LANGUAGES.map((code) => `https://domino-poker.com/${code}/classic-domino-rules`);

/** The addresses the site had before the page: they stay as they were, with Classic on or off. */
const SITE_URLS = [
  "https://domino-poker.com/",
  ...["en", "lv"].flatMap((code) => ["", "/rules", "/how-to-play", "/strategy", "/about"].map((slug) => `https://domino-poker.com/${code}${slug}`))
];

async function site(classicMode: "on" | "") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", classicMode);
  const [sitemap, registry, pages, publicPage, shell, route, home, i18n, texts, pageTexts, rulesPage] = await Promise.all([
    import("../app/sitemap"),
    import("../lib/publicDocuments"),
    import("../lib/publicPages"),
    import("../lib/publicPage"),
    import("../lib/publicShell"),
    import("../app/(public)/[locale]/classic-domino-rules/page"),
    import("../app/(public)/[locale]/page"),
    import("../lib/i18n"),
    import("../lib/classic/texts"),
    import("../lib/classic/pageTexts"),
    import("../lib/classic/rulesPage")
  ]);
  return { sitemap: sitemap.default, registry, pages, publicPage, shell, route, home, i18n, texts, pageTexts, rulesPage };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

async function html(page: (props: { params: Promise<{ locale: string }> }) => Promise<ReactElement>, locale: string): Promise<string> {
  return renderToStaticMarkup(await page(params(locale)));
}

/** Next.js marks a 404 this way: the page asked for `notFound()`. */
const NOT_FOUND = expect.objectContaining({ digest: expect.stringContaining("404") });

const tags = (markup: string, tag: string): string[] =>
  [...markup.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gu"))].map((match) => unescape(match[1] ?? ""));
const unescape = (text: string): string =>
  text.replace(/&#x27;/gu, "'").replace(/&quot;/gu, '"').replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&amp;/gu, "&");
/** The text a reader sees: what stands between the tags, scripts aside. */
const textsIn = (markup: string): string[] =>
  [...markup.replace(/<script[\s\S]*?<\/script>/gu, "").matchAll(/>([^<]+)</gu)].map((match) => unescape(match[1] ?? "").trim()).filter((text) => text !== "");
const numbersIn = (text: string): number[] => [...new Set((text.match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);
const mainOf = (markup: string): string => /<main[^>]*>([\s\S]*)<\/main>/u.exec(markup)?.[1] ?? "";
const linksIn = (markup: string): { href: string; hreflang: string | null; text: string }[] =>
  [...markup.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gu)].map((match) => ({
    href: /href="([^"]*)"/u.exec(match[1] ?? "")?.[1] ?? "",
    hreflang: /hrefLang="([^"]*)"/u.exec(match[1] ?? "")?.[1] ?? null,
    text: unescape(match[2] ?? "")
  }));

describe("Classic Domino's public rules page, in a build with Classic on", () => {
  it("is in the sitemap in each of the game's 21 languages, beside the addresses the site had", async () => {
    const { sitemap } = await site("on");
    const urls = sitemap().map((entry) => entry.url);
    expect([...urls].sort()).toEqual([...SITE_URLS, ...RULES_URLS].sort());
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("is one more document of the registry in every language, and the registry stays whole", async () => {
    const { registry, pages, i18n } = await site("on");
    expect(i18n.locales.map((entry) => entry.code)).toEqual([...LANGUAGES]);
    expect(pages.PUBLIC_PAGES).toEqual(["home", "rules", "howToPlay", "strategy", "about", "classicRules"]);
    const rules = registry.PUBLIC_DOCUMENTS.filter((doc) => doc.page === "classicRules");
    expect(rules.map((doc) => doc.url)).toEqual(RULES_URLS);
    expect(rules.map((doc) => doc.locale)).toEqual([...LANGUAGES]);
    expect(registry.PUBLIC_DOCUMENTS).toHaveLength(SITE_URLS.length - 1 + RULES_URLS.length);
    expect(registry.validatePublicDocuments(registry.PUBLIC_DOCUMENTS)).toEqual([]);
  });

  it("is prerendered at exactly those 21 addresses", async () => {
    const { route } = await site("on");
    expect(route.generateStaticParams()).toEqual(LANGUAGES.map((locale) => ({ locale })));
  });

  it("has in every language its own title and description, itself as canonical, and all 21 versions with x-default as alternates", async () => {
    const { route, pageTexts } = await site("on");
    const heads: Metadata[] = [];
    for (const [index, locale] of LANGUAGES.entries()) {
      const head = await route.generateMetadata(params(locale));
      heads.push(head);
      const own = pageTexts.classicPageMessagesOf(locale);
      expect(head.title, locale).toEqual({ absolute: own.title });
      expect(head.description, locale).toBe(own.description);
      expect(head.description?.length, locale).toBeGreaterThanOrEqual(50);
      expect(head.description?.length, locale).toBeLessThanOrEqual(160);
      expect(head.alternates?.canonical, locale).toBe(RULES_URLS[index]);
      expect(head.alternates?.languages, locale).toEqual({
        ...Object.fromEntries(LANGUAGES.map((code, at) => [code, RULES_URLS[at]])),
        "x-default": RULES_URLS[0]
      });
      expect(head.openGraph, locale).toMatchObject({ url: RULES_URLS[index], title: own.title, description: own.description, siteName: "Domino Poker" });
      expect(head.openGraph?.images, locale).toEqual([
        { url: "https://domino-poker.com/images/classic-domino-open-graph.jpg", width: 1200, height: 630, alt: own.shareImageAlt }
      ]);
      expect(head.robots, locale).toBeUndefined();
    }
    expect(new Set(heads.map((head) => JSON.stringify(head.title))).size).toBe(LANGUAGES.length);
    expect(new Set(heads.map((head) => head.description)).size).toBe(LANGUAGES.length);
  });

  it("says in English, under one h1, the rules with the numbers the game is played by", async () => {
    const { route } = await site("on");
    const markup = await html(route.default, "en");
    expect(tags(markup, "h1")).toEqual(["Classic Domino rules"]);
    expect(tags(markup, "h2")).toEqual([
      "Contents",
      "The game",
      "The deal",
      "Who starts",
      "A turn",
      "How a round ends",
      "Points and places",
      "Open rooms",
      "Entry fee and pot",
      "Classic Domino leaderboard"
    ]);
    const main = textsIn(mainOf(markup)).join("\n");
    expect(main).toContain(`Tiles in the set: ${CLASSIC_CONFIG.handSize * 4}. Each of the four players is dealt ${CLASSIC_CONFIG.handSize}.`);
    expect(main).toContain(`the player holding ${CLASSIC_CONFIG.openingTile.side1}-${CLASSIC_CONFIG.openingTile.side2} starts`);
    expect(main).toContain(`from ${CLASSIC_CONFIG.target.min} to ${CLASSIC_CONFIG.target.max}, in steps of ${CLASSIC_CONFIG.target.step}`);
    // The lead names the points one chooses from, as the rules below it do; not the one target the lobby starts at.
    expect(tags(mainOf(markup), "p")[0]).toContain(`play to the points you choose, from ${CLASSIC_CONFIG.target.min} to ${CLASSIC_CONFIG.target.max},`);
    expect(main).not.toMatch(/play to \d+ points/u);
    expect(main).toContain(`after a countdown: ${CLASSIC_CONFIG.countdownMs / 1000} seconds.`);
    expect(main).toContain(`Time for a turn: ${CLASSIC_CONFIG.turnMs / 1000} seconds.`);
    expect(main).toContain(`After ${CLASSIC_CONFIG.idleMarkAfterTimeouts} missed turns in a row you are marked (A)`);
    expect(main).toContain(`share the pot: ${CLASSIC_CONFIG.potSharePercent.first}% and ${CLASSIC_CONFIG.potSharePercent.second}%.`);
    expect(main).toContain(`Rated games needed to appear here: ${classic.CLASSIC_LEADERBOARD_MIN_GAMES}.`);
    expect(main).toContain("All four pass in a row: the round is blocked, and the lowest hand wins.");
  });

  it("says in every language the whole document: one h1, every section under its heading, nothing left blank", async () => {
    const { route, texts, rulesPage, pageTexts } = await site("on");
    for (const locale of LANGUAGES) {
      const markup = await html(route.default, locale);
      const page = rulesPage.classicRulesPage(locale);
      expect(tags(markup, "h1"), locale).toEqual([texts.classicTexts(locale)("guideTitle")]);
      expect(tags(markup, "h2"), locale).toEqual([pageTexts.classicPageMessagesOf(locale).contents, ...page.sections.map((section) => section.title)]);
      const main = textsIn(mainOf(markup));
      expect(main, locale).toContain(page.lead);
      for (const section of page.sections) {
        for (const block of section.blocks) {
          for (const text of block.kind === "text" ? [block.text] : block.items) expect(main, `${locale} ${section.id}`).toContain(text);
        }
      }
      expect(main.join("\n"), locale).not.toMatch(/[{}]/u);
      expect(numbersIn(main.join("\n")), locale).toEqual(numbersIn(textsIn(mainOf(await html(route.default, "en"))).join("\n")));
    }
  });

  it("shows one picture of the Classic Domino table, in two sizes with its real shape, described and captioned in the page's language", async () => {
    const { route, pageTexts } = await site("on");
    const pictures: string[] = [];
    for (const locale of LANGUAGES) {
      const main = mainOf(await html(route.default, locale));
      const own = pageTexts.classicPageMessagesOf(locale);
      const images = [...main.matchAll(/<img\s[^>]*>/gu)].map((match) => match[0]);
      expect(images, locale).toHaveLength(1);
      const attribute = (name: string): string | undefined => new RegExp(` ${name}="([^"]*)"`, "u").exec(images[0] ?? "")?.[1];
      expect(attribute("src"), locale).toBe("/images/classic-domino-table-1440.webp");
      expect(attribute("srcSet"), locale).toBe("/images/classic-domino-table-800.webp 800w, /images/classic-domino-table-1440.webp 1440w");
      expect(attribute("sizes"), locale).toBe("(max-width: 720px) 100vw, 640px");
      expect([attribute("width"), attribute("height")], locale).toEqual(["1440", "757"]);
      expect(attribute("loading"), locale).toBe("lazy");
      expect(unescape(attribute("alt") ?? ""), locale).toBe(own.tableImageAlt);
      expect(tags(main, "figcaption"), locale).toEqual([own.tableImageCaption]);
      expect(own.tableImageAlt, locale).not.toBe(own.tableImageCaption);
      expect(own.tableImageAlt, locale).not.toBe(own.shareImageAlt);
      pictures.push(own.tableImageAlt);
    }
    expect(new Set(pictures).size).toBe(LANGUAGES.length);
  });

  it("links every section from its table of contents", async () => {
    const { route, rulesPage } = await site("on");
    const markup = await html(route.default, "lv");
    const ids = rulesPage.classicRulesPage("lv").sections.map((section) => section.id);
    const toc = /<nav class="publicToc"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1] ?? "";
    expect(linksIn(toc).map((link) => link.href)).toEqual(ids.map((id) => `#${id}`));
    for (const id of ids) expect(markup.split(`id="${id}"`).length - 1, id).toBe(1);
  });

  it("leads into the game by a visible link in the page's language", async () => {
    const { route, pageTexts } = await site("on");
    for (const locale of LANGUAGES) {
      const main = mainOf(await html(route.default, locale));
      const label = pageTexts.classicPageTexts(locale)("play", { game: "Classic Domino" });
      expect(label, locale).toContain("Classic Domino");
      expect(linksIn(main).filter((link) => link.href === "/#classic"), locale).toEqual([{ href: "/#classic", hreflang: null, text: label }]);
    }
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
          .map((entry) => ({ href: `/${entry.code}/classic-domino-rules`, hreflang: entry.code, text: names[entry.labelKey] }))
      );
    }
  });

  it("stands in the site's navigation in English and Latvian, where the site's other pages are written", async () => {
    const { route, home } = await site("on");
    const nav = (markup: string) => /<nav class="publicNav"[^>]*>([\s\S]*?)<\/nav>/u.exec(markup)?.[1];
    expect(linksIn(nav(await html(route.default, "en")) ?? "")).toEqual([
      { href: "/en", hreflang: null, text: "Overview" },
      { href: "/en/rules", hreflang: null, text: "Rules" },
      { href: "/en/how-to-play", hreflang: null, text: "How to play" },
      { href: "/en/strategy", hreflang: null, text: "Strategy" },
      { href: "/en/about", hreflang: null, text: "About" },
      { href: "/en/classic-domino-rules", hreflang: null, text: "Classic Domino rules" }
    ]);
    expect(nav(await html(route.default, "en"))).toContain('href="/en/classic-domino-rules" aria-current="page"');
    expect(linksIn(nav(await html(route.default, "lv")) ?? "").map((link) => link.href)).toContain("/lv/classic-domino-rules");
    // The site's own pages lead to it, too.
    expect(linksIn(nav(await html(home.default, "lv")) ?? "").at(-1)).toEqual({
      href: "/lv/classic-domino-rules",
      hreflang: null,
      text: "Classic Domino noteikumi"
    });
    // A language the site's other pages are not written in has no navigation to them.
    expect(nav(await html(route.default, "de"))).toBeUndefined();
  });

  it("names its navigation link as the page itself is headed", async () => {
    const { shell, registry, texts } = await site("on");
    for (const locale of ["en", "lv"] as const) {
      const doc = registry.findPublicDocument(locale, "classicRules");
      expect(shell.shellNav(doc!)?.items.at(-1)?.label).toBe(texts.classicTexts(locale)("guideTitle"));
    }
  });

  it("leaves no English in another language's page", async () => {
    const { route, i18n } = await site("on");
    const english = new Set(textsIn(await html(route.default, "en")));
    // What every language says alike: the site's name, and the languages' own names.
    const names = i18n.getAppStrings("en");
    const shared = new Set<string>(["Domino Poker", ...i18n.locales.map((entry) => names[entry.labelKey])]);
    for (const locale of LANGUAGES.filter((code) => code !== "en")) {
      const left = textsIn(await html(route.default, locale)).filter((text) => english.has(text) && !shared.has(text));
      expect(left, locale).toEqual([]);
    }
  });

  it("describes itself to machines as the page it is, in its language, and claims no game entity it does not describe", async () => {
    const { route } = await site("on");
    for (const [index, locale] of LANGUAGES.entries()) {
      const markup = await html(route.default, locale);
      const blocks = tags(markup, "script").map((block) => JSON.parse(block.replace(/\\u003c/gu, "<")) as Record<string, unknown>);
      const head = await route.generateMetadata(params(locale));
      expect(blocks, locale).toEqual([
        {
          "@context": "https://schema.org",
          "@type": "WebPage",
          "@id": `${RULES_URLS[index]}#webpage`,
          url: RULES_URLS[index],
          name: (head.title as { absolute: string }).absolute,
          description: head.description,
          inLanguage: locale
        }
      ]);
    }
  });

  it("makes each of the game's languages a language of the public pages, and no other", async () => {
    const { publicPage } = await site("on");
    for (const locale of LANGUAGES) expect(publicPage.isPublicLocale(locale), locale).toBe(true);
    for (const locale of ["xx", "EN", "en-GB", ""]) expect(publicPage.isPublicLocale(locale), locale).toBe(false);
  });

  it("is a 404 in a language the game does not have", async () => {
    const { route } = await site("on");
    await expect(route.default(params("xx"))).rejects.toEqual(NOT_FOUND);
    await expect(route.generateMetadata(params("xx"))).rejects.toEqual(NOT_FOUND);
  });
});

describe("Classic Domino's public rules page, in a build without Classic", () => {
  it("is not in the sitemap: the site's addresses are the ones it had", async () => {
    const { sitemap } = await site("");
    expect(sitemap().map((entry) => entry.url).sort()).toEqual([...SITE_URLS].sort());
  });

  it("is no document of the registry, and is built at no address", async () => {
    const { registry, pages, route } = await site("");
    expect(pages.PUBLIC_PAGES).toEqual(["home", "rules", "howToPlay", "strategy", "about"]);
    expect(registry.PUBLIC_DOCUMENTS.map((doc) => doc.url).sort()).toEqual(SITE_URLS.slice(1).sort());
    expect(registry.PUBLIC_DOCUMENTS.filter((doc) => doc.page === "classicRules")).toEqual([]);
    expect(route.generateStaticParams()).toEqual([]);
  });

  it("leaves the public pages their two languages", async () => {
    const { publicPage } = await site("");
    expect(LANGUAGES.filter((locale) => publicPage.isPublicLocale(locale))).toEqual(["en", "lv"]);
    // Asked of a registry of its own, it answers by that registry.
    expect(publicPage.isPublicLocale("lv", [])).toBe(false);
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
      const whole = await html(home.default, locale);
      // The lobby's picture is production's lobby, which has Classic Domino's plate, and
      // its description says what the picture shows. Nothing else of the page names the game.
      expect(whole.match(/ alt="[^"]*Classic Domino[^"]*"/gu), locale).toHaveLength(1);
      const markup = whole.replace(/ alt="[^"]*"/gu, "");
      expect(markup, locale).not.toContain("classic");
      expect(markup, locale).not.toContain("Classic");
      expect(markup, locale).toContain('class="publicLangLink"');
      expect(markup, locale).not.toContain("publicLangMenu");
    }
  });

  it("is switched on by the word the client's other switches take, and by nothing else", async () => {
    for (const value of ["ON", " on "] as const) {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", value);
      expect((await import("../lib/publicPages")).PUBLIC_PAGES).toContain("classicRules");
    }
    for (const value of ["1", "true", "off"] as const) {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", value);
      expect((await import("../lib/publicPages")).PUBLIC_PAGES).not.toContain("classicRules");
    }
  });
});
