import { mix, since, soft } from "../../effects/strike/moments";
import { part } from "../../parcels/curves";

/**
 * The first time on the highest level, by its time alone, in seconds: gold flows together, one blow strikes the medal out of it, the
 * medal goes to its cradle, the trophy lands beside it, and the title and the emblem are handed over. What is seen at a moment
 * depends on nothing before it, so any moment can be shown by itself.
 */

/** The moments of `league_top.mp3`. */
export const MOMENTS = { strike: 0.9, leaves: 1.42, lands: 2.05, title: 2.75, emblem: 3, end: 5 } as const;
const { strike, leaves, lands } = MOMENTS;
/** The medal is in its cradle a little before the trophy comes. */
const LIES = lands - 0.16;

/** Where the things stand in the picture of the stand, in parts of its width and height. `foot`: from above. */
const STAND = { shape: 4, medal: { x: 0.2847, foot: 0.5151, wide: 0.3838 }, trophy: { x: 0.7276, foot: 0.5611 } } as const;
/** So much of its picture the medal takes: of the film, and of the still medal of the level. */
const TAKES = { film: 0.7622, still: 0.975 } as const;
/** The middle of the lowest ring of the trophy, from the top of its picture: it lies in the middle of the ring on the stand. */
const TROPHY_FOOT = 0.902;

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** Sizes and places, in pixels. */
export interface Places {
  readonly wide: number;
  readonly high: number;
  /** The width of the medal in its cradle: all else is measured by it. */
  readonly medal: number;
  readonly stand: Spot & { readonly wide: number; readonly high: number };
  /** The middle of the medal in its cradle, and where it is struck, so much larger. */
  readonly lies: Spot;
  readonly struck: Spot & { readonly size: number };
  /** The middle of its foot. */
  readonly trophy: Spot & { readonly side: number };
}

/** All of it in a window of `wide` x `high`, with room for the words under the stand. */
export function placesIn(wide: number, high: number): Places {
  const stand = Math.min(wide * 0.94, high * 1.18, 1_240);
  const standHigh = stand / STAND.shape;
  const medal = stand * STAND.medal.wide;
  const left = (wide - stand) / 2;
  const foot = high * 0.595;
  const top = foot - standHigh * STAND.medal.foot;
  return {
    wide,
    high,
    medal,
    stand: { x: left, y: top, wide: stand, high: standHigh },
    lies: { x: left + stand * STAND.medal.x, y: foot - medal / 2 },
    struck: { x: wide / 2, y: Math.min(high * 0.43, foot - medal * 0.56), size: Math.min(1.28, (high * 0.74) / medal) },
    trophy: { x: left + stand * STAND.trophy.x, y: top + standHigh * STAND.trophy.foot, side: medal * 1.12 }
  };
}

export interface MedalPose extends Spot {
  /** By its width in the cradle. */
  readonly size: number;
}

/** It is struck large in the middle, and goes in a bow to its cradle. */
export function medalAt(time: number, { medal, struck, lies }: Places): MedalPose {
  const way = soft(time, leaves, LIES);
  return {
    x: mix(struck.x, lies.x, way),
    y: mix(struck.y, lies.y, way) - medal * (0.16 * Math.sin(Math.PI * way) + bounce(time - LIES, 0.012, 19)),
    size: mix(struck.size, 1, way)
  };
}

/** What has come down jumps a little, and lies. */
const bounce = (late: number, high: number, speed: number): number => (late <= 0 ? 0 : high * Math.abs(Math.sin(late * speed)) * Math.exp(-late * 10));

/** Falls out of the light, and lands with the second blow. `up`: over its place, by its own side. */
export function trophyAt(time: number): { readonly seen: number; readonly up: number; readonly squeeze: number } {
  return {
    seen: part(time, lands - 0.34, lands - 0.24),
    up: time < lands ? 0.95 * (1 - part(time, lands - 0.34, lands) ** 2) : bounce(time - lands, 0.018, 18),
    squeeze: 1 - 0.035 * since(time, lands, 0.05)
  };
}

