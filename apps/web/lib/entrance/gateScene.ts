import { forever, goesWith, once, quiet, seed } from "../crystal/motion";
import { pieceOf } from "../crystal/sheet";
import { gateParts, type GateParts, type Wing } from "./gateParts";
import { CHUNKS, GRAINS } from "./gatePieces";
import { REACH, spotOf, type Spot } from "./gatePlace";

/**
 * Grand Entrance: the edge of the table breaks open, a gate of amethyst and gold builds itself stone by stone, its wings open
 * towards the viewer, and the player comes forward out of the light. Then it shuts to a line, which bursts into dust. Its
 * sound is made to these times.
 */

/** When what begins, in ms from the first crack. It is over after `GATE_MS`. */
const AT = { rises: 70, stones: 330, key: 640, opens: 760, comes: 860, crest: 1010, name: 1080, shuts: 1780, line: 1950, dust: 2050 } as const;

/** How far a wing opens, in degrees. */
const WIDE = 66;
/** Where the player stands in the gate, under its point. */
const STANDS = 60;
/** Where the light flies along the line from its top to the foot of the gate. */
const DUST = { from: -REACH.up * 0.9, foot: 206 } as const;
/** How many specks fly out of it. */
const SPECKS = { computer: 110, phone: 64 } as const;

/** When a stone of the arch begins to come: from both feet up to the key, the right side a moment later. */
const stoneAt = (nth: number): number => AT.stones + (nth % 4) * 62 + (nth > 3 ? 24 : 0);

/** Plays from `at` on for `ms`: before that the first frame holds, and after it the last one. */
const plays = (element: Element, frames: Keyframe[], at: number, ms: number, more: KeyframeAnimationOptions = {}): Animation | undefined => once(element, frames, ms, { delay: at, fill: "both", ...more });

type TimedFrame = Keyframe & { readonly at: number };

/**
 * The same with a time for each frame. What moves twice, as a door that opens and shuts, is written so: two motions of one
 * property on one element are not given to the graphics card.
 */
function timed(element: Element, frames: readonly TimedFrame[]): Animation | undefined {
  const from = frames[0]!.at;
  const ms = frames.at(-1)!.at - from;
  return plays(element, frames.map(({ at, ...frame }) => ({ ...frame, offset: (at - from) / ms })), from, ms);
}

const SOFT = "cubic-bezier(.2,.8,.3,1)";

/** Out of the ground: the steps, the pillars and the wings; then the stones of the arch come from both sides up to the key. */
function build({ bed, crack, steps, pillars, leaves, stones, key, lit }: GateParts): void {
  timed(bed, [{ at: 0, opacity: 0 }, { at: 420, opacity: 1 }, { at: AT.dust, opacity: 1 }, { at: AT.dust + 420, opacity: 0 }]);
  timed(crack, [
    { at: 0, transform: "scaleX(.05)", opacity: 0 },
    { at: 50, transform: "scaleX(.55)", opacity: 1, easing: "ease-out" },
    { at: 190, transform: "none", opacity: 1 },
    { at: AT.line, transform: "none", opacity: 1 },
    { at: AT.line + 300, transform: "none", opacity: 0 }
  ]);
  const rises = (element: HTMLElement, from: number, after: number, ms: number, easing: string): void =>
    void plays(element, [{ transform: `translateY(${from}px)` }, { transform: "none" }], AT.rises + after, ms, { easing });
  rises(steps, 60, 0, 260, SOFT);
  pillars.forEach((pillar, nth) => rises(pillar, 250, 50 + nth * 40, 330, "cubic-bezier(.2,.9,.3,1.04)"));
  rises(leaves, 270, 90, 360, "cubic-bezier(.2,.9,.3,1.02)");
  stones.forEach(layStone);
  plays(key, [
    { transform: "translateY(-120px) scale(1.5)", opacity: 0 },
    { opacity: 1, offset: 0.4 },
    { transform: "translateY(4px) scale(.98)", opacity: 1, offset: 0.72 },
    { transform: "none", opacity: 1 }
  ], AT.key - 130, 260, { easing: "cubic-bezier(.5,0,.7,1)" });
  plays(lit, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 0.1, offset: 0.42 }, { opacity: 0.55, offset: 0.6 }, { opacity: 0.22 }], AT.key, 1000);
}

function layStone(stone: HTMLElement, nth: number): void {
  const [way, up] = [nth > 3 ? 1 : -1, nth % 4];
  const angle = way * (90 - 17.4 * (up + 0.5)) * (Math.PI / 180);
  const far = 64 + 20 * up;
  plays(stone, [
    { transform: `translate(${far * Math.sin(angle)}px, ${-far * Math.cos(angle)}px) rotate(${way * 26}deg) scale(1.25)`, opacity: 0 },
    { opacity: 1, offset: 0.35 },
    { transform: "none", opacity: 1 }
  ], stoneAt(nth), 210, { easing: "cubic-bezier(.4,.1,.5,1)" });
}

