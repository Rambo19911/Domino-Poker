import { CLASSIC_ON } from "./classic/classicSwitch";
import { CUP_ON } from "./cup/cupSwitch";
import { FIVES_ON } from "./fives/fivesSwitch";
import { publicPages, type BuildParts } from "./site";

/** The parts of the game this build has. */
export const BUILD_PARTS: BuildParts = { classic: CLASSIC_ON, fives: FIVES_ON, cup: CUP_ON };

/**
 * The public pages of this build, in the order the navigation shows them. The one
 * place the build's switches meet the list of pages: the registry of documents, the
 * lobby's links and the tests all read it here.
 *
 * Apart from `site.ts`, which stays without imports so that
 * `scripts/check-seo-build.mjs` can read it with plain Node.
 */
export const PUBLIC_PAGES = publicPages(BUILD_PARTS);
