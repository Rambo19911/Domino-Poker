import { SMALL_CREST_PX, type CrestSetting } from "@domino-poker/shared";

import { crestAddress, RIM_CREST_WIDTH } from "./crest";

/** Where a crest lies on the picture of its setting, in parts of that picture's side: the crest's middle, and how wide it is. */
const SETTING_AT = { x: 0.5, y: 0.565, side: 0.72 } as const;

/** The same for a crest in the clear round of the laurel (`LAUREL`). Its corners lie over the leaves. */
const LAUREL_AT = { x: 0.5, y: 0.466, side: 0.74 } as const;

const percent = (part: number): string => `${part * 100}%`;
/** Where a picture lies in a box as large as the crest that stands `at` this place of it: the crest keeps its size, and the picture stands out round it. */
const aroundCrest = ({ x, y, side }: typeof SETTING_AT | typeof LAUREL_AT) => ({
  left: percent(0.5 - x / side),
  top: percent(0.5 - y / side),
  width: percent(1 / side),
  height: percent(1 / side),
  // Grown or shrunk together, they stay together.
  transformOrigin: `${percent(x)} ${percent(y)}`
});
/** The setting stands out most of all above, where its crown is. */
export const AROUND_CREST = aroundCrest(SETTING_AT);
export const LAUREL_AROUND_CREST = aroundCrest(LAUREL_AT);

const SETTINGS = { 0: null, 5: "T55-setting-5", 10: "T56-setting-10", 15: "T57-setting-15", 20: "T58-setting-20" } as const satisfies Record<CrestSetting, string | null>;

/** What lies under the finished crest, alike for every shield; `null`: the crystal has not earned it any yet. */
export function settingAddress(setting: CrestSetting): string | null {
  const file = SETTINGS[setting];
  return file && `/assets/teams/crest/${file}.avif`;
}

/** The crest on a player's picture: one file for every table, however large the table is. */
export const seatCrestAddress = (code: string): string => crestAddress(code, SMALL_CREST_PX);

/**
 * The crest on what a player wears (`useWornCrest`): one file for a table, sharp up to 128 pixels of the page. It is the
 * one of the lobby, so a player's own is there already. What shows it larger asks for its own width (`crestAddress`).
 */
export const wornCrestAddress = (code: string): string => crestAddress(code, RIM_CREST_WIDTH);
