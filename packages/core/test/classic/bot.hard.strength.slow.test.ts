import { describe, expect, it } from "vitest";

import { createSeededRng } from "../../src/multiplayer/determinism";
import { SEATS, playBotMatch, type BotLevel, type Seat } from "../../src/classic";

/**
 * `hard` pret 3 × `normal` sēklotā paraugā (03. daļa): izspēle tiešām palīdz. Šis ir lēnākais
 * stipruma tests (~170 ms spēlē, 200 spēles ~40 s), tāpēc tas nav noklusējuma komplektā:
 * `npm run test:slow -w packages/core`. Spēļu skaits `CLASSIC_HARD_GAMES` (noklusējums 200).
 *
 * Robeža: 03. daļas minimums 30 %. Pirmais mērījums (`classic:bots`, 2000 spēles, 2026-12-21):
 * `hard` uzvarēja 39,5 %, pēc pēdējām refaktorēšanām (cita izložu secība) 39,8 %. 200 spēlēm
 * standartkļūda ir ~3,5 punkti, tāpēc šaurāka robeža no mērījuma (~2,5 standartkļūdas zem tā)
 * arī ir ~30 %: minimums un mērījuma robeža sakrīt.
 */

// The core is browser-safe and has no Node types; the test runs under Node, where `process` exists.
declare const process: { readonly env: Readonly<Record<string, string | undefined>> };
const GAMES = Number(process.env.CLASSIC_HARD_GAMES ?? 200);

const seating = (special: Seat): [BotLevel, BotLevel, BotLevel, BotLevel] => [
  special === 0 ? "hard" : "normal",
  special === 1 ? "hard" : "normal",
  special === 2 ? "hard" : "normal",
  special === 3 ? "hard" : "normal"
];

describe("hard bot strength on a seeded sample", () => {
  it(`1 hard vs 3 normal: hard wins at least 30 % of ${GAMES} games, with no illegal move`, () => {
    let wins = 0;
    let illegal = 0;
    for (let game = 0; game < GAMES; game += 1) {
      const special: Seat = SEATS[game % 4] ?? 0;
      const seed = `strength:hard:${game}`;
      const result = playBotMatch({ seed, target: 100 }, seating(special), createSeededRng(`rng:${seed}`));
      wins += result.standings[0] === special ? 1 : 0;
      illegal += result.illegal;
    }
    console.info(`hard vs 3 normal: ${wins}/${GAMES} won`);
    expect(wins / GAMES).toBeGreaterThanOrEqual(0.3);
    expect(illegal).toBe(0);
  }, 300_000);
});
