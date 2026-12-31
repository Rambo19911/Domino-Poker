import { league, type ListLook } from "@domino-poker/shared";

import { DAY_MS, dayStartOf } from "../time/utcDay.js";
import { roundOf } from "./actions.js";
import { dayScore, measuredBy, type DayBots, type EndedWeek, type GroupMember, type LeagueCareer, type LeagueGroup, type LeagueRun, type PlayerRecord } from "./LeagueStore.js";

/**
 * What the pages read of the league, worked out of the rows; `league/answers` in the shared package says what each field is.
 *
 * What a person may not know yet is not in the rows that come here (`LeagueStore.groupOf`): so no sum, place or order that is
 * worked out here can tell of it. No account's id goes on from here.
 */

const { LEAGUE_CONFIG, LEAGUE_LEVELS, MARKED_BOTS } = league;
const DAYS = 7;

type Open = Extract<league.MyLeague, { status: "open" }>;
type Row = league.LeagueRow;
type Today = Row["today"];

export interface OwnWeek {
  readonly now: number;
  readonly isOn: boolean;
  readonly career: LeagueCareer;
  /** The own game of today, if it was begun; read before `group`, so that one which ends in between is over in the group. */
  readonly run: LeagueRun | undefined;
  readonly group: LeagueGroup | undefined;
  readonly userId: string;
}

export function myLeague(own: OwnWeek): Open {
  const { now, career, group } = own;
  const { level, bestLevel, last } = career;
  const [week, today] = [league.weekOf(now), league.dayOf(now)];
  const me = memberOf(group, own.userId);
  const points = group === undefined || me === undefined ? 0 : pointsOf(me, group);
  return {
    status: "open",
    serverNow: now,
    week,
    weekEndsAt: dayStartOf(week) + DAYS * DAY_MS,
    today,
    dayEndsAt: dayStartOf(today) + DAY_MS,
    level,
    bestLevel,
    points,
    bestWeek: last === null ? null : Math.max(last.points, last.bestBefore ?? 0),
    standing: group === undefined ? null : { place: league.placeOf(points, ranked(group)), people: group.members.length },
    ...goalsOf(level, points, group),
    days: Array.from({ length: DAYS }, (_, nr) => dayOfMine(league.dayOf(dayStartOf(week) + nr * DAY_MS), own, me)),
    prize: prizeFor(level, me?.days.size ?? 0),
    closed: unseen(career)
  };
}

const memberOf = (group: LeagueGroup | undefined, userId: string): GroupMember | undefined => group?.members.find((member) => member.userId === userId);

function goalsOf(level: number, points: number, group: LeagueGroup | undefined): Pick<Open, "up" | "stay"> {
  const { up, down } = LEAGUE_LEVELS[level - 1]!;
  const goalAt = (at: number) => ({ at, missing: Math.max(0, at - points) });
  return {
    up: up === null ? null : { ...goalAt(up), isLimited: league.isLimited(group?.members.length ?? 0) },
    stay: down === null ? null : goalAt(down)
  };
}

function dayOfMine(day: string, { now, isOn, career, run, group }: OwnWeek, me: GroupMember | undefined): league.LeagueDayState {
  const mine = me?.days.get(day);
  if (mine !== undefined) return finishedDay(day, mine, group?.bots.get(day), career.level);
  const today = league.dayOf(now);
  if (day !== today) return { day, state: day < today ? "missed" : "ahead" };
  if (run?.state === "playing") return { day, state: "playing", round: roundOf(run.actions) };
  return { day, state: isOn ? "open" : "off" };
}

export function groupTable(userId: string, now: number, group: LeagueGroup | undefined, looks: ReadonlyMap<string, ListLook>): league.LeagueGroupTable {
  const today = league.dayOf(now);
  const me = memberOf(group, userId);
  const rows = group === undefined || me === undefined ? [] : [...peopleOf(group, me, today, looks), ...botsOf(group, me, today)];
  return { week: league.weekOf(now), today, rows: rows.sort((one, other) => other.points - one.points) };
}

export function playerCard({ league: standing, ratings }: PlayerRecord, now: number): league.LeaguePlayerCard {
  const [latest] = ratings;
  const from = league.weekOf(now - (league.RATING_LINE_WEEKS - 1) * DAYS * DAY_MS);
  const weeks = ratings.filter(({ week }) => week >= from).map((kept) => ({ week: kept.week, rating: league.ratingOf(kept) }));
  return { league: standing, rating: latest === undefined ? null : { now: league.ratingOf(latest), weeks: weeks.reverse() } };
}

