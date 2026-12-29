import type { LayerMarks } from "../shell/useLayerAddress";

/** The name of this part of the game. It is the same in every language, as those of the games are. */
export const TEAMS_NAME = "Teams";

/** The layer's address, and the marks of its entries in the history. */
export const TEAMS_HASH = "#teams";
export const TEAMS_MARKS: LayerMarks = { layer: "teamsLayer", game: "teamsGame" };

/** The safe of a team's bank, open and full. */
export const SAFE = "/assets/teams/bank/T54-safe.avif";
