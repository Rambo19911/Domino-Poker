/**
 * The parts of the game an admin can switch off while it runs, each with what players see then: the panel's words.
 * A line comes with the part it is for. A key stands in databases and goes to pages of other releases: once given
 * out it is never renamed.
 */
export const SWITCHES = {
  social: "No presence, no notices; friends are still listed",
  inviteBonus: "Friends are made, their coins come later"
} as const;

export type SwitchKey = keyof typeof SWITCHES;
export const SWITCH_KEYS = Object.keys(SWITCHES) as readonly SwitchKey[];
