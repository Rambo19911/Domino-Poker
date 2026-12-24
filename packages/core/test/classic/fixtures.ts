import type {
  ClassicState,
  Hands,
  Line,
  PassedOn,
  PassesInRow,
  Pip,
  PipFlags,
  PlacedTile,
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

/**
 * Virkne no kreisā uz labo; katrs "a-b" ir nolikts ar `a` pa kreisi un `b` pa labi.
 * `first`: kur virknē ir raunda pirmais kauliņš (noklusējums: kreisajā galā).
 * "a-b@s": seat `s` played it; without it the tile does not say, as in a match from before tiles did.
 */
export function line(text: string, first = 0): Line {
  const placed = (text.trim() === "" ? [] : text.trim().split(/\s+/)).map((one): PlacedTile => {
    const [faces, seat] = one.split("@");
    const [left, right] = halves(faces!);
    return seat === undefined ? { left, right } : { left, right, seat: Number(seat) as Seat };
  });
  placed.forEach((current, index) => {
    const next = placed[index + 1];
    if (next !== undefined && current.right !== next.left) {
      throw new Error(`Fixture line does not chain at position ${index}: ${text}`);
    }
  });
  return { tiles: placed, first };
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
  /** Skaitļi, uz kuriem katra vieta šajā raundā jau izlaida, piem. `["", "3 5", "", ""]`. */
  readonly passedOn?: readonly [string, string, string, string];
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
  const texts = fixture.passedOn ?? ["", "", "", ""];
  const passedOn: PassedOn = [pipFlags(texts[0]), pipFlags(texts[1]), pipFlags(texts[2]), pipFlags(texts[3])];
  assertPassesHonest(hands, passedOn);
  return {
    rules: "classic",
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
      lead: fixture.lead ?? fixture.turn,
      passedOn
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

/** "3 5" → karogi, kur 3. un 5. ir `true`. */
export function pipFlags(text: string): PipFlags {
  const listed = text.trim() === "" ? [] : text.trim().split(/\s+/).map(pip);
  const has = (p: Pip): boolean => listed.includes(p);
  return [has(0), has(1), has(2), has(3), has(4), has(5), has(6)];
}

/** Karogi atpakaļ tekstā katrai vietai: `["", "3 5", "", ""]`. */
export function passedText(passedOn: PassedOn): string[] {
  return passedOn.map((flags) => PIPS.filter((p) => flags[p]).join(" "));
}

/** Vieta, kas izlaida uz skaitļa, to nevar turēt rokā (R7): kļūdaini uzrakstīts gadījums neiztur. */
function assertPassesHonest(hands: Hands, passedOn: PassedOn): void {
  hands.forEach((hand, seat) => {
    const liar = hand.find((t) => passedOn[seat]?.[t.side1] === true || passedOn[seat]?.[t.side2] === true);
    if (liar !== undefined) {
      throw new Error(`Fixture seat ${seat} passed on a number but holds ${key(liar)}.`);
    }
  });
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
