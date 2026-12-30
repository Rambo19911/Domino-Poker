import { easeOut, moveLids, SHUT, sightOf, type Sight } from "./lids";
import { moment, type Moment, type Timed } from "./moment";
import { box, boxAt, eyePiece, type Point, type SignKind } from "./pieces";
import { movingSign, SIGN_SIZE, signComes } from "./sign";
import { EYE } from "./times";

/**
 * A tile is opened: an eye of light opens over it and looks through it. For who may know it, its back turns to clear glass
 * from above; for all others the eye shuts, and the back is what it was. Until just before `EYE.clear` both see the same.
 */

/** The eye of light, in pixels of the table, and how far over the tile's upper edge it stands. */
const LIGHT_SIZE = 58;
const ABOVE = 26;
/** So much sooner the glass begins to come over the tile, and it is there as much later. */
const TURNS = 50;

/** The tile as the table has drawn it (`EyedTile`, `OwnEyed`). */
interface Drawn {
  readonly tile: HTMLElement;
  readonly size: Point;
  readonly signAt: Point;
  readonly on: SignKind;
  /** Its value comes with this moment: on the owner's own tile it was there all along. */
  readonly face: HTMLElement | null;
  /** What it is seen through has one; not every back is its own (a stone is one for the whole hand). */
  readonly back: HTMLElement | null;
}

const part = (tile: HTMLElement, name: string): HTMLElement | null => tile.querySelector<HTMLElement>(`.${name}`);

function drawnIn(tile: HTMLElement): Drawn {
  const { style, dataset } = part(tile, "eyeSign")!;
  return {
    tile,
    size: tile.matches(".lying") ? [144, 80] : [80, 144],
    signAt: [Number.parseFloat(style.left), Number.parseFloat(style.top)],
    on: dataset.on as SignKind,
    face: part(tile, "eyedFace"),
    back: part(tile, "eyedBack")
  };
}

/** What burns for half a second and is gone. */
interface Light {
  readonly eye: HTMLElement;
  readonly sight: Sight;
  readonly core: HTMLElement;
  readonly rays: HTMLElement;
  readonly pool: HTMLElement;
  readonly edge: HTMLElement;
  readonly line: HTMLElement;
  readonly motes: readonly HTMLElement[];
}

const MOTES = 9;

function lightOver([wide, high]: Point): Light {
  const over: Point = [wide / 2, -ABOVE];
  const core = box("eyeCore", eyePiece("core"));
  const sight = sightOf(LIGHT_SIZE, [eyePiece("white"), core]);
  return {
    eye: boxAt(over, "eyeOfLight", box("eyeHalo"), eyePiece("light"), sight.node),
    sight,
    core,
    rays: boxAt([over[0], over[1] + 6], "eyeRays", eyePiece("ray", 0), eyePiece("ray", 1)),
    pool: boxAt([wide / 2, high + 12], "eyePool", eyePiece("pool")),
    edge: boxAt([wide / 2, high / 2], "eyeEdge", eyePiece("edge")),
    line: boxAt(over, "eyeLine"),
    motes: Array.from({ length: MOTES }, (_, nth) => boxAt([wide / 2 + (((nth * 37) % 19) - 9) * 1.6, over[1] + 14], "eyeMote"))
  };
}

const { ray: RAY, clear: CLEAR, over: OVER } = EYE;

/** A line of light, the lids, a look downwards; then it becomes the sign: small over the open tile, or shut on the back. */
function eyeOpens(timed: Timed, { eye, sight, core, line }: Light, { signAt, size: [wide], on, face }: Drawn): void {
  const sees = face !== null;
  timed(line, [{ at: 0, transform: "scale(.1, 1)", opacity: 0 }, { at: 40, transform: "scale(1, 1)", opacity: 1 }, { at: 150, transform: "scale(1.25, .2)", opacity: 0 }]);
  moveLids(timed, sight, [[0, SHUT], [40, SHUT], [165, 1, easeOut], [CLEAR, 1], ...(sees ? ([[OVER + 60, 1]] as const) : ([[CLEAR + 90, SHUT], [OVER + 60, SHUT]] as const))]);

  const [x, y] = [signAt[0] - wide / 2, signAt[1] + ABOVE];
  const small = SIGN_SIZE[on] / LIGHT_SIZE;
  const put = (part: number, scale: number, tall = scale): string => `translate(${x * part}px, ${y * part}px) scale(${scale}, ${tall})`;
  timed(eye, [
    { at: 0, transform: put(0, 0.55, 0.12), opacity: 0 },
    { at: 35, transform: put(0, 0.85, 0.45), opacity: 1 },
    { at: 120, transform: put(0, 1.07), opacity: 1 },
    { at: RAY, transform: put(0, 1), opacity: 1 },
    { at: CLEAR, transform: put(0, 1), opacity: 1, easing: "cubic-bezier(.5,0,.3,1)" },
    ...(sees ? [] : [{ at: CLEAR + 70, transform: put(0.25, 0.94), opacity: 1, easing: "cubic-bezier(.4,0,.4,1)" }]),
    { at: OVER - 10, transform: put(1, small * 1.12), opacity: 1 },
    { at: OVER + 60, transform: put(1, small), opacity: 0 }
  ]);
  timed(core, [
    { at: 0, transform: "translateY(0px) rotate(-20deg)" },
    { at: 120, transform: "translateY(0px) rotate(-14deg)", easing: "cubic-bezier(.4,0,.4,1)" },
    { at: RAY, transform: "translateY(5px) rotate(4deg)" },
    { at: OVER, transform: "translateY(5px) rotate(58deg)" }
  ]);
}

