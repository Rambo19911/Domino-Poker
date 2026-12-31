import type { ReactNode } from "react";

import { JsonLd } from "../JsonLd";
import type { PublicDocument } from "../../lib/publicDocuments";
import { publicPageStructuredData } from "../../lib/publicPage";
import { shellLanguages, shellLanguagesLabel, shellNav, type ShellLanguage } from "../../lib/publicShell";
import { GAME_PATH, SITE_NAME } from "../../lib/site";
import { VisitCounter } from "../VisitCounter";

/**
 * Publisko lapu kopīgā čaula: `header` + navigācija, `main` ar vienīgo `h1`, `footer`.
 *
 * Server Component bez klienta direktīvas — visas saites ir parasti `<a href>`, tāpēc
 * lapas strādā arī bez JavaScript un ir rāpojamas. Apzināti NEIZMANTO `next/link`:
 * tas dotu klienta navigāciju un prefetch starp publiskajām lapām, bet šīs ir statiska
 * teksta lapas, kur apmaiņā pret papildu klienta JS ieguvums ir mazs. Pāreja uz `/`
 * tāpat ir pilna pārlāde (cita root sakne). Apzināts minimāla-JS kompromiss.
 *
 * Tā ir VIENA neliela čaula visām publiskajām lapām, nevis vispārīga komponentu sistēma
 * (plāna 8.2).
 */
export function PublicPageShell({
  doc,
  video,
  children
}: {
  readonly doc: PublicDocument;
  /** The game's video, for the page that shows it beside the way into the game. */
  readonly video?: { readonly href: string; readonly label: string };
  readonly children: ReactNode;
}) {
  // Viss ap lapas saturu nāk no VIENA dokumenta: navigācija, valodu saites, virsraksts,
  // saite uz spēli, kājene un JSON-LD nevar aprakstīt dažādas lapas.
  const nav = shellNav(doc);
  const languages = shellLanguages(doc);
  const [onlyLanguage] = languages;

  return (
    <div className="publicPage">
      {/* Lapas `WebPage` mezgls dzīvo ČAULĀ, nevis katrā lapā: tā katra publiskā lapa to
          saņem tieši vienu reizi, un jauna lapa to nevar aizmirst. */}
      <JsonLd data={publicPageStructuredData(doc)} />
      <VisitCounter page={doc.page} />
      <header className="publicHeader">
        <a className="publicBrand" href={GAME_PATH}>
          {SITE_NAME}
        </a>
        {nav && (
          <nav className="publicNav" aria-label={nav.label}>
            <ul>
              {nav.items.map((item) => (
                <li key={item.href}>
                  <a href={item.href} aria-current={item.current ? "page" : undefined}>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {/* One other language is a link, as the two-language section always had it. More
            are a menu that opens without JavaScript; its links are in the HTML either way. */}
        {languages.length === 1 && onlyLanguage ? (
          <LanguageLink language={onlyLanguage} />
        ) : (
          <details className="publicLangMenu">
            <summary>{shellLanguagesLabel(doc)}</summary>
            <ul>
              {languages.map((language) => (
                <li key={language.locale}>
                  <LanguageLink language={language} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </header>

      <main className="publicMain">
        <h1>{doc.heading}</h1>
        {/* A reader who came to play does not have to read to the end first. */}
        <p className="publicPlayNow">
          <a href={doc.play.href}>{doc.play.label}</a>
          {video && (
            <a className="publicVideo" href={video.href}>
              {video.label}
            </a>
          )}
        </p>
        {children}
        <p className="publicPlayCta">
          <a href={doc.play.href}>{doc.play.label}</a>
        </p>
      </main>

      <footer className="publicFooter">
        <p>{doc.footerNote}</p>
      </footer>
    </div>
  );
}

/** The same page in another language: marked as that language for the reader and the crawler. */
function LanguageLink({ language }: { readonly language: ShellLanguage }) {
  return (
    <a className="publicLangLink" href={language.href} hrefLang={language.locale} lang={language.locale}>
      {language.label}
    </a>
  );
}
