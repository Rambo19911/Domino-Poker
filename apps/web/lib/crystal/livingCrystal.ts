import { loadPicture } from "../slam/picture";
import { isLivingCrystal, LIVING_PICTURES } from "../store/shopArt";
import { forever, goesWith, once, seed } from "./motion";

/**
 * Living Crystal: black stone, and in it light drifts like smoke. The stone lies under the pips of the game's own tile
 * (`components/crystal/LivingStone.tsx`), so the game's marks stay what they are on every material. Lengths are in pixels of a
 * tile 80 wide.
 */

/** Asked for as the table is drawn, if it is among what its players wear: another player's first tile is not to lie there black. */
export function askForLight(worn: readonly string[]): void {
  if (!worn.some(isLivingCrystal)) return;
  for (const picture of Object.values(LIVING_PICTURES)) loadPicture(picture).catch(() => undefined);
}

interface Cloud {
  readonly picture: string;
  /** How long it is on its way round, more or less. */
  readonly ms: number;
  /** How far it goes to each side, and up and down. */
  readonly x: number;
  readonly y: number;
}

/** From the deepest to the nearest. */
export const CLOUDS: readonly Cloud[] = [
  { picture: LIVING_PICTURES.far, ms: 46_000, x: 58, y: 34 },
  { picture: LIVING_PICTURES.veil, ms: 35_000, x: 50, y: 40 },
  { picture: LIVING_PICTURES.near, ms: 29_000, x: 56, y: 30 }
];
/** A cloud is a square, so wide that its end is never seen in a corner of a tile. */
export const CLOUD_SIDE = 284;
const POINTS = 24;

interface CloudWay {
  readonly frames: readonly { readonly transform: string }[];
  readonly ms: number;
  /** So far along it the cloud is where all clocks begin. */
  readonly from: number;
}

/**
 * The way of a cloud: a loop like a leaning eight, on which it turns and swells a little. `light`: which of the 28 tiles it is
 * in. No two are alike.
 */
export function cloudWay(light: number, nth: number): CloudWay {
  const { ms: round, x, y } = CLOUDS[nth]!;
  const chance = (which: number): number => seed(light * 17 + nth * 5 + which);
  const [across, down] = [chance(1) * 2 * Math.PI, chance(2) * 2 * Math.PI];
  const side = chance(3) > 0.5 ? 1 : -1;
  const lean = chance(4) * 360;
  // In parts of the cloud itself: a tile may be drawn at any size.
  const part = (length: number): string => `${((100 * length) / CLOUD_SIDE).toFixed(3)}%`;
  const frames = Array.from({ length: POINTS + 1 }, (_, point) => {
    const at = ((point % POINTS) / POINTS) * 2 * Math.PI * side;
    return { transform: `translate(${part(x * Math.sin(at + across))}, ${part(y * Math.sin(2 * at + down))}) rotate(${(lean + 15 * Math.sin(at + down)).toFixed(2)}deg) scale(${(1.14 + 0.12 * Math.sin(at + 2 * across)).toFixed(3)})` };
  });
  const ms = round * (0.85 + 0.3 * chance(5));
  return { frames, ms, from: ms * chance(6) };
}

/** Where a cloud stands while nothing moves. */
export function cloudStands(light: number, nth: number): string {
  const { frames, ms, from } = cloudWay(light, nth);
  return frames[Math.floor((from / ms) * POINTS)]!.transform;
}

/** The light of a tile hangs on the clock alone: it goes on as the tile leaves the hand and lies on the table, where it is drawn anew. */
export function drift(stone: HTMLElement, light: number): readonly (Animation | undefined)[] {
  return [...stone.querySelectorAll(".livingCloud")].map((cloud, nth) => {
    const { frames, ms, from } = cloudWay(light, nth);
    return forever(cloud, [...frames], ms, { delay: -((performance.now() + from) % ms) });
  });
}

/** The light gathers where a pointer or a finger is on the tile, until it leaves. Gives back what ends that. */
export function gather(stone: HTMLElement): () => void {
  const tile = stone.parentElement!;
  const pull = stone.querySelector<HTMLElement>(".livingPull")!;
  let turning: Animation | undefined;
  const come = ({ clientX, clientY }: PointerEvent): void => {
    // The table may be drawn larger or smaller than it is.
    const { left, top, width, height } = stone.getBoundingClientRect();
    const [x, y] = [((clientX - left) / width - 0.5) * stone.offsetWidth, ((clientY - top) / height - 0.5) * stone.offsetHeight];
    pull.style.transform = `translate(${x}px, ${y}px)`;
    stone.dataset.near = "";
    turning ??= forever(pull.firstElementChild!, [{ transform: "rotate(0deg) scale(1)" }, { transform: "rotate(180deg) scale(1.12)" }, { transform: "rotate(360deg) scale(1)" }], 9_000);
  };
  const go = (): void => void delete stone.dataset.near;
  const leave = new AbortController();
  const heard = { signal: leave.signal };
  tile.addEventListener("pointermove", come, heard);
  tile.addEventListener("pointerdown", come, heard);
  tile.addEventListener("pointerleave", go, heard);
  tile.addEventListener("pointercancel", go, heard);
  return () => {
    leave.abort();
    turning?.cancel();
  };
}

const FLARE_MS = 1_250;

/** The tile has been played: the light runs together and through the pips once, and then it is calm. */
export function flare(stone: HTMLElement): void {
  const tile = stone.parentElement!;
  const pips = document.createElement("span");
  pips.className = "livingFlare";
  pips.append(...[...tile.querySelectorAll(":scope > :is(.tileHalf, .tileDivider, .classicHalf, .classicDivider)")].map((part) => part.cloneNode(true)));
  tile.append(pips);
  goesWith(pips, once(pips, [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0.9, offset: 0.38 }, { opacity: 0 }], FLARE_MS, { easing: "ease-out" }));

  const burst = document.createElement("span");
  burst.className = "livingBurst";
  burst.append(stone.querySelector(".livingGather")!.cloneNode());
  stone.querySelector(".livingPull")!.after(burst);
  goesWith(burst, once(burst, [{ opacity: 0, transform: "scale(2.6)" }, { opacity: 1, transform: "scale(1.2)", offset: 0.2 }, { opacity: 0, transform: "scale(3.2)" }], FLARE_MS, { easing: "ease-out" }));
}
