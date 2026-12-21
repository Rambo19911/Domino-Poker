// What the public pages' shell shows around a document, as data: the navigation to the
// pages beside it and the links to its other languages. Pure and server-safe; the shell
// (`components/public/PublicPageShell.tsx`) only draws it.

import { getAppStrings, locales, type Locale } from "./i18n";
import { PUBLIC_DOCUMENTS, type PublicDocument } from "./publicDocuments";
import { getPublicChrome } from "./publicNav";
import { SITE_NAME, isIndexedLocale, publicPath } from "./site";

export interface ShellNavItem {
  readonly href: string;
  readonly label: string;
  /** The page the reader is on. */
  readonly current: boolean;
}

export interface ShellNav {
  /** What the navigation is, for a screen reader. */
  readonly label: string;
  readonly items: readonly ShellNavItem[];
}

export interface ShellLanguage {
  readonly locale: Locale;
  readonly href: string;
  /** The language as it names itself. */
  readonly label: string;
}

/**
 * The navigation of a document: the public pages written in its language, or none when
 * the document is the only one.
 *
 * In the indexed languages the site's section is written, and so are its labels
 * (`publicNav`). In another of the game's languages only the pages about a part of the
 * game are written: there each is named as it is headed, and the navigation by the
 * site's name.
 */
export function shellNav(doc: PublicDocument, documents: readonly PublicDocument[] = PUBLIC_DOCUMENTS): ShellNav | null {
  const beside = documents.filter((other) => other.locale === doc.locale);
  if (beside.length < 2) return null;
  const chrome = isIndexedLocale(doc.locale) ? getPublicChrome(doc.locale) : undefined;
  return {
    label: chrome?.navLabel ?? SITE_NAME,
    items: beside.map((other) => ({ href: other.path, label: chrome?.nav[other.page] ?? other.heading, current: other.page === doc.page }))
  };
}

/** The game's languages by the names they give themselves: the same in every language's texts. */
const OWN_NAMES = getAppStrings();

/**
 * The same page in its other languages, in the game's order of languages.
 *
 * A page of the two-language section has one other language and names it the section's
 * own way (`otherLanguageName`); a page with more names each as the game's language
 * menu does.
 */
export function shellLanguages(doc: PublicDocument): readonly ShellLanguage[] {
  const others = locales.filter((entry) => entry.code !== doc.locale && doc.alternates[entry.code] !== undefined);
  const only = others.length === 1 && isIndexedLocale(doc.locale) ? getPublicChrome(doc.locale).otherLanguageName : undefined;
  return others.map((entry) => ({
    locale: entry.code,
    href: publicPath(entry.code, doc.page),
    label: only ?? OWN_NAMES[entry.labelKey]
  }));
}

/** The word "Language" in the document's language: what the menu of languages is called. */
export function shellLanguagesLabel(doc: PublicDocument): string {
  return getAppStrings(doc.locale).language;
}