/** The light behind it, and the wings that let it out. */
function open({ halo, beyond, rays, beams, wings, spill, bloom, flash }: GateParts): void {
  plays(halo, [{ opacity: 0 }, { opacity: 1 }], AT.key, 420);
  plays(beyond, [{ opacity: 0 }, { opacity: 1 }], AT.key - 40, 120);
  rays.forEach((ray, nth) => forever(ray, [{ transform: `rotate(${nth * 140}deg)` }, { transform: `rotate(${nth * 140 + (nth === 0 ? 360 : -360)}deg)` }], 26_000));
  forever(beams, [{ transform: "rotate(0deg) scale(1)" }, { transform: "rotate(-8deg) scale(1.12)", offset: 0.5 }, { transform: "rotate(0deg) scale(1)" }], 1500);
  wings.forEach(swing);
  const isOpen = AT.shuts - AT.opens;
  plays(spill, [
    { opacity: 0, transform: "scale(.3, .2)" },
    { opacity: 1, transform: "none", offset: 0.45 },
    { opacity: 0.8, transform: "scale(1.05)", offset: 0.92 },
    { opacity: 0, transform: "scale(.4, .3)" }
  ], AT.opens + 60, isOpen + 100, { easing: "ease-out" });
  plays(bloom, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0.75, offset: 0.9 }, { opacity: 0 }], AT.opens + 60, isOpen + 60);
  plays(flash, [{ opacity: 0, transform: "scale(.5)" }, { opacity: 0.8, offset: 0.3 }, { opacity: 0, transform: "scale(1.3)" }], AT.opens + 90, 520);
}

/** It swings a little too far and comes back, and shuts at the end. */
function swing({ side, wing, shade }: Wing): void {
  const turned = (part: number): string => `rotateY(${side * WIDE * part}deg)`;
  timed(wing, [
    { at: AT.opens, transform: turned(0), easing: "cubic-bezier(.45,.05,.3,1)" },
    { at: AT.opens + 345, transform: turned(1.08), easing: "ease-in-out" },
    { at: AT.opens + 520, transform: turned(1) },
    { at: AT.shuts, transform: turned(1), easing: "cubic-bezier(.6,0,.9,.6)" },
    { at: AT.shuts + 170, transform: turned(0) }
  ]);
  timed(shade, [{ at: AT.opens, opacity: 0 }, { at: AT.opens + 340, opacity: 0.58 }, { at: AT.shuts, opacity: 0.58 }, { at: AT.shuts + 170, opacity: 0 }]);
}

/** Whose gate it is: the crest on its key, and the name under it. */
function tell({ crest, star, name }: GateParts): void {
  plays(crest, [{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "scale(1.28)", offset: 0.45 }, { opacity: 1, transform: "none" }], AT.crest, 380, { easing: SOFT });
  plays(star, [{ opacity: 0, transform: "scale(.4) rotate(0deg)" }, { opacity: 1, transform: "scale(4.4) rotate(45deg)", offset: 0.4 }, { opacity: 0, transform: "scale(1) rotate(90deg)" }], AT.crest + 40, 520);
  timed(name, [
    { at: AT.name, opacity: 0, transform: "scale(1.5)", easing: "cubic-bezier(.2,1.5,.4,1)" },
    { at: AT.name + 260, opacity: 1, transform: "none" },
    { at: AT.dust, opacity: 1, transform: "none" },
    { at: AT.dust + 240, opacity: 0, transform: "none" }
  ]);
}

/** Pressed together to a line of light, and the line bursts. */
function shut({ body, line }: GateParts): void {
  plays(body, [{ transform: "none", opacity: 1 }, { transform: "scale(.02, 1.04)", opacity: 1, offset: 0.9 }, { transform: "scale(.01, 1.04)", opacity: 0 }], AT.line, 130, { easing: "cubic-bezier(.6,0,.9,.5)", fill: "forwards" });
  plays(line, [
    { opacity: 0, transform: "scale(3, .9)" },
    { opacity: 1, transform: "none", offset: 0.45 },
    { opacity: 1, transform: "scale(1.5, 1.02)", offset: 0.6 },
    { opacity: 0, transform: "scale(9, .75)" }
  ], AT.line + 40, 260);
}

/** Specks of gold and of light and a few splinters fly out of the line, all along it. `after`: how long until it bursts. */
function burstLine(air: HTMLElement, count: number, after: number): void {
  for (let nth = 0; nth < count; nth++) {
    const chance = (of: number): number => seed(nth * 11 + of);
    const { speck, size } = speckOf(nth, chance(5));
    const far = (chance(1) < 0.5 ? -1 : 1) * (18 + 190 * chance(3) ** 1.6);
    const from = DUST.from + (DUST.foot - DUST.from) * chance(2);
    const [up, spin] = [(chance(4) - 0.62) * 90, (chance(6) - 0.5) * 900];
    /** `part` of its way behind it. */
    const at = (offset: number, part: number, grown: number, opacity: number): Keyframe => ({
      offset,
      opacity,
      transform: `translate(${far * (1 - (1 - part) ** 2.4)}px, ${from + up * part + 96 * part * part}px) rotate(${spin * part}deg) scale(${size * grown})`
    });
    air.append(speck);
    plays(speck, [at(0, 0, 0.3, 0), at(0.05, 0.1, 1, 1), at(0.22, 0.34, 1, 1), at(0.52, 0.62, 0.9, 0.9), at(1, 1, 0.2, 0)], after + 70 * chance(7), 420 + 300 * chance(8));
  }
}

