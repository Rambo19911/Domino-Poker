import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isLocale, type Locale } from "./i18n";
import { PUBLIC_DOCUMENTS, findPublicDocument, type PublicDocument } from "./publicDocuments";
import {
  SITE_NAME,
  SITE_URL,
  X_DEFAULT_LOCALE,
  isIndexedLocale,
  type IndexedLocale,
  type PublicPage,
  type SectionPage
} from "./site";

/**
 * Kopīgs publisko lapu ievads: atrisina Next.js 16 `params` promise un paņem attiecīgo
 * satura kontrakta dokumentu. An address the registry has no document for is a 404:
 * a language the page is not written in, or a page this build does not have.
 */
export async function resolvePublicDocument(
  params: Promise<{ locale: string }>,
  page: PublicPage
): Promise<PublicDocument> {
  const { locale } = await params;
  const doc = isLocale(locale) ? findPublicDocument(locale, page) : undefined;
  if (!doc) notFound();
  return doc;
}

/**
 * The same for a page of the two-language section, with its language narrowed: the
 * section's own content (`publicContent.ts`) is written in the indexed languages only.
 *
 * Piecas lapas citādi atkārtotu vienu un to pašu sešu rindu bloku.
 */
export async function resolvePublicPage(
  params: Promise<{ locale: string }>,
  page: SectionPage
): Promise<{ locale: IndexedLocale; doc: PublicDocument }> {
  const doc = await resolvePublicDocument(params, page);
  const { locale } = doc;
  if (!isIndexedLocale(locale)) notFound();
  return { locale, doc };
}

/** Whether any public page is written in the language: the public layout's `<html lang>` is refused every other. */
export function isPublicLocale(locale: string, documents: readonly PublicDocument[] = PUBLIC_DOCUMENTS): boolean {
  return documents.some((doc) => doc.locale === locale);
}

/**
 * The addresses a page is prerendered at: the languages its documents are written in.
 * Each route file gives this to the build as its own `generateStaticParams`; with the
 * layout's `dynamicParams = false` every other address under the page is a 404.
 *
 * The layout gives no list of its own on purpose: Next.js hands a layout's list down to
 * a page that gives none, so a page without documents would still be built in the
 * layout's languages.
 */
export function publicStaticParams(
  page: PublicPage,
  documents: readonly PublicDocument[] = PUBLIC_DOCUMENTS
): { locale: string }[] {
  return documents.filter((doc) => doc.page === page).map((doc) => ({ locale: doc.locale }));
}

/**
 * Vienas publiskās lapas metadati. PROJEKCIJA no satura kontrakta (6.3), nevis otrs
 * datu avots: nosaukums, apraksts, canonical un valodu adreses nāk no `PublicDocument`,
 * kuru jau validē `validatePublicDocuments()`. Šeit nedrīkst parādīties neviena
 * ierakstīta adrese — citādi maršrutu reģistram būtu divi savstarpēji nesaskaņoti avoti.
 *
 * `hreflang` tiek izdots TIKAI šeit (HTML metadatos), nevis paralēli arī sitemap:
 * divas paralēlas deklarācijas ir lieka pretrunu virsma, un Google abas metodes
 * uzskata par līdzvērtīgām.
 */
export function publicPageMetadata(doc: PublicDocument): Metadata {
  return {
    // `absolute`, jo kontrakta nosaukumi jau ir pilni. Publiskajā saknē veidnes gan nav,
    // bet ar `absolute` tās vēlāka pievienošana nedublētu zīmolu klusi.
    title: { absolute: doc.title },
    description: doc.description,
    alternates: {
      // Katra valodas versija kanonizējas pati uz sevi, nevis visas uz angļu lapu.
      canonical: doc.url,
      // `doc.alternates` JAU satur paš-atsauci (Google to prasa), tāpēc te klāt nāk
      // tikai `x-default`. `/` (spēles čaula) šajā kopā neietilpst — sk. D1.
      languages: {
        ...doc.alternates,
        "x-default": doc.alternates[X_DEFAULT_LOCALE]
      }
    },
    openGraph: {
      type: "website",
      url: doc.url,
      siteName: SITE_NAME,
      title: doc.title,
      description: doc.description,
      // Absolūta adrese ar nolūku: kopīgošanas robotam relatīvs ceļš nav atrisināms.
      // The image and its words are the document's own: a page shows the game it is about.
      images: [
        {
          url: new URL(doc.image.path, SITE_URL).href,
          width: doc.image.width,
          height: doc.image.height,
          alt: doc.image.alt
        }
      ]
    }
  };
}

/**
 * A route's `generateMetadata`: each route file gives it to Next.js as its own export,
 * for the one page the file is. An address the registry has no document for is a 404
 * in the head as it is in the body.
 */
export function publicMetadataOf(page: PublicPage): (props: { readonly params: Promise<{ locale: string }> }) => Promise<Metadata> {
  return async ({ params }) => publicPageMetadata(await resolvePublicDocument(params, page));
}

export type PublicPageStructuredData = {
  readonly "@context": "https://schema.org";
  readonly "@type": "WebPage";
  readonly "@id": string;
  readonly url: string;
  readonly name: string;
  readonly description: string;
  readonly inLanguage: Locale;
  /** Only on a page whose subject this site describes as an entity (`PublicDocument.subject`). */
  readonly about?: { readonly "@id": string };
};

/**
 * Lapas līmeņa `WebPage` mezgls. Blakus `publicPageMetadata()` ar nolūku: abi ir vienas un
 * tās pašas `PublicDocument` projekcijas, tāpēc `url` un canonical NEVAR atšķirties — tā
 * nav vienošanās, ko jāatceras uzturēt, bet viens lauks, kas izmantots divreiz.
 *
 * `BreadcrumbList` šeit APZINĀTI nav: publiskajā čaulā ir plakana brāļu-māsu navigācija,
 * nevis redzama hierarhiska taka, un marķējums bez takas būtu apgalvojums par navigāciju,
 * kuras nav. `FAQPage` tāpat nav — jautājumus, kas lapā nav redzami, izdomāt nedrīkst.
 */
export function publicPageStructuredData(doc: PublicDocument): PublicPageStructuredData {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    // Fragments atšķir LAPAS mezglu no spēles entītijas mezgla (`/#game`).
    "@id": `${doc.url}#webpage`,
    url: doc.url,
    name: doc.title,
    description: doc.description,
    // Lapas valoda ir redzama un deklarēta `<html lang>`.
    inLanguage: doc.locale,
    // Katra sadaļas lapa redzami stāsta par spēli. Bez šīs saites `WebPage` tikai
    // atkārtotu to, kas HTML jau ir (`<title>`, meta apraksts, canonical). A page whose
    // subject the site does not describe as an entity links to none.
    ...(doc.subject === undefined ? {} : { about: { "@id": doc.subject } })
  };
}
