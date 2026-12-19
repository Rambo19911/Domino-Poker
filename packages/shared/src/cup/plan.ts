/**
 * The stage path of a cup for any field size.
 *
 * Goal: from `n` players to four finalists with as few bots as possible and no
 * empty stage. Heats fill the next stage up to a power of two; from there every
 * stage is full tables of people.
 */
import { CUP_CONFIG } from "./config.js";

/** Who leaves a table for the next stage. */
export type StageRule = "heats" | "top2" | "win" | "final";

/**
 * What the client calls the stage. It translates the code; `roundOf` is shown
 * with the stage's `players` ("Round of 64").
 */
export type StageName = "heats" | "semifinals" | "roundOf" | "final";

interface StageShape {
  /** Position on the path, from 0. */
  readonly index: number;
  /** People entering the stage. */
  readonly players: number;
  readonly tables: number;
  /** Rounds every table of the stage plays: `CUP_CONFIG.roundsByStage` for the stage's name. */
  readonly rounds: number;
}

/** Stage 0 of a field above four: the only stage with a runners-up race. */
export interface HeatsStage extends StageShape {
  readonly rule: "heats";
  readonly name: "heats";
  /** Runners-up who advance besides the table winners. */
  readonly lucky: number;
  /** Seats no person fills. */
  readonly bots: number;
}

/** A full stage between the heats and the final. Never has a bot. */
export interface KnockoutStage extends StageShape {
  readonly rule: "top2" | "win";
  readonly name: "semifinals" | "roundOf";
}

export interface FinalStage extends StageShape {
  readonly rule: "final";
  readonly name: "final";
  /** Above zero only when the whole field is smaller than a table. */
  readonly bots: number;
}

export type Stage = HeatsStage | KnockoutStage | FinalStage;

/** A stage some players leave for the next one. */
export type AdvancingStage = HeatsStage | KnockoutStage;

const SEATS = CUP_CONFIG.tableSize;
const roundsOf = (name: StageName): number => CUP_CONFIG.roundsByStage[name];
/** Largest stage the client calls the semifinals. */
const SEMIFINAL_PLAYERS = SEATS * SEATS;

export function plan(n: number): Stage[] {
  if (n <= SEATS) {
    return [finalStage(0, n)];
  }
  const tables = Math.ceil(n / SEATS);
  const through = powerOfTwoAtLeast(tables);
  const heats: HeatsStage = {
    index: 0,
    rule: "heats",
    name: "heats",
    players: n,
    tables,
    rounds: roundsOf("heats"),
    lucky: through - tables,
    bots: tables * SEATS - n
  };
  const knockout = knockoutStages(through);
  return [heats, ...knockout, finalStage(knockout.length + 1, SEATS)];
}

/** Smallest power of two that seats one winner per heats table and fills a final. */
function powerOfTwoAtLeast(tables: number): number {
  let size = SEATS;
  while (size < tables) {
    size *= 2;
  }
  return size;
}

/** The full stages that bring `players` (a power of two) down to four. */
function knockoutStages(players: number): KnockoutStage[] {
  const stages: KnockoutStage[] = [];
  for (let left = players; left > SEATS; ) {
    const rule = halvesToPowerOfFour(left) ? "top2" : "win";
    const name = knockoutName(left);
    stages.push({ index: stages.length + 1, rule, name, players: left, tables: left / SEATS, rounds: roundsOf(name) });
    left = rule === "top2" ? left / 2 : left / SEATS;
  }
  return stages;
}

/** What the client calls a knockout stage that `players` enter. */
export function knockoutName(players: number): KnockoutStage["name"] {
  return players <= SEMIFINAL_PLAYERS ? "semifinals" : "roundOf";
}

/**
 * 8, 32, 128, 512: twice a power of four. Winner-only would leave such a stage
 * with half a table, so its tables send two; that lands on a power of four, and
 * winner-only stages reach four from there.
 */
function halvesToPowerOfFour(players: number): boolean {
  return Math.log2(players) % 2 === 1;
}

function finalStage(index: number, players: number): FinalStage {
  return { index, rule: "final", name: "final", players, tables: 1, rounds: roundsOf("final"), bots: SEATS - players };
}
