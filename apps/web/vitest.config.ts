import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// MP klienta loģikas testi (lib/mp/*). Tīra TS — node vide pietiek. Protokola
// runtime vērtības (piem. PROTOCOL_VERSION) izšķir caur būvēto @domino-poker/shared
// dist (tāpat kā servera testos); tipi ir type-only un tiek izdzēsti.
//
// React hook/komponentu testi lieto `.test.tsx` ar per-failu pragmu
// `// @vitest-environment happy-dom` (sk. useLobbyTransientErrors.test.tsx).
export default defineConfig({
  resolve: {
    // Spēles dzinēju testi ņem no AVOTA — tāpat kā Next būve (`tsconfig.json` `paths`).
    // Bez šī tie ielādētu `packages/core/dist`, un noteikumu maiņa avotā paliktu nepamanīta,
    // līdz kāds pārbūvē pakotni (tieši tā `rulesParity.test.ts` sākumā neredzēja bojājumus).
    alias: [
      {
        find: /^@domino-poker\/core(\/(?:multiplayer|slots|classic|pyramid))?$/,
        replacement: fileURLToPath(new URL("../../packages/core/src$1/index.ts", import.meta.url))
      },
      {
        find: /^@domino-poker\/analyst\/(\w+)$/,
        replacement: fileURLToPath(new URL("../../packages/analyst/src/$1.ts", import.meta.url))
      }
    ]
  },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
    setupFiles: ["test/setup.ts"],
    // The limit is there to catch a test that hangs, not to measure speed. GitHub's runner is two to
    // three times slower than a desk computer, and whole games take over 5 s (the default) there.
    testTimeout: 30_000,
    // Node 25+ pats definē globālu `localStorage`, kas bez `--localstorage-file` ir
    // `undefined` un aizēno happy-dom versiju (51 tests krita uz Node 26). Izslēdzam
    // Node Web Storage testu procesos, lai `localStorage` vienmēr nāk no DOM vides.
    // Karogs ir derīgs arī uz Node 24 (`.nvmrc`), kur tas neko nemaina.
    execArgv: ["--no-experimental-webstorage"]
  }
});
