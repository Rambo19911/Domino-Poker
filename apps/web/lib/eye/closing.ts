import type { Place } from "../slam/tableTiles";
import { moment, type Moment } from "./moment";
import { box, boxAt, eyePiece, type SignKind } from "./pieces";
import { movingSign, signGoes } from "./sign";

/** An opened tile as it lay in its hand, looked at while it did. */
export interface EyedPlace {
  /** What the table drew it with: it has left the page by now. */
  readonly tile: HTMLElement;
  /** Its middle, in pixels of the stage. */
  readonly centre: Place["centre"];
  /** How large the stage shows it: 1 is a tile 80 wide. */
  readonly scale: number;
}

/** The sign closes in the place where the tile lay. */
export function closeSign(stage: HTMLElement, { tile, centre, scale }: EyedPlace): Moment {
  const { style, dataset } = tile.querySelector<HTMLElement>(".eyeSign")!;
  const [wide, high] = tile.matches(".lying") ? [144, 80] : [80, 144];
  const sign = movingSign(dataset.on as SignKind, [Number.parseFloat(style.left) - wide / 2, Number.parseFloat(style.top) - high / 2]);
  const scene = boxAt([centre.x, centre.y], "eyeScene", sign.node);
  scene.style.scale = String(scale);
  // Over the tile, which leaves from under it.
  scene.style.zIndex = "10";
  return moment(
    (timed) => {
      stage.append(scene);
      signGoes(timed, sign);
    },
    () => scene.remove()
  );
}

/** What the tile is covered with as it leaves, standing, and gone once its value is seen; nothing on the owner's own page. */
function coverOf(tile: HTMLElement): { readonly cover: HTMLElement; readonly isGlass: boolean } | null {
  const glass = tile.querySelector<HTMLElement>('[data-mat="eye-glass"]');
  if (glass !== null) return { cover: glass, isGlass: true };
  const back = tile.querySelector<HTMLElement>(".hiddenTile");
  if (back === null) return null;
  back.classList.replace("hiddenHorizontal", "hiddenVertical");
  return { cover: back, isGlass: false };
}

const FLIGHT_MS = 520;
const LIT_MS = 1000;

/**
 * The lids shut over the tile, and then it leaves over all the others: no longer glass, or no longer hidden. `face`: the
 * tile as it lies in the trick already, `to` its place there.
 */
export function flyOff(stage: HTMLElement, { tile, centre, scale }: EyedPlace, face: HTMLElement, to: Place): Moment {
  const covered = coverOf(tile);
  const isLying = tile.matches(".lying");
  // A table that is not on the screen has no size.
  const lands = to.width / 80 || 1;
  const edge = box("eyeEdge", eyePiece("edge"));
  Object.assign(edge.style, { left: "40px", top: "72px" });
  const body = box("eyeFlown", face.cloneNode(true) as HTMLElement, ...(covered === null ? [] : [covered.cover]), edge);
  body.style.scale = String(lands);
  const flight = box("eyeFlight", body);
  const scene = boxAt([to.centre.x, to.centre.y], "eyeScene", flight);

  /** `left`: how much of its way is before it; `seen`: how much of its width. */
  const pose = (left: number, rises: number, size: number, seen = 1): string =>
    `translate(${(centre.x - to.centre.x) * left}px, ${(centre.y - to.centre.y) * left - rises}px) rotate(${isLying ? -90 * left : 0}deg) scale(${size * seen}, ${size})`;
  const small = scale / lands;
  const at = (part: number): number => part * FLIGHT_MS;
  return moment(
    (timed) => {
      stage.append(scene);
      face.style.visibility = "hidden";
      timed(flight, [
        { at: 0, transform: pose(1, 0, small) },
        { at: at(0.28), transform: pose(1, 0, small), easing: "cubic-bezier(.4,0,.7,1)" },
        // A back turns over here.
        { at: at(0.46), transform: pose(0.72, 12, 1.1, covered?.isGlass === false ? 0.02 : 1), easing: "cubic-bezier(.3,0,.6,1)" },
        { at: at(0.64), transform: pose(0.4, 14, 1.14), easing: "cubic-bezier(.3,0,.3,1)" },
        { at: at(1), transform: pose(0, 0, 1) }
      ]);
      timed(edge, [{ at: 0, opacity: 0 }, { at: 0.3 * LIT_MS, opacity: 1 }, { at: 0.55 * LIT_MS, opacity: 1 }, { at: LIT_MS, opacity: 0 }]);
      if (covered !== null) {
        const [from, until] = covered.isGlass ? [0.2, 0.5] : [0.46, 0.461];
        timed(covered.cover, [{ at: 0, opacity: 1 }, { at: at(from), opacity: 1 }, { at: at(until), opacity: 0 }, { at: at(1), opacity: 0 }]);
      }
    },
    () => {
      scene.remove();
      face.style.visibility = "";
    }
  );
}
