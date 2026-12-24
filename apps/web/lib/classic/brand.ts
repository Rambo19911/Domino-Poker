import { LOGO_SRC, SITE_NAME } from "../site";

import type { LobbyGame } from "./lobbyGame";

/** Classic Domino's name: the same in every language. */
export const CLASSIC_NAME = "Classic Domino";

export const CLASSIC_EMBLEM_SRC = "/assets/images/classic-domino.webp";

/** All Fives' name: the same in every language. */
export const FIVES_NAME = "All Fives";

/** A game as the lobby names and pictures it. No name is translated. */
export interface GameBrand {
  readonly name: string;
  readonly emblem: string;
}

export const GAME_BRANDS: Readonly<Record<LobbyGame, GameBrand>> = {
  poker: { name: SITE_NAME, emblem: LOGO_SRC },
  classic: { name: CLASSIC_NAME, emblem: CLASSIC_EMBLEM_SRC },
  fives: { name: FIVES_NAME, emblem: "/assets/images/all-fives.webp" }
};
