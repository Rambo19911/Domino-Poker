import { league } from "@domino-poker/shared";

import type { LeagueSound } from "../audio/effectFiles";

const FOLDER = "/assets/league";
const { LEAGUE_LEVELS } = league;
/** The numbers of the levels, the lowest first. */
export const LEVELS: readonly number[] = LEAGUE_LEVELS.map((_, nth) => nth + 1);

/** Every level has a medal with its tile, the sign of that level everywhere but on the stairs. `small`: 192 px wide, for a row or a button. */
export function medalOf(level: number, size: "large" | "small" = "large"): string {
  return `${FOLDER}/L${two(level)}-${tileOf(level)}${size === "small" ? "-192" : ""}.avif`;
}

/** The levels on which the metal of the medals changes: it melts there, and nothing turns over. */
const MELTED: Readonly<Record<number, string>> = { 4: "L31-to-silver", 7: "L32-to-gold", 10: "L33-to-onyx" };

/** How the medal of the level below turns into that of this one; from the second on. */
export function climbTo(level: number): string {
  return `${FOLDER}/${MELTED[level] ?? `L${level + 9}-${tileOf(level - 1)}-to-${tileOf(level)}`}.avif`;
}

/** How long that takes, in milliseconds. */
export const climbLasts = (level: number): number => (MELTED[level] === undefined ? 1_500 : 2_500);

/** What is heard of it: its blows are at the moments of the film. */
export const climbSound = (level: number): LeagueSound => (MELTED[level] === undefined ? "leagueUp" : "leagueMetal");

const two = (nr: number): string => String(nr).padStart(2, "0");
const tileOf = (level: number): string => LEAGUE_LEVELS[level - 1]!.tile;

/** The league's own mark, half clear. */
export const LEAGUE_EMBLEM = `${FOLDER}/L22-league.webp`;
/** Leaves of gold for who has won the group: a clear round of 0.63 of its half-width, whose middle is at 0.466 of the height. */
export const LAUREL = `${FOLDER}/L24-laurel.avif`;
/** The three places of the best of a group, with nobody on them. */
export const PEDESTAL = `${FOLDER}/L20-pedestal.avif`;
/** A column of the stairs, longer than the highest of them. Its strip of glass is clear and has the colour of what lies under it. */
export const COLUMN = `${FOLDER}/stairs-column.avif`;
/** What the window shows at once, whatever the player's level. */
export const WINDOW_PICTURES: readonly string[] = [COLUMN, PEDESTAL, LEAGUE_EMBLEM];

/** The first time on the highest level (`lib/league/firstTop`): the medal of it is struck, once and in 2.6 s, the marble both things stand on, the trophy, and what flies. */
export const TOP_FILM = `${FOLDER}/L27-first-top.avif`;
export const TOP_STAND = `${FOLDER}/L26-first-top-stand.avif`;
export const TOP_TROPHY = `${FOLDER}/S07-league-champion.avif`;
export const TOP_PIECES = `${FOLDER}/L25-first-top.webp`;
/** All of it but for the picture of the emblem it gives; the largest last. */
export const TOP_PICTURES: readonly string[] = [TOP_STAND, TOP_TROPHY, TOP_PIECES, TOP_FILM];
