import { pieceOf } from "../crystal/sheet";
import { FISSURE, KEY, PILLARS, RAYS, SPARK, STEPS, STONES, WING_EDGE, WINGS, type Pieces } from "./gatePieces";

/** The gate as elements, all of it counted from its own point: the one its wings open about. How they look is in entrance.css. */

/** A wing, in pixels of the table. */
const WING = 85.8;
/** Between the two wings, to each side of the middle. */
const GAP = 0.8;
/** With more letters than this a name is wider than the gate. */
const LONG_NAME = 12;

function part(className: string, ...inside: readonly (Node | string)[]): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.append(...inside);
  return element;
}

const light = (className: string): HTMLElement => {
  const element = document.createElement("i");
  element.className = className;
  return element;
};

const drawn = ({ sheet, pieces }: Pieces): HTMLElement[] => pieces.map((piece) => pieceOf(sheet, piece));
const one = (pieces: Pieces): HTMLElement => drawn(pieces)[0]!;

export interface Wing {
  /** Which way it opens: -1 for the left one. */
  readonly side: -1 | 1;
  readonly wing: HTMLElement;
  readonly shade: HTMLElement;
}

/** A wing has a face, the edge that meets the viewer as it stands open, and the shade it falls into as the light comes from behind it. */
function wingOf(side: -1 | 1): Wing {
  const [isLeft, face, edge, shade] = [side < 0, drawn(WINGS)[side < 0 ? 0 : 1]!, one(WING_EDGE), light("gateShade")];
  const wing = part("gateWing", face, edge, shade);
  Object.assign(wing.style, { left: `${isLeft ? -WING - GAP : GAP}px`, transformOrigin: isLeft ? "0 50%" : "100% 50%" });
  const [, , thick] = WING_EDGE.pieces[0]!;
  Object.assign(edge.style, { left: `${(isLeft ? WING : 0) - thick / WING_EDGE.sheet.unit / 2}px`, transform: `translateZ(-5px) rotateY(${-side * 90}deg)` });
  shade.style.borderRadius = isLeft ? `${WING}px 0 0 0` : `0 ${WING}px 0 0`;
  return { side, wing, shade };
}

export interface GateParts {
  readonly node: HTMLElement;
  /** The dark behind it, on which gold and light stand out in every look. */
  readonly bed: HTMLElement;
  /** Where the edge of the table breaks open. */
  readonly crack: HTMLElement;
  /** The light that falls out of it on the steps. */
  readonly spill: HTMLElement;
  /** All that is pressed together to a line at its end. */
  readonly body: HTMLElement;
  readonly halo: HTMLElement;
  readonly rays: readonly HTMLElement[];
  readonly beyond: HTMLElement;
  readonly beams: HTMLElement;
  readonly steps: HTMLElement;
  readonly pillars: readonly HTMLElement[];
  readonly stones: readonly HTMLElement[];
  readonly key: HTMLElement;
  /** The whole of its stone once more, with its light on. */
  readonly lit: HTMLElement;
  /** In the key of the arch: the crest, or for who has none a stone of its own. */
  readonly crest: HTMLElement;
  readonly wings: readonly Wing[];
  /** Both wings, as they come out of the ground. */
  readonly leaves: HTMLElement;
  readonly bloom: HTMLElement;
  readonly flash: HTMLElement;
  readonly star: HTMLElement;
  readonly line: HTMLElement;
  readonly name: HTMLElement;
  /** What flies as the line bursts. */
  readonly air: HTMLElement;
}

/** `address`: of the crest's picture, null for who has none. */
export function gateParts(called: string, address: string | null): GateParts {
  const [bed, spill, line, bloom, flash] = [light("gateBed"), light("gateSpill"), light("gateLine"), light("gateBloom"), light("gateFlash")];
  const crack = part("gateCrack", light("gateCrackGlow"), one(FISSURE));
  const rays = [0, 1, 2].map(() => part("gateRays", one(RAYS)));
  const halo = part("gateHalo", light("gateGlow"), ...rays);
  const beams = part("gateBeams", one(RAYS));
  const beyond = part("gateBeyond", light("gateWhite"), beams);
  const [steps, pillars, stones, key] = [one(STEPS), drawn(PILLARS), drawn(STONES), one(KEY)];
  const lit = part("gateLit", ...[STEPS, PILLARS, STONES, KEY].flatMap(drawn));
  const crest = light("gateCrest");
  if (address !== null) crest.style.setProperty("--gate-crest", `url(${address})`);
  const wings = ([-1, 1] as const).map(wingOf);
  const leaves = part("", ...wings.map(({ wing }) => wing));
  const star = one(SPARK);
  star.classList.add("gateStar");
  const body = part("gateBody", halo, beyond, part("gateGround", part("", steps, ...pillars)), part("gateArch", ...stones, key), lit, crest, part("gateLeaves", leaves), bloom, flash, star);
  const name = part("gateName", called);
  if (called.length > LONG_NAME) name.dataset.long = "";
  const air = part("gateAir");
  const node = part("gate", bed, crack, spill, body, line, name, air);
  // Its player's name is on their seat as well.
  node.setAttribute("aria-hidden", "true");
  return { node, bed, crack, spill, body, halo, rays, beyond, beams, steps, pillars, stones, key, lit, crest, wings, leaves, bloom, flash, star, line, name, air };
}
