import { defaultLocale, isLocale, type Locale } from "../i18n";

export interface LocaleClues {
  /** What the player picked on this device. */
  readonly kept: string | null;
  /** The address of the page that was read: a public page stands under its language (`/lv/rules`). Some browsers' add-ons take `document.referrer` away altogether. */
  readonly page: string | undefined;
  /** This site: another site's addresses say nothing. */
  readonly origin: string;
  /** The browser's languages, the dearest first (`navigator.languages`). */
  readonly languages: readonly string[];
}

/** Norwegian is written in two ways, and browsers name the way; the game has one. */
const NORWEGIAN: Readonly<Record<string, Locale>> = { nb: "no", nn: "no" };

/** The language a player is met in before an account says its own. A guess is never kept as a choice. */
export function firstLocale({ kept, page, origin, languages }: LocaleClues): Locale {
  const guesses = [kept ?? "", languageOfPage(page, origin), ...languages.map(languageOf)];
  return guesses.find(isLocale) ?? defaultLocale;
}

function languageOf(tag: string): string {
  const [language = ""] = tag.toLowerCase().split("-");
  return NORWEGIAN[language] ?? language;
}

function languageOfPage(address = "", origin: string): string {
  const [first = ""] = address.startsWith(`${origin}/`) ? address.slice(origin.length + 1).split(/[/?#]/u) : [];
  return first;
}
