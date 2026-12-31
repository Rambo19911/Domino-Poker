/* Minimāls service worker — "instalējams" kritērijs (fetch handler) + pamata
   bezsaistes čaula.

   Navigācijas (HTML dokumenti) NETIEK kešoti: tiešsaistē vienmēr atgriež svaigu
   tīkla HTML (ar aktuālajiem chunk hash), bezsaistē atkāpjas uz instalācijas laikā
   pre-kešoto čaulu (konsekvents vecāks momentuzņēmums). Tas novērš "stale shell" /
   chunk-mismatch balto ekrānu — agrāk dokuments tika kešots vienā statiskā kešā un
   pēc deploy varēja atsaukties uz vairs neeksistējošiem chunk hash.

   Pārējie same-origin GET (satura-adresētie Turbopack chunk + ikonas) tiek kešoti
   network-first; tie ir imūni pret novecošanu, jo jaunam buildam ir jauni URL.

   The game's pictures and sounds (`/assets/`) keep their addresses when they change, so the
   browser asks about each of them every time, and they pop in late. Here the kept file is
   given at once and asked about after it. A release starts with an empty cache, but for the
   heavy ones among them, the films and large pictures: these have a cache that stays.

   WebSocket / cita-domēna pieprasījumi netiek skarti. `activate` izdzēš VISUS
   iepriekšējo versiju kešus, tāpēc CACHE versija jāpalielina laidienos, kas maina
   kešotos aktīvus (statisks SW nevar pats atvasināt build id). */
const CACHE = "domino-poker-v10.3";
// Each release would send all of these to every player again. A folder that is new in this list
// takes along what was kept of it.
const HEAVY = "domino-poker-heavy";
const HEAVY_FOLDERS = ["/assets/teams/", "/assets/league/", "/assets/puzzles/"];
// Twice what a computer loads ahead at the most. A new version lets go of what is over it: first of
// what was not used for the longest. Until the next one no more can come than the folders hold.
const HEAVY_BYTES = 60 * 1024 * 1024;
// `icon-512.png` (435 KB) šeit apzināti NAV: to lieto tikai instalēšanas brīdī, un tad
// pārlūks to paņem pats no manifesta. Iepriekš kešojot, to lejupielādēja katrs apmeklētājs.
const PRECACHE = ["/", "/manifest.webmanifest", "/icons/icon-192.png"];

// Novērojamība (m12): kešošanas kļūdas paliek NE-fatālas (SW nedrīkst lauzt lapu),
// bet dev vidē (localhost) tās tiek izvadītas, lai PWA/bezsaistes regresijas
// nepaliktu klusas. Produkcijā (reāls domēns) izvads paliek kluss — bez uzvedības maiņas.
const IS_DEV = self.location.hostname === "localhost" || self.location.hostname === "127.0.0.1";
function warnSw(context, error) {
  if (IS_DEV) console.warn(`[sw] ${context}`, error);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .catch((error) => warnSw("precache failed", error))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== HEAVY).map(letGo)))
      .then(makeRoom)
      .catch((error) => warnSw("tidying up failed", error))
      .then(() => self.clients.claim())
  );
});

/** Deletes the cache of another version. */
async function letGo(name) {
  const cache = await caches.open(name);
  const heavy = (await cache.keys()).filter(({ url }) => isHeavy(new URL(url)));
  for (const request of heavy) await keepHeavy(request, await cache.match(request), "").catch((error) => warnSw("heavy file lost", error));
  await caches.delete(name);
}

/** The newest stay: each file that is used becomes the newest once in a release (`askAgain`). */
async function makeRoom() {
  const cache = await caches.open(HEAVY);
  let room = HEAVY_BYTES;
  for (const request of [...(await cache.keys())].reverse()) {
    room -= Number((await cache.match(request)).headers.get("content-length"));
    if (room < 0) await cache.delete(request);
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The update service tells what the server runs now: an answer from a cache would be wrong.
  if (url.pathname.startsWith("/update/")) return;
  // Nor may an old answer say which parts of the game are switched off.
  if (url.pathname === "/switches") return;
  // A page asks for this very file to learn whether the web server is back with the new build.
  if (url.pathname === "/sw.js") return;

  // What is one account's own is never kept: another one may sign in here.
  if (request.headers.has("authorization")) return;

  // Navigācijas (HTML dokumenti): network-first BEZ kešošanas — tiešsaistē svaiga
  // čaula ar aktuālajiem chunk hash; bezsaistē pre-kešotā sākumlapa.
  //
  // APZINĀTS LĒMUMS (SEO plāna 8.5, 2026-08-01): arī publiskās satura lapas
  // (`/en/*`, `/lv/*`) bezsaistē atkāpjas uz kešoto `/`, nevis rāda kļūdas lapu.
  //   - Indeksēšanai būtiskie meklētāju rāpotāji service worker neizpilda, tāpēc
  //     indeksētais saturs vienmēr nāk no tīkla.
  //   - Lietotājam spēles čaula ir DERĪGĀKS bezsaistes galamērķis nekā kļūdas lapa:
  //     viena spēlētāja režīms anonīmi darbojas bez servera izsaukumiem, tāpēc
  //     bezsaistē spēlēt var (ciktāl vajadzīgie chunk jau ir kešā).
  //   - Cena: bezsaistē adrese paliek `/lv/rules`, bet saturs ir lobijs. Pieņemts
  //     apzināti; alternatīva prasītu papildu bezsaistes lapu un SW loģikas izmaiņu,
  //     un SW ir šī projekta riskantākais fails (stale-shell/chunk-mismatch vēsture).
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/").then((cached) => cached || caches.match(request)))
    );
    return;
  }

  // A part of a file (music that is played while it loads) is not in the cache by itself.
  const isWhole = !request.headers.has("range");
  if (isWhole && isHeavy(url)) {
    event.respondWith(heavyFile(event));
    return;
  }
  if (isWhole && url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then((kept) => {
        if (!kept) return fetchAndKeep(request);
        // `force-cache` is the page loading files ahead: what is here is good enough for it.
        if (request.cache !== "force-cache") event.waitUntil(fetchAndKeep(request).catch(() => undefined));
        return kept;
      })
    );
    return;
  }

  // Statiskie aktīvi (satura-adresēti): network-first ar kešošanu; bezsaistē kešs.
  event.respondWith(fetchAndKeep(request).catch(() => caches.match(request)));
});

