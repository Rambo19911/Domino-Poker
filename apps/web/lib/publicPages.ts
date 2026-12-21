import { CLASSIC_ON } from "./classic/classicSwitch";
import { publicPages } from "./site";

/**
 * The public pages of this build, in the order the navigation shows them. The one
 * place the build's switch meets the list of pages: the registry of documents, the
 * lobby's links and the tests all read it here.
 *
 * Apart from `site.ts`, which stays without imports so that
 * `scripts/check-seo-build.mjs` can read it with plain Node.
 */
export const PUBLIC_PAGES = publicPages(CLASSIC_ON);