/** Through the tile, and out of it on the table. */
function rayGoes(timed: Timed, { rays, pool, edge, motes }: Light, [, high]: Point): void {
  const long = (high + ABOVE + 26) / 196;
  timed(rays, [
    { at: RAY - 10, transform: `scale(.7, ${0.04 * long})`, opacity: 0 },
    { at: RAY, transform: `scale(.8, ${0.1 * long})`, opacity: 1, easing: "cubic-bezier(.3,0,.6,1)" },
    { at: RAY + 85, transform: `scale(1.15, ${long})`, opacity: 1 },
    { at: CLEAR + 20, transform: `scale(1.25, ${long})`, opacity: 1 },
    { at: CLEAR + 150, transform: `scale(.7, ${long})`, opacity: 0 }
  ]);
  [...rays.children].forEach((ray, nth) => timed(ray, [{ at: RAY, transform: `rotate(${nth === 0 ? -5 : 5}deg)` }, { at: OVER, transform: `rotate(${nth === 0 ? 4 : -4}deg)` }]));
  timed(edge, [{ at: RAY - 20, opacity: 0 }, { at: RAY + 70, opacity: 1 }, { at: CLEAR + 60, opacity: 1 }, { at: OVER + 260, opacity: 0 }]);
  timed(pool, [
    { at: RAY + 60, transform: "scale(.5, .4)", opacity: 0 },
    { at: CLEAR, transform: "scale(1)", opacity: 1 },
    { at: CLEAR + 90, transform: "scale(1.05)", opacity: 0.9 },
    { at: OVER + 330, transform: "scale(1.12, 1.2)", opacity: 0 }
  ]);
  motes.forEach((mote, nth) => {
    const [x, y] = [(((nth * 53) % 17) - 8) * 4.6, high + ABOVE + ((nth * 29) % 23) * 1.6];
    const begins = RAY + ((nth * 41) % 90);
    timed(mote, [
      { at: begins, transform: "translate(0px, 0px) scale(.4)", opacity: 0 },
      { at: begins + 60, transform: `translate(${x * 0.3}px, ${y * 0.35}px) scale(1)`, opacity: 1 },
      { at: begins + 330, transform: `translate(${x}px, ${y}px) scale(.9)`, opacity: 0.9 },
      { at: begins + 620, transform: `translate(${x * 1.2}px, ${y + 14}px) scale(.2)`, opacity: 0 }
    ]);
  });
}

/** The window goes down over the tile, or off it, and what is seen in it stays where it is. */
function wipe(timed: Timed, window: HTMLElement, way: "comes" | "goes"): void {
  const [from, to] = way === "comes" ? [-100, 0] : [0, 100];
  const at = (element: Element, sign: 1 | -1): void =>
    timed(element, [{ at: CLEAR - TURNS, transform: `translateY(${sign * from}%)` }, { at: CLEAR + TURNS, transform: `translateY(${sign * to}%)` }]);
  at(window, 1);
  at(window.firstElementChild!, -1);
}

/** The value lights up as it comes. */
function flares(timed: Timed, face: HTMLElement): HTMLElement {
  const flare = box("glassFlare", ...[...face.querySelectorAll<HTMLElement>(".tileHalf")].map((half) => half.cloneNode(true) as HTMLElement));
  face.querySelector(".dominoTile")!.append(flare);
  timed(flare, [{ at: CLEAR - 40, opacity: 0 }, { at: CLEAR + 60, opacity: 1 }, { at: OVER, opacity: 0.9 }, { at: OVER + 420, opacity: 0 }]);
  return flare;
}

/** Plays it once. `from`: the way from the tile's place to where its back lay as this page pressed it. */
export function openTile(tile: HTMLElement, from: Point = [0, 0]): Moment {
  const drawn = drawnIn(tile);
  const { size, face, back } = drawn;
  const light = lightOver(size);
  const { eye, rays, pool, edge, line, motes } = light;
  const sign = movingSign(drawn.on, drawn.signAt);
  const move = part(tile, "eyedMove")!;
  const added = [edge, rays, ...motes, line, eye, sign.node];
  return moment(
    (timed) => {
      tile.dataset.opens = "";
      part(tile, "eyeAir")!.append(...added);
      // On the table, under the tile.
      move.prepend(pool);
      added.push(pool);
      if (from[0] !== 0 || from[1] !== 0) {
        const there = `translate(${from[0]}px, ${from[1]}px)`;
        timed(move, [{ at: 0, transform: there }, { at: CLEAR + 20, transform: there, easing: "cubic-bezier(.45,0,.2,1)" }, { at: OVER, transform: "translate(0px, 0px)" }]);
      }
      eyeOpens(timed, light, drawn);
      rayGoes(timed, light, size);
      if (face !== null) {
        wipe(timed, face, "comes");
        wipe(timed, back!, "goes");
        added.push(flares(timed, face));
      }
      signComes(timed, sign, OVER, face !== null);
    },
    () => {
      for (const one of added) one.remove();
      delete tile.dataset.opens;
    }
  );
}