function fetchAndKeep(request) {
  return fetch(request).then((response) => {
    // A proxy's 502 during a restart must not stand in for the file later.
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy)).catch((error) => warnSw("cache put failed", error));
    }
    return response;
  });
}

/** The release in which the server was last asked about a kept file. */
const ASKED_IN = "x-asked-in";
/** So much of a file's beginning and of its end is compared: the pace of a film stands in its first 1.7 KB. */
const PART_BYTES = 2048;

/** Only what is packed: of a file that is text (SVG) nobody could tell by its two ends that it is another one (`askAgain`), and it is light. */
function isHeavy({ pathname }) {
  return /\.(avif|webp)$/.test(pathname) && HEAVY_FOLDERS.some((folder) => pathname.startsWith(folder));
}

/** What is kept is given at once. It is asked about after it when it is shown, and once in a release when it is only loaded ahead. */
async function heavyFile(event) {
  const { request } = event;
  const kept = await (await caches.open(HEAVY)).match(request);
  if (kept) {
    if (request.cache !== "force-cache" || kept.headers.get(ASKED_IN) !== CACHE) event.waitUntil(askAgain(request, kept.clone()).catch(() => undefined));
    return kept;
  }
  // `force-cache` would take from the browser's own cache also the 502 of a server that was starting anew.
  const response = await fetch(request, { cache: "no-cache" });
  if (response.status === 200) event.waitUntil(keepHeavy(request, response.clone(), CACHE).catch((error) => warnSw("heavy file not kept", error)));
  return response;
}

/**
 * Looks whether the server has another file now. A release gives all files a new time, and with it a new tag, so by the tag
 * alone each would come again: its length and its two ends tell whether it is the same one. Packed pictures that differ end differently.
 */
async function askAgain(request, kept) {
  const end = await fetchPart(request, `-${PART_BYTES}`, { "if-none-match": kept.headers.get("etag") });
  const isTagSame = end.status === 304;
  if (isTagSame && kept.headers.get(ASKED_IN) === CACHE) return;
  // Without a network, or with the file gone from there, what is kept is all there is. 416: it is shorter now than the part.
  if (![200, 206, 304, 416].includes(end.status)) return;
  const file = await kept.blob();
  const isSame = isTagSame || ((await isIn(file, end)) && (await isIn(file, await fetchPart(request, `0-${PART_BYTES - 1}`))));
  if (isSame) return keepFile(request, file, end.headers.get("etag"), CACHE);
  const response = await fetch(request.url, { cache: "no-cache" });
  if (response.status === 200) await keepHeavy(request, response, CACHE);
}

/** Past the browser's own cache; by itself it would then ask for all of it whatever the tag (`no-cache`). */
function fetchPart(request, range, more) {
  return fetch(request.url, { cache: "no-store", headers: { "cache-control": "max-age=0", range: `bytes=${range}`, ...more } });
}

/** Whether this part is of a file as long as this one, and the same in it. */
async function isIn(file, part) {
  const [, from, to, length] = /(\d+)-(\d+)\/(\d+)$/.exec(part.headers.get("content-range") || "") || [];
  if (Number(length) !== file.size) return false;
  const [now, before] = (await Promise.all([part.arrayBuffer(), file.slice(Number(from), Number(to) + 1).arrayBuffer()])).map((bytes) => new Uint8Array(bytes));
  return now.every((byte, at) => byte === before[at]);
}

/** Keeps all of it or nothing: a line that is cut off leaves nothing here. */
async function keepHeavy(request, response, askedIn) {
  await keepFile(request, await response.blob(), response.headers.get("etag"), askedIn);
}

/** Puts it in as the newest. */
async function keepFile(request, file, etag, askedIn) {
  const headers = { "content-length": file.size, etag: etag || "", [ASKED_IN]: askedIn };
  await (await caches.open(HEAVY)).put(request, new Response(file, { headers }));
}
