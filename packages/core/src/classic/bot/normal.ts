import { tileEquals } from "../../dominoTile";
import { openNumbers, placeTile } from "../rules";
import { SEATS } from "../seats";
import type { Hand, Line, Pip, Play } from "../types";
import type { ClassicBotView } from "./view";

/**
 * Noteikumu svari (03. daļa): viena vieta, lai tos pieskaņo ar mērījumu, nevis ar sajūtu.
 * 6. noteikumam ("iziet, ja var") svara nav: ar vienu kauliņu rokā katrs atļautais gājiens
 * jau ir iziešana, un bazāra nav (R2), tāpēc citas izvēles nav.
 *
 * Kā izvēlēti (2026-12-21): `normal` pret 3 × `easy`, koordinātu nolaišanās pa režģi uz 4000
 * sēklotām spēlēm (divas kārtas), pārbaudīts uz 10 000 citām sēklām: sākuma minējums
 * (1, 2, 2, 3, 3) uzvar 61,6 %, šie 63,8 %, bez noteikumiem (pirmais atļautais) 28,9 %. Punkti
 * ir lineāri, tāpēc nozīme ir tikai attiecībām; vērtības ir veseli skaitļi.
 */
export const BOT_WEIGHTS = Object.freeze({
  /** 1. Smagie vispirms: par katru nolikto aci. */
  pips: 1,
  /** 2. Dubultnieki agri: dubultnieku var likt tikai uz viena skaitļa. */
  double: 8,
  /** 3. Paturēt dažādību: par katru dažādo skaitli, kas pēc gājiena paliek rokā. */
  variety: 4,
  /** 4. Bloķēt: par katru galu un pretinieku, kurš uz gala skaitļa jau izlaida. */
  block: 2,
  /** 5. Skaitīt: par katru galu, kura skaitlis nevienam citam neder. */
  count: 16
} as const);

/** Katrs skaitlis ir uz 7 kauliņiem (R1). */
const TILES_PER_NUMBER = 7;

/**
 * Vai gala skaitlis citiem neder: visi tā kauliņi ir virknē vai manā rokā, tāpēc nevienam
 * citam tāda nav.
 */
function nobodyElseHas(pip: Pip, line: Line, rest: Hand): boolean {
  const onLine = line.tiles.filter((t) => t.left === pip || t.right === pip).length;
  const mine = rest.filter((t) => t.side1 === pip || t.side2 === pip).length;
  return onLine + mine === TILES_PER_NUMBER;
}

/** Cik pretinieku uz šī skaitļa jau izlaida, tātad atkal izlaidīs. */
function opponentsWithout(view: ClassicBotView, pip: Pip): number {
  return SEATS.filter((seat) => seat !== view.seat && view.passedOn[seat][pip]).length;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Cik dažādu skaitļu ir rokā. */
function distinctNumbers(hand: Hand): number {
  return new Set(hand.flatMap((t) => [t.side1, t.side2])).size;
}

/** Gājiena punkti pēc 03. daļas noteikumiem. */
export function normalScore(view: ClassicBotView, play: Play): number {
  const { side1, side2 } = play.tile;
  const rest = view.hand.filter((t) => !tileEquals(t, play.tile));
  const after: Line = placeTile(view.line, play);
  const ends = openNumbers(after);
  return (
    BOT_WEIGHTS.pips * (side1 + side2) +
    (side1 === side2 ? BOT_WEIGHTS.double : 0) +
    BOT_WEIGHTS.variety * distinctNumbers(rest) +
    BOT_WEIGHTS.block * sum(ends.map((pip) => opponentsWithout(view, pip))) +
    BOT_WEIGHTS.count * ends.filter((pip) => nobodyElseHas(pip, after, rest)).length
  );
}

/** `normal`: katram atļautajam gājienam punkti; uzvar lielākais, vienādiem pirmais. */
export function normalMove(view: ClassicBotView): Play {
  const [first] = view.plays;
  return view.plays.reduce(
    (best, play) => {
      const score = normalScore(view, play);
      return score > best.score ? { play, score } : best;
    },
    { play: first, score: normalScore(view, first) }
  ).play;
}