/** The light over everything: two in the scene, both short and far apart. */
export const flashAt = (time: number): number => 0.8 * since(time, strike, 0.055) + 0.26 * since(time, lands, 0.05);

/** How the two blows shake the picture. `size`: so much larger it is meanwhile, so that no edge of the window is bare. */
export function shakeAt(time: number, { medal, wide, high }: Places): MedalPose {
  const by = medal * (0.03 * since(time, strike, 0.1) + 0.014 * since(time, lands, 0.08));
  return { x: by * Math.sin(time * 113), y: by * Math.cos(time * 91), size: 1 + (2 * by) / Math.min(wide, high) };
}

// ---- as the page draws it ----

/** How a part of the page is drawn. */
export interface Look {
  readonly transform: string;
  readonly opacity: number;
}
const at = (x: number, y: number): string => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;

/** Where a part is at a moment. `film`: the medal is that of the film, which is drawn in a larger picture than the still one. */
type Pose = (time: number, places: Places, film: boolean) => Look;

/** The parts of the page, by their names there (`data-part`). */
const POSES = {
  shaken: (time, places) => {
    const { x, y, size } = shakeAt(time, places);
    return { transform: `${at(x, y)} scale(${size.toFixed(5)})`, opacity: 1 };
  },
  stand: (time, { stand }) => {
    const rises = soft(time, 1.3, 1.72);
    return { transform: at(stand.x, stand.y + (1 - rises) * stand.high * 0.35), opacity: rises };
  },
  medal: (time, places, film) => {
    const { x, y, size } = medalAt(time, places);
    const by = size / places.struck.size;
    const half = (sideOfMedal(places, film) * by) / 2;
    return { transform: `${at(x - half, y - half)} scale(${by.toFixed(5)})`, opacity: 1 };
  },
  trophy: (time, { trophy }) => {
    const { seen, up, squeeze } = trophyAt(time);
    return { transform: `${at(trophy.x - trophy.side / 2, trophy.y - trophy.side * (TROPHY_FOOT * squeeze + up))} scaleY(${squeeze.toFixed(5)})`, opacity: seen };
  },
  title: (time) => {
    const come = soft(time, MOMENTS.title, MOMENTS.title + 0.28);
    return { transform: `scale(${(1 + 0.5 * (1 - come)).toFixed(4)})`, opacity: come };
  },
  emblem: (time) => {
    const far = 1 - soft(time, MOMENTS.emblem, MOMENTS.emblem + 0.3);
    return { transform: `translateY(${(-60 * far).toFixed(2)}px) scale(${(1 + 0.35 * far).toFixed(4)}) rotate(${(-30 * far).toFixed(2)}deg)`, opacity: 1 - far };
  }
} as const satisfies Readonly<Record<string, Pose>>;
export type PartName = keyof typeof POSES;

export const lookAt = (name: PartName, time: number, places: Places, film: boolean): Look => (POSES[name] as Pose)(time, places, film);

/** So many poses a second are written down; the browser goes evenly from one to the next, however often it draws. */
const A_SECOND = 120;

export interface Frame extends Look {
  /** When, in parts of the whole scene. */
  readonly offset: number;
}

/** The whole way of a part, for the browser to move it by itself. While it stands still nothing is written down but where that begins and ends. */
export function framesOf(name: PartName, places: Places, film: boolean): readonly Frame[] {
  const count = MOMENTS.end * A_SECOND;
  const all = Array.from({ length: count + 1 }, (_, nth) => ({ offset: nth / count, ...lookAt(name, nth / A_SECOND, places, film) }));
  const isLike = (one: Frame, other: Frame | undefined): boolean => other === undefined || (one.transform === other.transform && one.opacity === other.opacity);
  return all.filter((frame, nth) => nth === 0 || nth === count || !isLike(frame, all[nth - 1]) || !isLike(frame, all[nth + 1]));
}

/** The width of the medal's picture: as large as it is ever seen, so that it is only drawn smaller. */
export const sideOfMedal = ({ medal, struck }: Places, film: boolean): number => (medal * struck.size) / (film ? TAKES.film : TAKES.still);
