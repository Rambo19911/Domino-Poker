import { MOBILE_CANVAS_HEIGHT, MOBILE_CANVAS_WIDTH, type MobileStageLayout } from "../mobileStage";
import type { StageContainLayout } from "./desktopStage";
import { MP_MOBILE_POS } from "./mobileLayout";

/** A dialog drawn over the table: its centre and its scale, in window pixels. */
export type TablePlace = { readonly x: number; readonly y: number; readonly scale: number };

/** The centre of the desktop table's circle on the 1920×1080 stage (`.table` in sp-table.css: 448 + 450/2, 320 + 450/2). */
export const DESKTOP_TABLE_CENTER = { x: 673, y: 545 } as const;

/**
 * On a phone a dialog is drawn at twice its size in stage pixels (the bid
 * dialog is then 840×520 of the 1080×2340 stage), so it shrinks with the stage
 * like everything else on it and, centred on the table, its bottom stays above
 * the hand's top row. It covers the side seats' circles, as it always has: the
 * summary at the top repeats their bids.
 */
const PHONE_DIALOG_STAGE_SCALE = 2;

/** Over the table's centre on the desktop stage, at the dialog's own size: the stage may be small, the text stays readable. */
export function desktopTablePlace(stage: StageContainLayout): TablePlace {
  return {
    x: stage.left + DESKTOP_TABLE_CENTER.x * stage.scale,
    y: stage.top + DESKTOP_TABLE_CENTER.y * stage.scale,
    scale: 1
  };
}

/** Over the table's centre on the phone stage, scaled with it. */
export function phoneTablePlace(stage: MobileStageLayout): TablePlace {
  return {
    x: stage.left + MP_MOBILE_POS.table.cx * MOBILE_CANVAS_WIDTH * stage.scale,
    y: stage.top + MP_MOBILE_POS.table.cy * MOBILE_CANVAS_HEIGHT * stage.scale,
    scale: PHONE_DIALOG_STAGE_SCALE * stage.scale
  };
}
