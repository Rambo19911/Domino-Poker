import { LEAGUE_CONFIG } from "./config.js";

/** The bot of single player that a person is measured by. */
export type ClubBot = "medium" | "epic";

/** By the person's own level (1-10), also in a group that two levels share. */
export function clubBotOf(level: number): ClubBot {
  return level < LEAGUE_CONFIG.epicFrom ? "medium" : "epic";
}

/**
 * What a day brings to the week, from the points of the own game and those of the club bot on the
 * same tiles. `base` is that of `LEAGUE_CONFIG`; `serverBotBase` when `club` is the server's own bot.
 */
export function dayPoints(own: number, club: number, base: number): number {
  return Math.max(0, base + own - club);
}
