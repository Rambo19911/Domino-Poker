/**
 * The parts of the game an admin can switch off while it runs, each with what players see then: the panel's words.
 * A line comes with the part it is for. A key stands in databases and goes to pages of other releases: once given
 * out it is never renamed.
 */
export const SWITCHES = {
  social: "Nobody sees who is online and no news of friends comes; the friends themselves stay in the list",
  inviteBonus: "Whoever is invited becomes a friend at once; the coins for it come when this is on again"
} as const;

export type SwitchKey = keyof typeof SWITCHES;
export const SWITCH_KEYS = Object.keys(SWITCHES) as readonly SwitchKey[];
