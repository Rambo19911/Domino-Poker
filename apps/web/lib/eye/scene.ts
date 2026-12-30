import { soundEffects } from "../audio/soundEffects";
import { once } from "../crystal/motion";
import type { VisualSeat } from "../mp/gameTableView";
import { HAND_ROWS } from "../mp/handRow";
import { arrive } from "../slam/board";
import { stagePlaces, tableTiles, tilesOn } from "../slam/tableTiles";
import { still } from "../still";
import { closeSign, flyOff, type EyedPlace } from "./closing";
import type { Moment } from "./moment";
import { eyeEvents, type EyeTable } from "./news";
import { openTile } from "./opening";
import type { Point } from "./pieces";
import { ROW, slideRow } from "./row";
import type { Plays } from "./useMoments";
import type { Eyed, TouchedBack } from "./view";

/** The table as it was drawn, and where on it the opened tiles lay. */
export interface Seen {
  readonly table: EyeTable;
  /** Undefined where nothing of the Eye is on the table. */
  readonly stage: HTMLElement | undefined;
  readonly places: ReadonlyMap<string, EyedPlace>;
  readonly trick: readonly HTMLElement[];
}

/** `page`: what the table lies on; `before`: how it was seen last. */
export function lookAt(page: ParentNode, table: EyeTable, before: Seen | null): Seen {
  const hasTiles = [table, before?.table].some((one) => one !== undefined && one.eyed.length > 0);
  const stage = hasTiles ? tableTiles(page)?.stage : undefined;
  if (stage === undefined) return { table, stage, places: new Map(), trick: [] };
  const { placeOf } = stagePlaces(stage);
  const places = [...stage.querySelectorAll<HTMLElement>(".eyedTile")].map((tile): readonly [string, EyedPlace] => {
    const { centre, width } = placeOf(tile);
    return [tile.dataset.eyed!, { tile, centre, scale: width / tile.offsetWidth || 1 }];
  });
  return { table, stage, places: new Map(places), trick: tilesOn(stage).trick };
}

/** What is new on a table begins to move and to sound. Returned is what waits until the opened tile that was played is down; null for no such tile. */
export function follow(plays: Plays, before: Seen, now: Seen, touched: TouchedBack | undefined): (() => void) | null {
  const { stage } = now;
  if (stage === undefined) return null;
  const { opened, played, struck } = eyeEvents(before.table, now.table);
  // One sound for all, whatever each of them sees.
  if (opened.length > 0) soundEffects.play("crystalEye");
  for (const one of opened) plays(() => opens(stage, one, touched), () => comes(stage, one));
  const lay = (those: readonly Eyed[]): readonly EyedPlace[] => those.flatMap(({ name }) => before.places.get(name) ?? []);
  const from = lay(played);
  for (const place of [...from, ...lay(struck)]) plays(() => [closeSign(stage, place)]);
  if (from.length === 0) return null;
  const face = now.trick.find((tile) => !before.trick.includes(tile));
  return () => from.forEach((place) => plays(() => goesOff(stage, place, face)));
}

const drawn = (stage: HTMLElement, { name }: Eyed): HTMLElement | null => stage.querySelector<HTMLElement>(`[data-eyed="${name}"]`);

/** Where the eye of light is not to be seen, or cannot be yet, the sign comes softly. */
function comes(stage: HTMLElement, one: Eyed): void {
  const tile = drawn(stage, one);
  if (tile !== null && !still()) once(tile, [{ opacity: 0 }, { opacity: 1 }], 160);
}

const rowOf = ({ dataset }: HTMLElement): VisualSeat | null => (dataset.row === undefined ? null : (Number(dataset.row) as VisualSeat));

const placeIn = (row: VisualSeat, { style }: HTMLElement): number => {
  const { left, top, right, down } = HAND_ROWS[row];
  return Math.round(right === 0 ? (Number.parseFloat(style.top) - top) / down : (Number.parseFloat(style.left) - left) / right);
};

function opens(stage: HTMLElement, one: Eyed, touched: TouchedBack | undefined): readonly Moment[] {
  const tile = drawn(stage, one);
  if (tile === null) return [];
  const row = rowOf(tile);
  if (row === null || touched?.seat !== one.seat) return [openTile(tile)];
  const { right, down } = HAND_ROWS[row];
  const from: Point = [touched.back * right, touched.back * down];
  const first = placeIn(row, tile) + 1;
  return [openTile(tile, from), slideRow(stage, row, { from: first, to: first + touched.back - 1, by: -1, isStoneToo: false }, ROW.makesRoom)];
}

/** `face`: the tile in the trick; missing while the table still shows the trick before. */
function goesOff(stage: HTMLElement, place: EyedPlace, face: HTMLElement | undefined): readonly Moment[] {
  const { tile } = place;
  const row = rowOf(tile);
  const isGlass = tile.querySelector(".eyedFace") !== null;
  const isInStone = row !== null && tile.querySelector(".eyedBack") === null;
  const closes = row === null ? [] : [slideRow(stage, row, { from: placeIn(row, tile), to: 6, by: 1, isStoneToo: isGlass }, ROW.closes)];
  // A piece of a stone flies in the stone's own way (`useClosing`).
  if (face === undefined || isInStone) return closes;
  // The way the table lets every tile in gives way to this one.
  arrive(face, stage);
  return [...closes, flyOff(stage, place, face, stagePlaces(stage).placeOf(face))];
}
