import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import type { ClassicTexts } from "../../../lib/classic/texts";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";
import type { WheelDial } from "../../LobbyWheel";

/** What the lobby's wheel and the words under it are for the game its centre shows. */
export interface LobbyFace {
  /** What the arc chooses: a game's rounds, or a match's points. */
  readonly dial: WheelDial;
  readonly onStartSinglePlayer: () => void;
  readonly onStartMultiplayer: () => void;
  /** The paragraph under the wheel. */
  readonly about: string;
}

/** Whether the lobby's centre shows Classic Domino. Never without Classic's switch. */
export function showsClassic(classic: LobbyClassic | null): classic is LobbyClassic {
  return classic?.game === "classic";
}

/**
 * The lobby's face: Domino Poker's own, unless the coin shows Classic Domino.
 * Then the arc chooses the match's points (R11, from the configuration), the
 * single-player half starts a match against bots and the multiplayer half
 * opens the open rooms.
 */
export function lobbyFace(classic: LobbyClassic | null, t: ClassicTexts, click: () => void, poker: LobbyFace): LobbyFace {
  if (!showsClassic(classic)) return poker;
  const { min, max, step } = CLASSIC_CONFIG.target;
  const afterClick = (open: () => void) => () => {
    click();
    open();
  };
  return {
    dial: {
      label: t("target"),
      decreaseLabel: t("fewerPoints"),
      increaseLabel: t("morePoints"),
      min,
      max,
      step,
      value: classic.target,
      onChange: classic.onTargetChange
    },
    onStartSinglePlayer: afterClick(classic.onStartBots),
    onStartMultiplayer: afterClick(classic.onOpenRooms),
    about: t("aboutClassic", { target: classic.target })
  };
}
