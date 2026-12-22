import type { End, Hand, Hands, Line, PassedOn, Pip, PipFlags, PlacedTile, Play, Seat, Tile } from "./types";

/**
 * Tīri noteikumu palīgi (R6, R7). Tos lieto kodols, un tos pašus klients lieto izcelšanai;
 * servera atteikums vienmēr uzvar (02. daļa).
 */

/** Virknes vaļējo galu skaitļi; `null` uz tukšas virknes. */
export function lineEnds(line: Line): { readonly left: Pip; readonly right: Pip } | null {
  const first = line.tiles[0];
  if (first === undefined) {
    return null;
  }
  // Virkne nav tukša, tāpēc pēdējais kauliņš ir; `first` aizstāj to tikai tipu dēļ.
  const last = line.tiles[line.tiles.length - 1];
  return { left: first.left, right: (last === undefined ? first : last).right };
}

/** Abu vaļējo galu skaitļi (var būt vienādi); tukšai virknei neviena. */
export function openNumbers(line: Line): readonly Pip[] {
  const ends = lineEnds(line);
  return ends === null ? [] : [ends.left, ends.right];
}

/**
 * Katrs atļautais `(tile, end)` pāris (R6). Uz tukšas virknes der katrs kauliņš un gals netiek
 * ņemts vērā, tāpēc katrs kauliņš ir vienreiz ar `end: "left"`. Ja kauliņš der abos galos,
 * tas ir divreiz, arī tad, ja abi gali rāda vienu skaitli (02. daļa: virkne izskatās citādi).
 */
export function legalPlays(hand: Hand, line: Line): readonly Play[] {
  const ends = lineEnds(line);
  if (ends === null) {
    return hand.map((tile) => ({ tile, end: "left" }));
  }
  return hand.flatMap((tile) => [
    ...playsAt(tile, "left", ends.left),
    ...playsAt(tile, "right", ends.right)
  ]);
}

function playsAt(tile: Tile, end: End, value: Pip): readonly Play[] {
  return tile.side1 === value || tile.side2 === value ? [{ tile, end }] : [];
}

/**
 * Noliek atļautu gājienu (izsaucējs to jau pārbaudīja ar `legalPlays`). Jaunais kauliņš
 * pieskaras galam ar sakrītošo skaitli, otrs skaitlis kļūst par jauno galu. Dubultnieks
 * gala skaitli nemaina: tas stāv šķērsām un jaunus galus neatver (R6). Pirmais kauliņš
 * tukšā virknē stāv tā, kā to tur roka (`side1` pa kreisi); izdalītie kauliņi visi ir
 * "mazākais-lielākais", tāpēc spēlē mazākais skaitlis ir pa kreisi. Kauliņš kreisajā galā
 * pabīda raunda pirmo kauliņu par vienu vietu (`first`).
 * `seat`: who plays it.
 */
export function placeTile(line: Line, play: Play, seat?: Seat): Line {
  const ends = lineEnds(line);
  if (ends === null) {
    return { tiles: [{ left: play.tile.side1, right: play.tile.side2, seat }], first: 0 };
  }
  if (play.end === "left") {
    return { tiles: [{ ...facing(play.tile, ends.left, "left"), seat }, ...line.tiles], first: line.first + 1 };
  }
  return { tiles: [...line.tiles, { ...facing(play.tile, ends.right, "right"), seat }], first: line.first };
}

function facing(tile: Tile, touching: Pip, end: End): PlacedTile {
  const outward = tile.side1 === touching ? tile.side2 : tile.side1;
  return end === "left" ? { left: outward, right: touching } : { left: touching, right: outward };
}

/** Rokas acis: visu tās kauliņu abu pušu summa. */
export function handPips(hand: Hand): number {
  return hand.reduce((sum, tile) => sum + tile.side1 + tile.side2, 0);
}

/** R10: uzvarētājs saņem pārējo trīs roku acis; savas netiek atņemtas. */
export function roundGain(hands: Hands, winner: Seat): number {
  return hands.reduce((sum, hand, seat) => (seat === winner ? sum : sum + handPips(hand)), 0);
}

/** Karogi tiem skaitļiem, kuriem `has` ir patiess. */
export function pipFlagsWhere(has: (pip: Pip) => boolean): PipFlags {
  return [has(0), has(1), has(2), has(3), has(4), has(5), has(6)];
}

/** Raunda sākums: neviens vēl nav izlaidis. */
export const NO_PASSES: PassedOn = [
  pipFlagsWhere(() => false),
  pipFlagsWhere(() => false),
  pipFlagsWhere(() => false),
  pipFlagsWhere(() => false)
];

/** R7: vieta izlaida, tātad tai nav neviena vaļējā gala skaitļa. Tos pievieno tās karogiem. */
export function rememberPass(passedOn: PassedOn, seat: Seat, line: Line): PassedOn {
  const open = openNumbers(line);
  const flags = passedOn[seat];
  const next: [PipFlags, PipFlags, PipFlags, PipFlags] = [...passedOn];
  next[seat] = pipFlagsWhere((pip) => flags[pip] || open.includes(pip));
  return next;
}
