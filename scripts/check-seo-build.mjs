// Publisko lapu būves artefaktu pārbaude (plāna 12.2 un Gate 3).
//
// KĀPĒC SKRIPTS, NEVIS PLAYWRIGHT TESTS: `playwright.config.ts` palaiž web serveri ar
// `next dev`, kur moduļi netiek bundlēti tāpat kā produkcijā. Statiskumu un klienta koda
// sastāvu tāpēc pārbauda pret `next build` artefaktiem, nevis pārlūkā. Plāna 12.2 to
// pieprasa tieši.
//
// Palaišana (pēc `npm run build --workspace apps/web`):
//   node scripts/check-seo-build.mjs
//
// Maršruti tiek lasīti no TĀ PAŠA reģistra, ko lieto lapas, sitemap un canonical
// (`apps/web/lib/site.ts`) — Node 24 importē TypeScript tieši. Citādi skriptam būtu sava,
// patstāvīgi novecojoša adrešu kopija.
//
// Classic Domino's rules page is a page of the build only with `NEXT_PUBLIC_CLASSIC_MODE=on`,
// All Fives' only with `NEXT_PUBLIC_CLASSIC_FIVES=on` beside it, and the Weekly Cup's page
// only with `NEXT_PUBLIC_CUP_MODE=on`: six builds in all.
// Run the script with the SAME values the build had: it then asks for those pages'
// addresses too, and refuses a page of a part the build was not told it has. Which of the
// game's languages a page is written in the script does not know (that list cannot be
// imported by plain Node); the built sitemap says it, and every address of the sitemap
// must be prerendered, and no other public address may be.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSwitch } from "../apps/web/lib/buildSwitch.ts";
import {
  GAME_PATH,
  INDEXED_LOCALES,
  PAGE_SLUGS,
  PUBLIC_ROUTES,
  SITE_URL,
  publicPages
} from "../apps/web/lib/site.ts";

/** The pages of the build: the same switches, read the same way, as `lib/publicPages.ts`. */
const PUBLIC_PAGES = publicPages({
  classic: buildSwitch(process.env.NEXT_PUBLIC_CLASSIC_MODE),
  fives: buildSwitch(process.env.NEXT_PUBLIC_CLASSIC_FIVES),
  cup: buildSwitch(process.env.NEXT_PUBLIC_CUP_MODE)
});

/** The pages about a part of the game, by the name the report gives each. Teams, the weekly league and the Daily Pyramid are in every build. */
const PART_PAGES = [
  { page: "teams", name: "Teams lapa" },
  { page: "league", name: "Nedēļas līgas lapa" },
  { page: "dailyPyramid", name: "Daily Pyramid lapa" },
  { page: "classicRules", name: "Classic Domino noteikumi" },
  { page: "fivesRules", name: "All Fives noteikumi" },
  { page: "weeklyCup", name: "Weekly Cup lapa" }
];

/** Every public page has a route file, whether the build has the page or not. */
const ROUTE_FILES = Object.keys(PAGE_SLUGS).length;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const nextDir = join(repoRoot, "apps/web/.next");

/**
 * Spēles čaulas ieejas punkts klienta grafā.
 *
 * Publiskajām lapām tas NEDRĪKST parādīties. Pixi meklēšana chunk nosaukumos būtu tukša
 * pārbaude — tas ielādējas slinki un nav nevienā manifestā pat spēles maršrutam.
 *
 * Ko tas pierāda: spēles čaula nav publisko lapu klienta grafā. Tā kā smagais kods (Pixi,
 * AI bots, spēles stāvoklis) šodien dzīvo zem `AppShell`, ar to praksē pietiek. Ko tas
 * NEPIERĀDA: universālu "nekur nav smagā koda". Tiešs Pixi vai AI bota imports PAŠĀ publiskajā
 * lapā, apejot `AppShell`, šai pārbaudei paslīdētu garām.
 */
const GAME_SHELL_MARKER = "components/AppShell.tsx";

/** Publiskajā layout obligātā PWA reģistrācija (D5). */
const PWA_MARKER = "components/PwaRegister.tsx";

const problems = [];
const fail = (message) => problems.push(message);

if (!existsSync(nextDir)) {
  console.error("apps/web/.next nav atrasts — vispirms palaid `npm run build --workspace apps/web`.");
  process.exit(2);
}

// ---------------------------------------------------------------------------
// 1. Statiskums: katra indeksējamā adrese ir priekšrenderēta un bez revalidācijas.
// ---------------------------------------------------------------------------

const prerender = JSON.parse(readFileSync(join(nextDir, "prerender-manifest.json"), "utf8"));

const indexableRoutes = [
  GAME_PATH,
  ...INDEXED_LOCALES.flatMap((locale) => PUBLIC_PAGES.map((page) => PUBLIC_ROUTES[locale][page]))
];

for (const route of indexableRoutes) {
  const entry = prerender.routes[route];
  if (!entry) {
    fail(`maršruts nav priekšrenderēts (nav statisks): ${route}`);
    continue;
  }
  // `false` = nav ISR. Jebkurš skaitlis nozīmētu, ka lapa laika gaitā pārģenerējas
  // serverī — plāns to sauc par "negaidīti dinamisku".
  if (entry.initialRevalidateSeconds !== false) {
    fail(`maršrutam ir revalidācija (${entry.initialRevalidateSeconds}): ${route}`);
  }
}

for (const file of ["/robots.txt", "/sitemap.xml"]) {
  if (!prerender.routes[file]) fail(`rāpotāju fails nav statisks: ${file}`);
}

