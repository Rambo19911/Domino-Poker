import { league } from "@domino-poker/shared";

import { createSimulationRng } from "../random.js";
import { PLAYERS, type PlayerName } from "./days.js";
import { aheadOf, FOUR, personOf, type Measured } from "./measured.js";
import { errorOf, mean, swingOf } from "./numbers.js";
import { rateWeeks, type RatedStrength } from "./ratings.js";
import { careerOf, RULES_OF_THE_GAME, type LeagueCareer, type LeaguePerson, type LeagueRules } from "./weeks.js";

const { dayPoints, LEAGUE_CONFIG, LEAGUE_LEVELS } = league;

/**
 * How far the four are ahead of Medium. The concept counted from the server's own bot, 100 points a
 * day: 88 for a newcomer, 135 for a strong player. That is as much as Medium has over that bot, so
 * `base` for Medium is what a strong player comes to, and the others are as far below as they were.
 */
const STRENGTHS = { newcomer: -47, average: -35, good: -20, strong: 0 } as const satisfies Partial<Record<PlayerName, number>>;

/** Who plays how many days a week. The best is a strong player who gets more out of the same days. */
const WEEKS_OF: readonly (readonly [name: string, who: PlayerName, overMedium: number, days: number])[] = [
  ...[4, 5, 7].map((days) => ["newcomer", "newcomer", STRENGTHS.newcomer, days] as const),
  ...[4, 7].map((days) => ["average", "average", STRENGTHS.average, days] as const),
  ...[5, 7].map((days) => ["good", "good", STRENGTHS.good, days] as const),
  ...[5, 7].map((days) => ["strong", "strong", STRENGTHS.strong, days] as const),
  ["strong, thinks like the bots", "alike", STRENGTHS.strong, 7],
  ["the best", "strong", STRENGTHS.strong + 15, 7]
];

/** The concept's thresholds, before the three at the top were lowered. */
const CONCEPT_LEVELS = LEAGUE_LEVELS.map((level, index) => ({ ...level, ...{ 8: { up: 1_150, down: 850 }, 9: { down: 950 } }[index] }));

const whole = (value: number): number => Math.round(value);
const tenth = (value: number): number => Math.round(value * 10) / 10;
const percent = (value: number): string => `${tenth(value * 100)} %`;
const withError = (values: readonly number[]): string => `${tenth(mean(values))} ± ${tenth(errorOf(values))}`;
/** With the error of a standard deviation. */
const swingWithError = (values: readonly number[]): string => `${whole(swingOf(values))} ± ${tenth(swingOf(values) / Math.sqrt(2 * values.length))}`;

export function report(measured: Measured): void {
  reportPlayers(measured);
  reportWeeks(measured);
  reportStrong(measured);
  reportEpic(measured);
  reportTables(measured);
  reportRatings(measured);
}

function reportPlayers(measured: Measured): void {
  const others = ["server", "medium", "epic"] as const;
  console.log("\nA day: 7 rounds against three of the server's bots, everybody on the same tiles. ± is the standard error.");
  console.table(
    Object.fromEntries(
      (Object.keys(PLAYERS) as PlayerName[]).map((who) => {
        const own = (measured.days[who] ?? []).filter((points) => points !== null);
        const against = (show: (values: readonly number[]) => string, name: string) =>
          Object.fromEntries(others.filter((other) => other !== who).map((other) => [`${name} ${other}`, show(aheadOf(measured, who, other))]));
        const inLeague = (club: PlayerName): number => mean(aheadOf(measured, who, club).map((ahead) => dayPoints(ahead, 0, LEAGUE_CONFIG.base)));
        return [
          who,
          { days: own.length, points: withError(own), ...against(withError, "over"), ...against(swingWithError, "swing to"), "a day against Medium": tenth(inLeague("medium")), "against Epic": tenth(inLeague("epic")) }
        ];
      })
    )
  );
  const gap = aheadOf(measured, "medium", "server");
  console.log(`base: ${LEAGUE_CONFIG.serverBotBase} + what Medium has over the server's bot = ${tenth(LEAGUE_CONFIG.serverBotBase + mean(gap))} ± ${tenth(errorOf(gap))}; the game has ${LEAGUE_CONFIG.base}`);
}

const shown = ({ usualLevel, from, to, weeksToTop, topIn150, weeksOnTop, coins }: LeagueCareer) => ({
  "usual level": usualLevel,
  "four weeks of five": `${from}-${to}`,
  "half on 0-0 after, weeks": weeksToTop ?? "over 10 years",
  "on 0-0 within 150 weeks": percent(topIn150),
  "weeks of a year on 0-0": tenth(weeksOnTop),
  "coins a week": whole(coins)
});

const careersOf = (people: Readonly<Record<string, LeaguePerson>>, rules: LeagueRules) =>
  console.table(Object.fromEntries(Object.entries(people).map(([name, person]) => [name, shown(careerOf(person, rules, createSimulationRng(name)))])));

