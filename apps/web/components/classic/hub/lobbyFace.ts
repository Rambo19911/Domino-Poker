import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import type { LobbyGame } from "../../../lib/classic/lobbyGame";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";
import type { LobbyFace } from "./lobbyParts";

/**
 * The lobby's face with Classic's switch: Domino Poker's own while the lobby
 * shows that game. While it shows Classic Domino the arc chooses the match's points (R11, from the configuration), the
 * single-player half starts a match against bots and the multiplayer half
 * opens the open rooms.
 */
export function lobbyFace(classic: LobbyClassic, shown: LobbyGame, t: ClassicTexts, click: () => void, poker: LobbyFace): LobbyFace {
  if (shown === "poker") return poker;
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
