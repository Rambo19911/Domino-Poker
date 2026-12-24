import { GAME_PATH, SITE_NAME, SITE_URL } from "./site";

/**
 * The site's own name for search engines (JSON-LD `WebSite`). Google reads it from the
 * home page only, so `/` has it and no other page does. The domain is the fallback name
 * Google asks for, for when it does not take a name as general as this one.
 */
export function siteStructuredData() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": new URL(`${GAME_PATH}#website`, SITE_URL).href,
    name: SITE_NAME,
    alternateName: [SITE_URL.hostname],
    url: new URL(GAME_PATH, SITE_URL).href
  } as const;
}