function peopleOf(group: LeagueGroup, me: GroupMember, today: string, looks: ReadonlyMap<string, ListLook>): Row[] {
  const everybody = ranked(group);
  const rising = new Set(league.risingOf(everybody));
  return group.members.map((member, nr) => {
    const { userId, publicKey, name, avatar, level } = member;
    const { points } = everybody[nr]!.entry;
    const loadout = looks.get(userId);
    return {
      kind: "person",
      player: { u: publicKey, name, avatar },
      ...(loadout === undefined ? {} : { loadout }),
      level,
      place: league.placeOf(points, everybody),
      isMe: member === me,
      goesUp: rising.has(userId),
      today: todayOf(member, me, group, today),
      points
    };
  });
}

function todayOf(member: GroupMember, me: GroupMember, { bots }: LeagueGroup, today: string): Today {
  if (!member.hasPlayedToday) return { state: "notPlayed" };
  if (!me.hasPlayedToday) return { state: "hidden" };
  return countedOr(dayScore(member.days.get(today)!, bots.get(today), member.level));
}

/** The marked bots, each day of theirs measured as one of the player's own would be. */
function botsOf({ bots }: LeagueGroup, { level, hasPlayedToday }: GroupMember, today: string): Row[] {
  return MARKED_BOTS.map((bot) => {
    const scoreOn = (results: DayBots | undefined): number | undefined => (results?.[bot] === undefined ? undefined : dayScore(results[bot], results, level));
    // The own game may have ended after its people were read and before its bots: then the rows are still those of before.
    const points = [...bots].reduce((sum, [day, results]) => (day === today && !hasPlayedToday ? sum : sum + (scoreOn(results) ?? 0)), 0);
    return { kind: "bot", bot, today: hasPlayedToday ? botsToday(scoreOn(bots.get(today)), bots.get(today)) : { state: "hidden" }, points };
  });
}

/** A day that the server's own bot has completed gets no result of another bot any more. */
function botsToday(score: number | undefined, results: DayBots | undefined): Today {
  return score === undefined && results?.server !== undefined ? { state: "notPlayed" } : countedOr(score);
}

const countedOr = (points: number | undefined): Today => (points === undefined ? { state: "counting" } : { state: "counted", points });

const ranked = (group: LeagueGroup) => group.members.map((member) => ({ userId: member.userId, level: member.level, entry: { points: pointsOf(member, group) } }));

/** What the days that are counted by now have brought. */
const pointsOf = ({ days, level }: GroupMember, { bots }: LeagueGroup): number => [...days].reduce((sum, [day, own]) => sum + (dayScore(own, bots.get(day), level) ?? 0), 0);

function finishedDay(day: string, mine: number, bots: DayBots | undefined, level: number): league.LeagueDayState {
  const [points, bot] = [dayScore(mine, bots, level), measuredBy(bots, level)];
  if (points === undefined || bot === undefined) return { day, state: "counting", mine };
  return { day, state: "counted", points, sum: bot === "server" ? null : { base: LEAGUE_CONFIG.base, mine, bot, club: bots![bot]! } };
}

function prizeFor(level: number, finished: number): Open["prize"] {
  const days = LEAGUE_CONFIG.prizeDays;
  return { done: Math.min(finished, days), days, earned: league.rewardOf(level, finished), whole: league.rewardOf(level, days) };
}

/** The last week with a game, and the absence after it, each only if it was not seen. */
function unseen({ level, away, shownWeek, last, missed }: LeagueCareer): Open["closed"] {
  if (last === null) return null;
  const isNew = (week: string): boolean => shownWeek === null || week > shownWeek;
  const weeks = missed.filter(isNew).length;
  // Only the level of today is kept: the one the player has seen last is worked out from that of their last week, by the rule of the closing.
  const atTheEnd = { userId: "", level: last.newLevel, away: away - missed.length };
  const from = league.afterAbsence(atTheEnd, missed.length - weeks).level;
  const gone = weeks > 0 && from !== level ? { weeks, from, to: level } : null;
  const result = isNew(last.week) ? resultOf(last) : null;
  return result === null && gone === null ? null : { week: missed.at(-1) ?? last.week, result, away: gone };
}

function resultOf(ended: EndedWeek): league.LeagueWeekResult {
  const { week, level, newLevel, place, people, points, days, bestBefore, topWeeks, rating } = ended;
  return {
    week,
    level,
    newLevel,
    outcome: outcomeOf(ended),
    place,
    people,
    hasWon: place === 1 && days > 0 && people > 1,
    points,
    isBest: bestBefore !== null && points > bestBefore,
    prize: prizeFor(level, days),
    topWeeks: newLevel === LEAGUE_LEVELS.length ? topWeeks : 0,
    rating: rating && { now: league.ratingOf(rating), change: league.ratingOf(rating) - rating.before }
  };
}

function outcomeOf({ level, newLevel, points }: EndedWeek): league.LeagueWeekResult["outcome"] {
  if (newLevel !== level) return newLevel > level ? "up" : "down";
  return league.hasEnough(level, points) ? "heldBack" : "stayed";
}
