import { BUILD_PARTS } from "./publicPages";

/**
 * What a search engine, a shared link and an installed game are told about `/`. Nothing of it
 * is on the page. English, as is the HTML the server sends.
 */
export const GAME_TITLE = "Domino Poker: Free Online Domino Game, No Download";

/** The games beside Domino Poker that this build has. */
const others = [...(BUILD_PARTS.classic ? ["Classic Domino"] : []), ...(BUILD_PARTS.fives ? ["All Fives"] : []), "a daily solitaire"];
const named = new Intl.ListFormat("en-GB").format(others);

export const GAME_DESCRIPTION = `Play free in your browser against bots or real people. ${named.charAt(0).toUpperCase()}${named.slice(1)} too. No sign-up, no real money.`;
