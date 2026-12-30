import { SEASON_SETS, type SeasonId } from "@domino-poker/shared";

import { isSoldTheme, type SceneLook, type ThemeId } from "../theme";

export interface Atmosphere {
  /** The look whose pieces fall. */
  readonly look: SceneLook;
  /** How much falls. */
  readonly drift: "none" | "light" | "full";
}

export interface AtmosphereFacts {
  /** The theme the page is drawn in. */
  readonly theme: ThemeId;
  /** The season it is. */
  readonly season: SeasonId;
  readonly place: "lobby" | "table";
  /** The seasons whose look is ready. */
  readonly ready: readonly SeasonId[];
  readonly phone: boolean;
  /** The player's switch. */
  readonly on: boolean;
  /** Whether anything may move here now. */
  readonly moves: boolean;
}

/** What falls with a theme. A phone shows less, and at its table nothing falls with any theme. */
type Falls = Readonly<Record<"lobby" | "phoneLobby" | "table", Atmosphere["drift"]>>;

const SEASON_LOOK: Falls = { lobby: "full", phoneLobby: "light", table: "light" };
const CALM: Falls = { lobby: "light", phoneLobby: "light", table: "none" };
/** Something falls or rises in its background already. */
const LIVELY: Falls = { lobby: "none", phoneLobby: "none", table: "none" };

const FALLS: Readonly<Record<ThemeId, Falls>> = {
  winter: SEASON_LOOK,
  spring: SEASON_LOOK,
  summer: SEASON_LOOK,
  autumn: SEASON_LOOK,
  default: CALM,
  twilight: CALM,
  "pop-out": CALM,
  rain: LIVELY,
  confetti: LIVELY,
  bubbles: LIVELY,
  luminous: LIVELY,
  "crystal-cave": LIVELY
};

/** The atmosphere of a screen: of the scene that is worn, or else of the season it is. `null` while the look of that season is not ready. */
export function atmosphereOf({ theme, season: now, place, ready, phone, on, moves }: AtmosphereFacts): Atmosphere | null {
  const look = theme === "default" || isSoldTheme(theme) ? now : theme;
  if (isSeason(look) && !ready.includes(look)) return null;
  return { look, drift: on && moves ? driftAt(FALLS[theme], place, phone) : "none" };
}

const isSeason = (look: SceneLook): look is SeasonId => look in SEASON_SETS;

function driftAt(falls: Falls, place: AtmosphereFacts["place"], phone: boolean): Atmosphere["drift"] {
  if (!phone) return falls[place];
  return place === "lobby" ? falls.phoneLobby : "none";
}
