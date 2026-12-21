import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect } from "vitest";

/**
 * What the tests of a public page written in every language of the game share: the
 * languages and the site's own addresses, written out, and how a page's HTML is read
 * the way a visitor and a crawler get it.
 *
 * Not a `*.test.ts` file: each of those tests loads the site's modules anew under the
 * build switches it is about.
 */

/** The game's 21 languages, written out: the anchor the registry is held against. */
export const LANGUAGES = ["en", "lv", "et", "lt", "pl", "de", "fr", "es", "sv", "no", "fi", "da", "it", "nl", "cs", "uk", "ro", "pt", "sk", "hu", "be"] as const;

/** The addresses the site had before the page: they stay as they were, whatever parts of the game a build has. */
export const SITE_URLS = [
  "https://domino-poker.com/",
  ...["en", "lv"].flatMap((code) => ["", "/rules", "/how-to-play", "/strategy", "/about"].map((slug) => `https://domino-poker.com/${code}${slug}`))
];

export const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

export async function html(page: (props: { params: Promise<{ locale: string }> }) => Promise<ReactElement>, locale: string): Promise<string> {
  return renderToStaticMarkup(await page(params(locale)));
}

/** Next.js marks a 404 this way: the page asked for `notFound()`. */
export const NOT_FOUND = expect.objectContaining({ digest: expect.stringContaining("404") });

export const tags = (markup: string, tag: string): string[] =>
  [...markup.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gu"))].map((match) => unescape(match[1] ?? ""));
export const unescape = (text: string): string =>
  text.replace(/&#x27;/gu, "'").replace(/&quot;/gu, '"').replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&amp;/gu, "&");
/** The text a reader sees: what stands between the tags, scripts aside. */
export const textsIn = (markup: string): string[] =>
  [...markup.replace(/<script[\s\S]*?<\/script>/gu, "").matchAll(/>([^<]+)</gu)].map((match) => unescape(match[1] ?? "").trim()).filter((text) => text !== "");
export const numbersIn = (text: string): number[] => [...new Set((text.match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);
export const mainOf = (markup: string): string => /<main[^>]*>([\s\S]*)<\/main>/u.exec(markup)?.[1] ?? "";
export const linksIn = (markup: string): { href: string; hreflang: string | null; text: string }[] =>
  [...markup.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gu)].map((match) => ({
    href: /href="([^"]*)"/u.exec(match[1] ?? "")?.[1] ?? "",
    hreflang: /hrefLang="([^"]*)"/u.exec(match[1] ?? "")?.[1] ?? null,
    text: unescape(match[2] ?? "")
  }));
