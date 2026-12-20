import type {
  ClassicState,
  Hands,
  Line,
  PassesInRow,
  Pip,
  RoundGain,
  Seat,
  Tile,
  Totals
} from "../../src/classic";

/**
 * Zelta gadījumu palīgi: rokas un virkne rakstāmas kā teksts ("3-1 4-4"), lai testu var
 * izlasīt cilvēks, kas spēli nepazīst. Palīgi paši pārbauda, ka kauliņš nav divreiz un ka
 * virknes kaimiņi saskaras ar vienādiem skaitļiem, tāpēc kļūdaini uzrakstīts gadījums
 * neiztur jau pirms dzinēja.
 */

const PIPS: readonly Pip[] = [0, 1, 2, 3, 4, 5, 6];

function pip(text: string): Pip {
  const value = PIPS.find((candidate) => String(candidate) === text);
  if (value === undefined) {
    throw new Error(`Fixture pip must be 0..6, got "${text}".`);
  }
  return value;
}

function halves(text: string): readonly [Pip, Pip] {
  const [a, b, ...rest] = text.split("-");
  if (a === undefined || b === undefined || rest.length > 0) {
    throw new Error(`Fixture tile must look like "3-1", got "${text}".`);
  }
  return [pip(a), pip(b)];
}

export function tile(text: string): Tile {
  const [side1, side2] = halves(text);
  return { side1, side2 };
}

export function tiles(text: string): Tile[] {
  return text.trim() === "" ? [] : text.trim().split(/\s+/).map(tile);
}

/** Virkne no kreisā uz labo; katrs "a-b" ir nolikts ar `a` pa kreisi un `b` pa labi. */
export function line(text: string): Line {
  const placed = tiles(text).map((t) => ({ left: t.side1, right: t.side2 }));
  placed.forEach((current, index) => {
    const next = placed[index + 1];
    if (next !== undefined && current.right !== next.left) {
      throw new Error(`Fixture line does not chain at position ${index}: ${text}`);
    }
  });
  return { tiles: placed };
}

/** Kauliņa atslēga neatkarīgi no virziena; der arī kopīgajam `DominoTile` no izdales. */
export function key(t: { readonly side1: number; readonly side2: number }): string {
  return t.side1 <= t.side2 ? `${t.side1}-${t.side2}` : `${t.side2}-${t.side1}`;
}

export interface PlayingFixture {
  readonly hands: readonly [string, string, string, string];
  readonly line?: string;
  readonly turn: Seat;
  readonly lead?: Seat;
  readonly passesInRow?: PassesInRow;
  readonly totals?: Totals;
  readonly target?: number;
  readonly round?: number;
  readonly turnId?: number;
  readonly gains?: readonly RoundGain[];
}

/** Raunda vidus ar dotajām rokām un virkni. Kauliņš nedrīkst būt divās vietās. */
export function playing(fixture: PlayingFixture): ClassicState {
  const hands: Hands = [
    tiles(fixture.hands[0]),
    tiles(fixture.hands[1]),
    tiles(fixture.hands[2]),
    tiles(fixture.hands[3])
  ];
  const tableLine = line(fixture.line ?? "");
  assertNoDuplicates(hands, tableLine);
  return {
    seed: "golden",
    target: fixture.target ?? 100,
    totals: fixture.totals ?? [0, 0, 0, 0],
    round: fixture.round ?? 2,
    turnId: fixture.turnId ?? 10,
    gains: fixture.gains ?? [],
    phase: {
      kind: "playing",
      hands,
      line: tableLine,
      turn: fixture.turn,
      passesInRow: fixture.passesInRow ?? 0,
      lead: fixture.lead ?? fixture.turn
    }
  };
}

function assertNoDuplicates(hands: Hands, tableLine: Line): void {
  const all = [
    ...hands.flat().map(key),
    ...tableLine.tiles.map((p) => key({ side1: p.left, side2: p.right }))
  ];
  const seen = new Set<string>();
  for (const k of all) {
    if (seen.has(k)) {
      throw new Error(`Fixture tile ${k} is in two places.`);
    }
    seen.add(k);
  }
}

/** Virknes gali kā "kreisais/labais", lai tests salīdzina vienu rindu. */
export function ends(l: Line): string {
  const first = l.tiles[0];
  const last = l.tiles[l.tiles.length - 1];
  return first === undefined || last === undefined ? "empty" : `${first.left}/${last.right}`;
}

/** Virkne atpakaļ tekstā, tā pati forma kā `line()`. */
export function lineText(l: Line): string {
  return l.tiles.map((p) => `${p.left}-${p.right}`).join(" ");
}
