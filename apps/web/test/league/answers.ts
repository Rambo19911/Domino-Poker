import { league } from "@domino-poker/shared";

import { keyOf } from "../publicKey";
import { HALF_A_DAY, SERVER_NOON, TODAY } from "./leagueServer";

/** What a server says of the league, for tests: each answer whole, with only what the test is about named. `TODAY` is the Thursday of its week. */

export type Open = Extract<league.MyLeague, { readonly status: "open" }>;
type Day = Open["days"][number];
type Today = league.LeagueRow["today"];

export const WEEK = ["20261228", "20261229", "20261230", TODAY, "20270101", "20270102", "20270103"] as const;
const DAY = 86_400_000;

/** Three days before today with these points (null: not played), and today as it is said. */
export function daysOf(before: readonly (number | null)[], today: Day = { day: TODAY, state: "open" }): Open["days"] {
  return WEEK.map((day, nth): Day => {
    if (nth > 3) return { day, state: "ahead" };
    if (nth === 3) return today;
    const points = before[nth] ?? null;
    return points === null ? { day, state: "missed" } : { day, state: "counted", points, sum: { base: 135, mine: points - 90, bot: "epic", club: 45 } };
  });
}
export const todayCounted = (points: number): Day => ({ day: TODAY, state: "counted", points, sum: { base: 135, mine: 41, bot: "epic", club: 135 + 41 - points } });

/** Marta on level 7, on a Thursday, before her game: 345 points of three days, twelfth of 23. `points` sets what is missing too. */
export function myLeague({ level = 7, points = 345, isLimited = true, ...more }: Partial<Open> & { readonly isLimited?: boolean } = {}): Open {
  const { up, down } = league.LEAGUE_LEVELS[level - 1]!;
  const goal = (at: number) => ({ at, missing: Math.max(0, at - points) });
  return {
    status: "open",
    serverNow: SERVER_NOON,
    week: WEEK[0],
    weekEndsAt: SERVER_NOON + HALF_A_DAY + 3 * DAY,
    today: TODAY,
    dayEndsAt: SERVER_NOON + HALF_A_DAY,
    level,
    bestLevel: level,
    points,
    bestWeek: 812,
    standing: { place: 12, people: 23 },
    up: up === null ? null : { ...goal(up), isLimited },
    stay: down === null ? null : goal(down),
    days: daysOf([118, 131, 96]),
    prize: { done: 3, days: 5, earned: 21_000, whole: 35_000 },
    closed: null,
    ...more
  };
}

/** A newcomer on the second day of the first week, who has all that level 1 asks for. */
export const newcomer = (more: Partial<Open> = {}): Open => myLeague({ level: 1, points: 163, bestWeek: null, isLimited: false, days: daysOf([null, null, 163]), standing: { place: 1, people: 2 }, prize: { done: 1, days: 5, earned: 1_000, whole: 5_000 }, ...more });

type PersonRow = Extract<league.LeagueRow, { readonly kind: "person" }>;
export const personRow = (name: string, place: number, points: number, more: Partial<PersonRow> = {}): PersonRow => ({
  kind: "person",
  player: { u: keyOf(name), name, avatar: `avatar-${String((place % 30) + 1).padStart(2, "0")}` },
  level: 7,
  place,
  isMe: false,
  goesUp: false,
  today: { state: "hidden" },
  points,
  ...more
});
const botRow = (bot: "medium" | "hard" | "epic", points: number, today: Today): league.LeagueRow => ({ kind: "bot", bot, today, points });

/** So many people and the three bots, the most points first; Marta is the twelfth, or the last of fewer. The first five go up. */
export function groupOf(people: number, { isOver = false }: { readonly isOver?: boolean } = {}): league.LeagueGroupTable {
  const today = (nth: number): Today => (isOver ? { state: "counted", points: 141 - 2 * nth } : { state: "hidden" });
  const mine = Math.min(12, people);
  const persons = Array.from({ length: people }, (_, nth) => {
    const place = nth + 1;
    const isMe = place === mine;
    const own: Partial<PersonRow> = isMe ? { isMe, today: isOver ? today(nth) : { state: "notPlayed" } } : { today: place % 7 === 0 ? { state: "notPlayed" } : today(nth) };
    return personRow(isMe ? "Marta" : place === 2 ? "Long_Name_Of_20_Char" : NAMES[nth % NAMES.length]! + (nth >= NAMES.length ? nth : ""), place, 521 - 16 * nth, { goesUp: people >= 5 && place <= 5, ...own });
  });
  const bots = [botRow("epic", 516, today(1)), botRow("hard", 493, today(2)), botRow("medium", 461, today(3))];
  return { week: WEEK[0], today: TODAY, rows: [...persons, ...bots].sort((one, other) => other.points - one.points) };
}
const NAMES = ["NoraBlanc", "Kristaps_D", "TileWhisperer", "LunaDeals", "OtisBid", "RuneFox", "Pips4Days", "AnnaKlein", "BoneYardBill", "DoubleBlank", "SiljeM", "Tomek88", "CaptainTrump", "QuietAce", "Vilnis_K", "MareZ"] as const;
export const NOT_DRAWN: league.LeagueGroupTable = { week: WEEK[0], today: TODAY, rows: [] };
