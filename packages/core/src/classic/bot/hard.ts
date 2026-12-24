import { getFullSet, tileEquals } from "../../dominoTile";
import type { MultiplayerRng } from "../../multiplayer/determinism";
import { applyClassicCommand } from "../applyClassicCommand";
import { CLASSIC_CONFIG } from "../config";
import { isTile } from "../parse";
import { SEATS } from "../seats";
import type { ClassicState, Hands, Play, RoundResult, Seat, Tile } from "../types";
import { normalScore } from "./normal";
import type { ClassicBotView } from "./view";

/**
 * `hard` (03. daļa): `normal` + iespējamo roku izspēle. Izlozē pretinieku rokas, kas sakrīt ar
 * visu zināmo, un katram atļautajam gājienam katrā izlozē izspēlē raundu līdz beigām ar `normal`
 * visiem. Darbu ierobežo izložu skaits, nevis pulkstenis, tāpēc tā pati sēkla dod to pašu gājienu.
 */

/** Izlozes uz gājienu (03. daļa: sākuma vērtība N = 64). */
export const HARD_PLAYOUTS = 64;

const FULL_SET: readonly Tile[] = getFullSet().filter(isTile);

/** Kauliņš, kas vēl jāiedala, un vietas, kurām tas var būt. */
interface Unseen {
  readonly tile: Tile;
  readonly seats: readonly Seat[];
}

/**
 * Viena iespējamā izdale: mana roka, kā ir, un katrs neredzētais kauliņš (ne virknē, ne manā
 * rokā) tieši vienam pretiniekam, katram tik, cik viņam ir, un nevienam ar skaitli, uz kura
 * viņš izlaida. Kauliņi iet nejaušā secībā (visvairāk ierobežotie pirmie), katrs nejaušai vietai
 * ar brīvu vietu; bez izlaišanām katra izdale tāpēc ir vienlīdz iespējama, kā sajaucot un
 * izdalot. Ja vieta paliek nepiepildāma, atkāpjas. `undefined` tikai skatam, kādu neviena spēle
 * nevar dot.
 */
export function sampleHands(view: ClassicBotView, rng: MultiplayerRng): Hands | undefined {
  const fits = (tile: Tile, seat: Seat): boolean => !view.passedOn[seat][tile.side1] && !view.passedOn[seat][tile.side2];
  const unseen: Unseen[] = shuffled(FULL_SET.filter((tile) => !seen(view, tile)), rng)
    .map((tile) => ({ tile, seats: SEATS.filter((seat) => fits(tile, seat)) }))
    .sort((a, b) => a.seats.length - b.seats.length);
  const room: Room = [...view.handCounts];
  room[view.seat] = 0; // mana roka ir zināma: man neiedala neko
  const held: Held = [[], [], [], []];
  held[view.seat] = [...view.hand];
  return deal(unseen, 0, room, held, rng) ? held : undefined;
}

/** Cik kauliņu katrai vietai vēl jāiedala. */
type Room = [number, number, number, number];
type Held = [Tile[], Tile[], Tile[], Tile[]];

/** Kauliņš ir virknē vai manā rokā. */
function seen(view: ClassicBotView, tile: Tile): boolean {
  const onLine = view.line.tiles.some((p) => tileEquals({ side1: p.left, side2: p.right }, tile));
  return onLine || view.hand.some((t) => tileEquals(t, tile));
}

/** Iedala `unseen[index..]`; ja kāda vieta paliek nepiepildāma, atkāpjas. */
function deal(unseen: readonly Unseen[], index: number, room: Room, held: Held, rng: MultiplayerRng): boolean {
  const next = unseen[index];
  if (next === undefined) {
    return true;
  }
  for (const seat of shuffled(next.seats.filter((seat) => room[seat] > 0), rng)) {
    room[seat] -= 1;
    held[seat].push(next.tile);
    if (deal(unseen, index + 1, room, held, rng)) {
      return true;
    }
    room[seat] += 1;
    held[seat].pop();
  }
  return false;
}

/** Nejauša secība jaunā masīvā: katru nākamo ņem nejauši no atlikušajiem. */
function shuffled<T>(items: readonly T[], rng: MultiplayerRng): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (pool.length > 0) {
    out.push(...pool.splice(Math.floor(rng() * pool.length), 1));
  }
  return out;
}

/** Izspēlēta raunda vērtējums manām acīm (03. daļa): mans ieguvums mīnus pretinieka ieguvums. */
export function roundSwing(result: RoundResult, me: Seat): number {
  if (result.kind === "blockedTie") {
    return 0;
  }
  return result.winner === me ? result.gain : -result.gain;
}

/**
 * Izspēlē raundu vienā izlozē: es lieku `play`, tālāk visi liek ar `normal`. To dara pats kodols
 * (pulksteņa gājiens R13 ir tieši `normal`), tāpēc noteikumi šeit netiek atkārtoti. Kopsummas,
 * raunda numurs un mērķis raunda iznākumu neietekmē; tie ir tikai, lai stāvoklis būtu pilns.
 */
function playout(view: ClassicBotView, hands: Hands, play: Play): number {
  const start: ClassicState = {
    rules: "classic",
    seed: "playout",
    target: CLASSIC_CONFIG.target.max,
    totals: [0, 0, 0, 0],
    round: 1,
    turnId: 0,
    gains: [],
    phase: { kind: "playing", hands, line: view.line, turn: view.seat, passesInRow: 0, lead: view.seat, passedOn: view.passedOn }
  };
  let step = applyClassicCommand(start, { type: "PLAY", seat: view.seat, turnId: 0, ...play });
  while (step.errors.length === 0 && step.state.phase.kind === "playing") {
    step = applyClassicCommand(step.state, { type: "TIMEOUT", seat: step.state.phase.turn, turnId: step.state.turnId });
  }
  // Ar atteiktu komandu (to neviena īsta pozīcija nedod) izloze neko nesaka: 0.
  const { phase } = step.state;
  return phase.kind === "playing" ? 0 : roundSwing(phase.result, view.seat);
}

/** Labākais gājiens pēc izspēļu summas; vienādiem pēc `normal` punktiem, tad pirmais. */
export function hardMove(view: ClassicBotView, rng: MultiplayerRng): Play {
  if (view.plays.length === 1) {
    return view.plays[0];
  }
  const worlds = Array.from({ length: HARD_PLAYOUTS }, () => sampleHands(view, rng)).filter(
    (hands): hands is Hands => hands !== undefined
  );
  return view.plays
    .map((play) => ({
      play,
      total: worlds.reduce((sum, hands) => sum + playout(view, hands, play), 0),
      normal: normalScore(view, play)
    }))
    .reduce((best, next) => (next.total > best.total || (next.total === best.total && next.normal > best.normal) ? next : best))
    .play;
}
