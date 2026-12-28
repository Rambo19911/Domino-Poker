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
   given at once and asked about after it. A release starts with an empty cache.

   WebSocket / cita-domēna pieprasījumi netiek skarti. `activate` izdzēš VISUS
   iepriekšējo versiju kešus, tāpēc CACHE versija jāpalielina laidienos, kas maina
   kešotos aktīvus (statisks SW nevar pats atvasināt build id). */
const CACHE = "domino-poker-v9.9";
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
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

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
  if (url.pathname.startsWith("/assets/") && !request.headers.has("range")) {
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
