import type { ReactNode } from "react";

import type { LobbyBranch, WheelDial } from "../../LobbyWheel";

/**
 * What the lobby draws for the game its centre shows. Domino Poker's parts are
 * the lobby's own; with Classic Domino's switch, Classic's side makes them from
 * these (`ClassicLobbyFace`). Types only: the lobby can name the parts without
 * loading anything of Classic.
 */

/** What the wheel and the words under it are for the game shown. */
export interface LobbyFace {
  /** What the arc chooses: a game's rounds, or a match's points. */
  readonly dial: WheelDial;
  readonly onStartSinglePlayer: () => void;
  readonly onStartMultiplayer: () => void;
  /** The paragraph under the wheel. */
  readonly about: string;
}

export interface LobbyParts {
  readonly face: LobbyFace;
  /** The centre's coin of two games; without it the lobby draws its bare logo. */
  readonly coin: ReactNode | undefined;
  /** The branches a game grows out of the wheel (the cup's are the lobby's own). */
  readonly branches: readonly LobbyBranch[];
  /** The rules the top bar opens. */
  readonly rules: (onClose: () => void) => ReactNode;
  /** The leaderboard the top bar opens. */
  readonly leaderboard: (onClose: () => void) => ReactNode;
  /** The dialog a game opens over the lobby to set its match up; none while it is closed. */
  readonly setup: ReactNode | undefined;
  /** What stands under Domino Poker's numbers in the profile's Statistics tab. */
  readonly moreStatistics: ReactNode | undefined;
}
