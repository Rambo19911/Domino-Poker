import { z } from "zod";

/**
 * What a browser tells about a visit (`POST /stats/visit`). A visit is one tab, from its first
 * page until it is closed. The report names no one: every field is one of a few words, and the
 * server only adds one to a number.
 */

/** The page a visit began on: `game` is the game itself, the others are the public pages. */
export const VISIT_LANDINGS = [
  "game",
  "home",
  "rules",
  "howToPlay",
  "strategy",
  "about",
  "teams",
  "league",
  "dailyPyramid",
  "classicRules",
  "fivesRules",
  "weeklyCup"
] as const;
export type VisitLanding = (typeof VISIT_LANDINGS)[number];

/** Where a visit came from. `direct`: the browser names no page before it. `search`: a search other than Google's. `friend`: a link of another player, wherever it was pressed. */
export const VISIT_SOURCES = ["direct", "google", "search", "pagat", "site", "friend"] as const;
export type VisitSource = (typeof VISIT_SOURCES)[number];

/** `online`: a table with other people, whichever game is played at it. */
export const COUNTED_GAMES = ["poker", "classic", "fives", "pyramid", "online"] as const;
export type CountedGame = (typeof COUNTED_GAMES)[number];

/** How the visit began: the same in all of its reports. */
const beginning = { source: z.enum(VISIT_SOURCES), landing: z.enum(VISIT_LANDINGS) };
/** `first`: the visit's first game to start, or to finish. */
const played = { ...beginning, game: z.enum(COUNTED_GAMES), first: z.boolean() };

export const visitReportSchema = z.discriminatedUnion("step", [
  z.strictObject({ step: z.literal("visit"), ...beginning }),
  /** The game's own page opened, once a visit. */
  z.strictObject({ step: z.literal("open"), ...beginning }),
  z.strictObject({ step: z.literal("start"), ...played }),
  z.strictObject({ step: z.literal("finish"), ...played })
]);
export type VisitReport = z.infer<typeof visitReportSchema>;
