import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { securityHeaders } from "./securityHeaders";

const configDir = dirname(fileURLToPath(import.meta.url));

// Vienota spēles versija no repo saknes VERSION faila (single source of truth).
// deploy.sh ceļ to +0.1 katrā izvietošanā; šeit to eksponējam build laikā gan
// dev, gan produkcijā, lai About sadaļa vienmēr rāda aktuālo versiju.
const appVersion = readFileSync(join(configDir, "../../VERSION"), "utf8").trim();

// SW skripts un manifests NEKAD nedrīkst palikt HTTP kešā: citādi pārlūks var
// turpināt lietot veco service worker un nekad neuzzina par jaunu versiju (iestrēgst
// vecā kodā). `no-cache` liek revalidēt katru reizi → jaunu versiju pieņem uzreiz.
// Repo-iekšēji un deterministiski — neatkarīgi no priekšā esošā Caddy.
const noStoreHeaders = [{ key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" }];

// Only for the browser tests (`playwright.config.ts` turns it on): the backgrounds stand still, and so
// does what moves in front of them (`lib/still.ts`). A production build never does this, so there is
// nothing to turn off before a deploy.
const still = process.env.NODE_ENV !== "production" && process.env.STILL_BACKGROUNDS === "on";

const nextConfig: NextConfig = {
  // "off" is said too: left out, Next would take the word from the environment of the build.
  env: { NEXT_PUBLIC_APP_VERSION: appVersion, NEXT_PUBLIC_STILL: still ? "on" : "off" },
  poweredByHeader: false,
  transpilePackages: ["@domino-poker/core"],
  experimental: {
    // `app/global-not-found.tsx` prasa šo karogu (Next 16 tas joprojām ir eksperimentāls,
    // noklusējums `false`). Bez tā Turbopack komponentu gan paņem, bet Webpack ceļš to
    // ignorē — un mums tas ir obligāts: ar diviem root layout (`(game)` / `(public)`)
    // saknē nav `layout.tsx`, tāpēc 404 čaulai pašai jānes `<html>` un `<body>`.
    globalNotFound: true,
    // On GitHub every run begins with nothing, so nobody reads this store, and it grows by hundreds of megabytes.
    // While it was written there, an address asked for the first time was not answered for minutes.
    turbopackFileSystemCacheForDev: process.env.CI === undefined
  },
  turbopack: {
    root: join(configDir, "../..")
  },
  async rewrites() {
    const source = "/assets/backgrounds/:screen(lobby|mp-lobby|sp-room|mp-room).svg";
    return { beforeFiles: still ? [{ source, destination: "/dev/still-background/:screen" }] : [], afterFiles: [], fallback: [] };
  },
  async headers() {
    return [
      { source: "/:path*", headers: [...securityHeaders] },
      { source: "/sw.js", headers: noStoreHeaders },
      { source: "/manifest.webmanifest", headers: noStoreHeaders }
    ];
  }
};

export default nextConfig;