function speckOf(nth: number, chance: number): { readonly speck: HTMLElement; readonly size: number } {
  if (nth % 7 === 0) return { speck: pieceOf(CHUNKS.sheet, CHUNKS.pieces[nth % CHUNKS.pieces.length]!), size: 0.14 + 0.24 * chance };
  if (nth % 3 === 1) return { speck: pieceOf(GRAINS.sheet, GRAINS.pieces[nth % GRAINS.pieces.length]!), size: 0.45 + 0.55 * chance };
  const speck = document.createElement("i");
  speck.className = nth % 8 < 4 ? "gateMote" : "gateMote gateMoteGold";
  return { speck, size: 0.5 + 1.1 * chance };
}

/** The player: a shape of light first, then themselves, larger and larger; as the gate shuts they go to their place. Gives what puts them there at once. */
function comeIn(avatar: HTMLElement, { seat, gate, size }: Spot): () => void {
  // A phone's avatar is moved by half its size already, and what is smaller is moved by less: that is given back, or they would come from beside the gate.
  const moved = new DOMMatrix(getComputedStyle(avatar).transform);
  const seen = (x: number, y: number, scale: number): Keyframe => ({ translate: `${x + (1 - scale) * moved.e}px ${y + (1 - scale) * moved.f}px`, scale: String(scale), opacity: 1 });
  const inGate = (scale: number): Keyframe => seen(gate.x - seat.x, gate.y - seat.y + STANDS * size, scale);
  const lasts = AT.dust + 130 - AT.comes;
  avatar.dataset.entrance = "comes";
  const motion = plays(avatar, [
    { ...inGate(0.42), opacity: 0 },
    { ...inGate(0.46), offset: 0.1, easing: "cubic-bezier(.5,0,.25,1)" },
    { ...inGate(1.13), offset: 0.48, easing: "ease-in-out" },
    { ...inGate(1.04), offset: 0.6 },
    { ...inGate(1.04), offset: (AT.shuts + 90 - AT.comes) / lasts, easing: "cubic-bezier(.5,0,.3,1)" },
    seen(0, 0, 1)
  ], AT.comes, lasts, { fill: "backwards" });
  const dawn = document.createElement("span");
  dawn.className = "gateDawn";
  avatar.append(dawn);
  const dawns = plays(dawn, [{ opacity: 1 }, { opacity: 0.95, offset: 0.2 }, { opacity: 0 }], AT.comes, 620);
  goesWith(dawn, dawns);
  return () => {
    motion?.cancel();
    dawns?.cancel();
    delete avatar.dataset.entrance;
  };
}

export interface GateScene {
  /** The game goes on: the player is at their place at once, and the gate fades. */
  readonly cut: () => void;
  /** Nothing is left of it. */
  readonly end: () => void;
}

/** Whose gate it is, as it is written on it; `crest`: the address of its picture, null for who has none. */
export interface GateOwner {
  readonly name: string;
  readonly crest: string | null;
}

/** A gate rises on the table for the player whose `avatar` this is, and they come in through it. Whoever calls this ends it after `GATE_MS`. */
export function raiseGate(stage: HTMLElement, avatar: HTMLElement, { name, crest }: GateOwner): GateScene {
  const spot = spotOf(stage, avatar);
  const parts = gateParts(name, crest);
  const { node, bed, air } = parts;
  Object.assign(node.style, { left: `${spot.gate.x}px`, top: `${spot.gate.y}px`, scale: String(spot.size) });
  stage.append(node);
  const takePlace = comeIn(avatar, spot);
  for (const act of [build, open, tell, shut]) act(parts);
  // So many motions made at once hold a slow computer up: these are made while something else is looked at.
  const clock = bed.getAnimations?.()[0];
  const dust = setTimeout(() => burstLine(air, spot.phone ? SPECKS.phone : SPECKS.computer, AT.dust - 20 - Number(clock?.currentTime ?? AT.crest)), AT.crest);
  const stop = (): void => {
    clearTimeout(dust);
    takePlace();
  };
  return {
    cut: () => {
      stop();
      once(node, [{ opacity: 1 }, { opacity: 0 }], 180, { fill: "forwards", easing: "ease-in" });
    },
    end: () => {
      stop();
      quiet(node);
      node.remove();
    }
  };
}