// The sitemap and the prerendered public pages are the same set: an address the sitemap
// offers a crawler is a built page, and a built public page is in the sitemap. This is
// what holds a page written in more languages than the indexed ones (Classic Domino's
// rules), and what shows a page built in a build that should not have it.
const sitemapFile = join(nextDir, "server/app/sitemap.xml.body");
const sitemapRoutes = existsSync(sitemapFile)
  ? [...readFileSync(sitemapFile, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => {
      const { origin, pathname } = new URL(loc);
      if (origin !== SITE_URL.origin) fail(`sitemap adrese nav vietnes adrese: ${loc}`);
      return pathname;
    })
  : [];
if (sitemapRoutes.length === 0) fail("būvētajā sitemap nav nevienas adreses");

for (const route of sitemapRoutes) {
  if (!prerender.routes[route]) fail(`sitemap adrese nav priekšrenderēta: ${route}`);
}
for (const route of indexableRoutes) {
  if (!sitemapRoutes.includes(route)) fail(`indeksējama adrese nav sitemap: ${route}`);
}
const builtPublicRoutes = Object.entries(prerender.routes)
  .filter(([, entry]) => entry.srcRoute?.startsWith("/[locale]"))
  .map(([route]) => route);
for (const route of builtPublicRoutes) {
  if (!sitemapRoutes.includes(route)) fail(`priekšrenderēta publiska lapa nav sitemap: ${route}`);
}
// A page about a part of the game is built with that part, and at no address without it.
const partCounts = PART_PAGES.map(({ page, name }) => {
  const routes = builtPublicRoutes.filter((route) => route.endsWith(`/${PAGE_SLUGS[page]}`));
  const expected = PUBLIC_PAGES.includes(page);
  if (!expected && routes.length > 0) fail(`būvē, kurai šīs daļas nav, ir lapa "${name}": ${routes.join(", ")}`);
  if (expected && routes.length === 0) fail(`būvē, kurai šī daļa ir, nav lapas "${name}"`);
  return `${name}: ${routes.length}`;
});

// `dynamicParams = false` nozīmē, ka nezināms locale ir statisks 404, nevis SSR ceļš.
// Manifestā tas izpaužas kā `fallback: false` katrai `[locale]` veidnei.
//
// Vispirms tiek prasīts, ka veidnes VISPĀR eksistē: filtrējoša cikla pār tukšu vai
// pārdēvētu kopu izietu klusi un neko nepierādītu.
const localeTemplates = Object.entries(prerender.dynamicRoutes ?? {}).filter(([route]) =>
  route.startsWith("/[locale]")
);
if (localeTemplates.length !== ROUTE_FILES) {
  fail(
    `gaidītas ${ROUTE_FILES} [locale] veidnes, atrastas ${localeTemplates.length} ` +
      `(${localeTemplates.map(([route]) => route).join(", ") || "nevienas"})`
  );
}
for (const [route, entry] of localeTemplates) {
  if (entry.fallback !== false) {
    fail(`[locale] veidnei ir SSR fallback (${JSON.stringify(entry.fallback)}): ${route}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Klienta grafs: publiskajās lapās nav spēles čaulas, bet ir PWA reģistrācija.
// ---------------------------------------------------------------------------

/** Atrod visus `*_client-reference-manifest.js` zem dotās app apakšmapes. */
function manifestsUnder(relativeDir) {
  const root = join(nextDir, "server/app", relativeDir);
  if (!existsSync(root)) return [];

  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith("_client-reference-manifest.js")) found.push(full);
    }
  };
  walk(root);
  return found;
}

const publicManifests = manifestsUnder("(public)");
if (publicManifests.length !== ROUTE_FILES) {
  fail(`gaidīti ${ROUTE_FILES} publisko lapu klienta manifesti, atrasti ${publicManifests.length}`);
}

for (const file of publicManifests) {
  const source = readFileSync(file, "utf8");
  const label = file.slice(nextDir.length + 1).replace(/\\/g, "/");

  if (source.includes(GAME_SHELL_MARKER)) {
    fail(`publiskā lapa ievelk spēles čaulu (${GAME_SHELL_MARKER}): ${label}`);
  }
  if (!source.includes(PWA_MARKER)) {
    fail(`publiskajā lapā trūkst ${PWA_MARKER} (D5 prasība): ${label}`);
  }
}

// ENKURS. Bez šī iepriekšējā prombūtnes pārbaude kļūtu tukši patiesa, ja `AppShell` kādreiz
// tiktu pārdēvēts vai pārvietots: marķieris vairs nesakristu NEKUR, un tests joprojām būtu
// zaļš. Tāpēc spēles maršrutam tam pašam marķierim ir JĀBŪT.
const gameManifests = manifestsUnder("(game)");
if (gameManifests.length === 0) fail("nav atrasts neviens spēles maršruta klienta manifests");
if (!gameManifests.some((file) => readFileSync(file, "utf8").includes(GAME_SHELL_MARKER))) {
  fail(
    `spēles maršrutā nav ${GAME_SHELL_MARKER} — marķieris novecojis, tāpēc publisko lapu ` +
      `pārbaude vairs neko nepierāda`
  );
}

// ---------------------------------------------------------------------------

if (problems.length > 0) {
  console.error("SEO būves pārbaude NEIZDEVĀS:");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(
  `SEO būves pārbaude OK: ${sitemapRoutes.length} statiskas indeksējamas adreses ` +
    `(${partCounts.join(", ")}), ` +
    `${publicManifests.length} publiskie klienta manifesti bez spēles čaulas.`
);
