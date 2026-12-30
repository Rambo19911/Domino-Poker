import { SMALL_CREST_PX, type CrestSetting } from "@domino-poker/shared";

import { crestAddress, RIM_CREST_WIDTH } from "./crest";

/** Where a crest lies on the picture of its setting, in parts of that picture's side: the crest's middle, and how wide it is. */
const SETTING_AT = { x: 0.5, y: 0.565, side: 0.72 } as const;

const percent = (part: number): string => `${part * 100}%`;
/** The setting's place in a box as large as the crest: the crest keeps its size, and the setting stands out round it, most of all above, where its crown is. */
export const AROUND_CREST = {
  left: percent(0.5 - SETTING_AT.x / SETTING_AT.side),
  top: percent(0.5 - SETTING_AT.y / SETTING_AT.side),
  width: percent(1 / SETTING_AT.side),
  height: percent(1 / SETTING_AT.side),
  // Grown or shrunk together, they stay together.
  transformOrigin: `${percent(SETTING_AT.x)} ${percent(SETTING_AT.y)}`
} as const;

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