function reportWeeks(measured: Measured): void {
  const people = Object.fromEntries(
    WEEKS_OF.map(([name, who, overMedium, days]) => [`${name}: ${LEAGUE_CONFIG.base + overMedium} a day, ${days} days`, personOf(measured, who, overMedium, days)])
  );
  console.log("\nThe weeks, by the thresholds of the game");
  careersOf(people, RULES_OF_THE_GAME);
  console.log("\nThe weeks, by the thresholds of the concept: 0-0 from 1,150, stays from 950, level 9 stays from 850");
  careersOf(people, { ...RULES_OF_THE_GAME, levels: CONCEPT_LEVELS });
}

/** The same person, whose days swing so far. */
function swinging(person: LeaguePerson, swing: number): LeaguePerson {
  const { medium, epic } = person.against;
  const to = ({ ahead, swings }: typeof medium) => ({ ahead, swings: swings.map((one) => (one * swing) / swingOf(swings)) });
  return { ...person, against: { medium: to(medium), epic: to(epic) } };
}

function reportStrong(measured: Measured): void {
  console.log("\nWeeks until half of the strong players have been on 0-0, 7 days a week: by the points a day against Medium, and by how far a day swings");
  const swings = [25, 35, 45, 55, 65, 75];
  console.table(
    Object.fromEntries(
      [-10, -5, 0, 5, 10, 15].map((more) => {
        const person = personOf(measured, "strong", STRENGTHS.strong + more, 7);
        const weeks = swings.map((swing) => [`± ${swing}`, careerOf(swinging(person, swing), RULES_OF_THE_GAME, createSimulationRng(`${more}`)).weeksToTop ?? "over 520"]);
        return [LEAGUE_CONFIG.base + STRENGTHS.strong + more, Object.fromEntries(weeks)];
      })
    )
  );
}

/** How much better Epic is than Medium is not known well, and all days from level 6 on hang on it. */
function reportEpic(measured: Measured): void {
  const gap = aheadOf(measured, "epic", "medium");
  console.log(`\nThe same by what Epic is ahead of Medium. Measured: ${withError(gap)} from ${gap.length} days`);
  const weeksOf = (who: PlayerName, overMedium: number, epic: number): string => {
    const { days, against } = personOf(measured, who, overMedium, 7);
    const person = { days, against: { ...against, epic: { ...against.epic, ahead: overMedium - epic } } };
    const { weeksToTop, weeksOnTop } = careerOf(person, RULES_OF_THE_GAME, createSimulationRng(who));
    return `${weeksToTop ?? "over 520"}, then ${tenth(weeksOnTop)} a year`;
  };
  const strong = [["strong", "strong", 0], ["thinks like the bots", "alike", 0], ["strong, 5 a day less", "strong", -5]] as const;
  console.table(Object.fromEntries([0, 2, 4, 6, 8].map((epic) => [epic, Object.fromEntries(strong.map(([name, who, less]) => [name, weeksOf(who, less, epic)]))])));
}

const won = (own: number, other: number): number => (own === other ? 0.5 : Number(own > other));

/** In how many games the one of the row ends above the one of the column; the same points count half. */
function reportTables(measured: Measured): void {
  const games = measured.tables.filter((points) => points !== null);
  const above = (one: number, other: number): number => mean(games.map((points) => won(points[one]!, points[other]!)));
  // Two people who never met: the points of each come from days of their own against the server's bots.
  const apart = (one: PlayerName, other: PlayerName): number => {
    const [own, others] = [one, other].map((who) => gamesOf(measured, who)) as [number[], number[]];
    return mean(own.map((points, nth) => won(points, others[(nth + 1) % others.length]!)));
  };
  console.log(`\nOne of each at one table, ${games.length} games: how often the row ends above the column (in brackets: by points of games apart)`);
  const cell = (one: number, other: number): string => (one === other ? "" : `${percent(above(one, other))} (${percent(apart(FOUR[one]!, FOUR[other]!))})`);
  console.table(Object.fromEntries(FOUR.map((name, one) => [name, Object.fromEntries(FOUR.map((others, other) => [others, cell(one, other)]))])));
}

const gamesOf = ({ days }: Measured, who: PlayerName): number[] => (days[who] ?? []).filter((points) => points !== null);

function reportRatings(measured: Measured): void {
  const strengths = FOUR.map((who): RatedStrength => {
    const { ahead, swings } = personOf(measured, who, STRENGTHS[who], 7).against.medium;
    return { games: gamesOf(measured, who), days: swings.map((swing) => ahead + swing) };
  });
  for (const [name, among] of [["25 people of each strength", strengths], ["100 equally strong people", [strengths[3]!]]] as const) {
    console.log(`\nThe rating, ${name}, a year after the first half`);
    console.table(
      Object.fromEntries(
        [5, 20, 50].flatMap((gamesAWeek) =>
          [8, 6, 4, 3].map((gameFactor) => {
            const told = rateWeeks({ strengths: among, each: 100 / among.length, gamesAWeek, gameFactor, settle: 26, weeks: 52 }, createSimulationRng(`${gamesAWeek}`));
            return [
              `${gamesAWeek} games, factor ${gameFactor}`,
              { ratings: told.ratings.map(whole).join(" "), swing: whole(told.swing), ...(among.length > 1 && { "tells the better one": percent(told.tellsBetter) }), "weeks at the limit": percent(told.atLimit), "games not seen": percent(told.unseen) }
            ];
          })
        )
      )
    );
  }
}
