import type { Locale } from "../lib/i18n";
import { getPublicChrome } from "../lib/publicNav";
import { PUBLIC_PAGES } from "../lib/publicPages";
import { PUBLIC_ROUTES, publicLocaleFor } from "../lib/site";

/**
 * The links from the game to the site's pages about it. The section is written in English and
 * Latvian: a player of another language is led to the English pages, and the words are the pages' own.
 *
 * The player finds them in Settings, under About. The lobby has the same ones `hidden`, because the
 * settings are not in the HTML the server sends and a crawler has to find the pages from `/`.
 */
export function PublicPageLinks({ locale, hidden = false }: { readonly locale: Locale; readonly hidden?: boolean }) {
  const publicLocale = publicLocaleFor(locale);
  const { learnMore, nav } = getPublicChrome(publicLocale);
  return (
    <nav aria-label={learnMore} lang={publicLocale} hidden={hidden}>
      <div className="settingsSectionTitle">{learnMore}</div>
      <ul className="publicPageLinks">
        {PUBLIC_PAGES.map((page) => (
          <li key={page}>
            <a href={PUBLIC_ROUTES[publicLocale][page]}>{nav[page]}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
