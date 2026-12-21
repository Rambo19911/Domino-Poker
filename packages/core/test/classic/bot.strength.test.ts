import { describe, expect, it } from "vitest";

import { createSeededRng } from "../../src/multiplayer/determinism";
import { SEATS, playBotMatch, type BotLevel, type Seat } from "../../src/classic";

/**
 * Botu stiprums sēklotā paraugā (03. daļa): 200 spēles katram mērījumam, bez `hard`. Uzvara =
 * spēles uzvara (1. vieta). Īpašais bots katrā spēlē sēž citā vietā (spēle % 4).
 *
 * Robežas: 03. daļas minimums (4 × `easy` katrs 20–30 %, `normal` pret 3 × `easy` ≥ 35 %,
 * 0 neatļautu gājienu) un šaurāka robeža no pirmā mērījuma (`classic:bots`, 10 000 spēles,
 * 2026-12-21): 4 × `easy` 24,3 / 24,8 / 25,0 / 25,9 %, `normal` pret 3 × `easy` 64,0 %. 200 spēlēm
 * standartkļūda ir ~3,4 punkti, tāpēc robeža 55 % ir ~2,5 standartkļūdas zem mērījuma: neitrāla
 * izmaiņa to neaizķer, bet `normal` vājināšana par ~10 punktiem testu salauž (pirmais atļautais
 * gājiens šeit uzvar 33,5 %). 4 × `easy` 200 spēlēm šaurāk par 20–30 % turēt nevar (tās jau ir
 * ±1,6 standartkļūdas). `hard` pret 3 × `normal` ir atsevišķi (`bot.hard.strength.test.ts`).
 */

const GAMES = 200;
/** Šaurākā robeža procentos (skat. augstāk). */
const NORMAL_FLOOR = 55;

interface Tally {
  readonly wins: [number, number, number, number];
  special: number;
  illegal: number;
}

function play(name: string, levelsFor: (special: Seat) => readonly [BotLevel, BotLevel, BotLevel, BotLevel]): Tally {
  const tally: Tally = { wins: [0, 0, 0, 0], special: 0, illegal: 0 };
  for (let game = 0; game < GAMES; game += 1) {
    const special: Seat = SEATS[game % 4] ?? 0;
    const seed = `strength:${name}:${game}`;
    const result = playBotMatch({ seed, target: 100 }, levelsFor(special), createSeededRng(`rng:${seed}`));
    const winner = result.standings[0];
    if (winner === undefined) throw new Error(`${seed}: the match did not finish`);
    tally.wins[winner] += 1;
    tally.special += winner === special ? 1 : 0;
    tally.illegal += result.illegal;
  }
  return tally;
}

const seating = (special: Seat, level: BotLevel, others: BotLevel): [BotLevel, BotLevel, BotLevel, BotLevel] => [
  special === 0 ? level : others,
  special === 1 ? level : others,
  special === 2 ? level : others,
  special === 3 ? level : others
];

describe("bot strength on a seeded sample", () => {
  it(`4 x easy: every seat wins 20-30 % of ${GAMES} games, so seat and lead give no edge`, () => {
    const tally = play("easy4", () => ["easy", "easy", "easy", "easy"]);
    for (const wins of tally.wins) {
      expect(wins / GAMES).toBeGreaterThanOrEqual(0.2);
      expect(wins / GAMES).toBeLessThanOrEqual(0.3);
    }
    expect(tally.illegal).toBe(0);
  });

  it(`1 normal vs 3 easy: normal wins at least 35 % (and at least ${NORMAL_FLOOR} %, from the first measurement)`, () => {
    const tally = play("normal", (special) => seating(special, "normal", "easy"));
    expect(tally.special / GAMES).toBeGreaterThanOrEqual(0.35);
    expect((100 * tally.special) / GAMES).toBeGreaterThanOrEqual(NORMAL_FLOOR);
    expect(tally.illegal).toBe(0);
  });
});
