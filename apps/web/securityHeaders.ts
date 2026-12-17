/**
 * Drošības galvenes visām lapu atbildēm — VIENS avots abām Next lietotnēm (`apps/web`
 * un `apps/admin` to importē savā `next.config.ts`). Dzīvo kodā, nevis Caddy
 * konfigurācijā, lai tās ceļotu līdzi repozitorijam un nebūtu atkarīgas no proxy.
 *
 * - HSTS: pārlūks gadu atceras lietot tikai HTTPS. Bez `includeSubDomains`/`preload`:
 *   tie skartu arī apakšdomēnus, kurus šis repozitorijs nepārvalda, un ir grūti atsaucami.
 * - `frame-ancestors 'none'` + `X-Frame-Options: DENY`: lapu nevar ielikt svešā rāmī
 *   (clickjacking). Spēle nekur netiek iegulta; ja to kādreiz vajadzēs, jāmaina šeit.
 * - `object-src 'none'`, `base-uri 'self'`: lēti CSP ierobežojumi, kas neko nesalauž.
 *   `script-src` apzināti NAV: Next ievieto inline skriptus, un bez nonce plūsmas
 *   stingra politika salauztu lapu, bet `'unsafe-inline'` neko neaizsargātu.
 */
export const securityHeaders: ReadonlyArray<{ readonly key: string; readonly value: string }> = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
  }
];
