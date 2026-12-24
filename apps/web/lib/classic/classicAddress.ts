/**
 * The addresses of the screens of Classic Domino's module: `#classic` is a match against
 * bots and `#classic-rooms` the open rooms, `#fives` and `#fives-rooms` the same of All
 * Fives (`classicLink.ts` reads them).
 *
 * Apart from `classicLink.ts`, which is a client module: the public rules page
 * is rendered on the server and links into the game by the same address.
 */
export const CLASSIC_HASH = "#classic";
export const CLASSIC_ROOMS_HASH = "#classic-rooms";
export const FIVES_HASH = "#fives";
export const FIVES_ROOMS_HASH = "#fives-rooms";
