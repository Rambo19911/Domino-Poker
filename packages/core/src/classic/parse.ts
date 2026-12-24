import { parseLightningSetup } from "../reveal";
import { CLASSIC_CONFIG } from "./config";
import { SEATS } from "./seats";
import type { ClassicCommand, ClassicSetup, End, Pip, Rules, Seat, Tile } from "./types";

/**
 * Robeža: ārējos datus (servera ziņu, SP pārlūka komandu, saglabātu `moves`) pārbauda šeit,
 * vienreiz. Iekšā kodols uzticas tipiem. Nekas šeit nemet izņēmumu: nederīgs ievads dod
 * `undefined`, un izsaucējs to pārvērš kļūdā.
 */

const PIPS: readonly Pip[] = [0, 1, 2, 3, 4, 5, 6];
const ENDS: readonly End[] = ["left", "right"];
const RULES: readonly Rules[] = ["classic", "fives"];

/** Lauks no nezināmas vērtības; `undefined`, ja tas nav objekts. */
function field(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const found: unknown = Reflect.get(value, name);
  return found;
}

function isPip(value: unknown): value is Pip {
  return PIPS.some((candidate) => candidate === value);
}

/** Kauliņš ar abām pusēm 0–6. To pašu lieto izdalei, lai kopīgais `DominoTile` kļūst par `Tile`. */
export function isTile(value: unknown): value is Tile {
  return isPip(field(value, "side1")) && isPip(field(value, "side2"));
}

function asSeat(value: unknown): Seat | undefined {
  return SEATS.find((candidate) => candidate === value);
}

function asEnd(value: unknown): End | undefined {
  return ENDS.find((candidate) => candidate === value);
}

function asTile(value: unknown): Tile | undefined {
  return isTile(value) ? { side1: value.side1, side2: value.side2 } : undefined;
}

function asTurnId(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined;
}

/** Mērķis 50..300 ar soli 50 (R11); robeža `min` pati ir soļa daudzkārtnis. */
function isTarget(value: unknown): value is number {
  const { min, max, step } = CLASSIC_CONFIG.target;
  return Number.isInteger(value) && Number(value) >= min && Number(value) <= max && Number(value) % step === 0;
}

function asRules(value: unknown): Rules | undefined {
  return value === undefined ? "classic" : RULES.find((candidate) => candidate === value);
}

/** The setup of either game, always with its rules. */
export function parseClassicSetup(input: unknown): (ClassicSetup & { readonly rules: Rules }) | undefined {
  const rules = asRules(field(input, "rules"));
  const seed = field(input, "seed");
  const target = field(input, "target");
  if (rules === undefined || typeof seed !== "string" || seed.length === 0 || !isTarget(target)) {
    return undefined;
  }
  const owners = field(input, "lightning");
  if (owners === undefined) {
    return { rules, seed, target };
  }
  const lightning = parseLightningSetup(owners);
  return lightning === undefined ? undefined : { rules, seed, target, lightning };
}

/** Komanda ar tikai zināmajiem laukiem; `undefined`, ja tā nav derīga. */
export function parseClassicCommand(input: unknown): ClassicCommand | undefined {
  const type = field(input, "type");
  if (type === "NEXT_ROUND") {
    return { type };
  }
  const seat = asSeat(field(input, "seat"));
  const turnId = asTurnId(field(input, "turnId"));
  if (seat === undefined || turnId === undefined) {
    return undefined;
  }
  if (type === "TIMEOUT") {
    return { type, seat, turnId };
  }
  const tile = asTile(field(input, "tile"));
  const end = asEnd(field(input, "end"));
  return type === "PLAY" && tile !== undefined && end !== undefined
    ? { type, seat, turnId, tile, end }
    : undefined;
}
