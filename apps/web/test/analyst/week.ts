import { ANALYST_CONFIG, type AnalystWeek, type AnalystWeekRow } from "@domino-poker/shared";

import { keyOf } from "../publicKey";

/** What a server says of the Analyst's ranking, for tests: each answer whole, with only what the test is about named. */

const DAY = 86_400_000;
/** Of the week from Monday 28 December 2026. */
export const WEDNESDAY_NOON = Date.UTC(2026, 11, 30, 12);
const MONDAY = Date.UTC(2026, 11, 28);

export const NAMES = ["Marta", "Long_Name_Of_20_Char", "Aleks77", "Cids", "NoraBlanc"] as const;

/** So many rows, the best first: the first five by name. */
export const rowsOf = (many: number): AnalystWeekRow[] =>
  Array.from({ length: many }, (_, nth) => {
    const username = NAMES[nth] ?? `Player${nth + 1}`;
    return { place: nth + 1, publicKey: keyOf(username), username, avatar: `avatar-0${(nth % 9) + 1}`, rounds: 140 - nth, score: 3.04 + nth * 0.17 };
  });

/** This week with five people in it, on a Wednesday, asked for by a guest. */
export const thisWeek = (more: Partial<AnalystWeek> = {}): AnalystWeek => ({
  shown: "this",
  week: "20261228",
  endsAt: MONDAY + 7 * DAY,
  serverNow: WEDNESDAY_NOON,
  isFinal: false,
  isPaused: false,
  leastRounds: ANALYST_CONFIG.leastRounds,
  top: rowsOf(5),
  winners: [],
  me: null,
  ...more
});

/** Last week, whose table is final and has its three winners. */
export const lastWeek = (more: Partial<AnalystWeek> = {}): AnalystWeek =>
  thisWeek({ shown: "last", week: "20261221", endsAt: MONDAY, isFinal: true, winners: (more.top ?? rowsOf(5)).slice(0, ANALYST_CONFIG.winners), ...more });
