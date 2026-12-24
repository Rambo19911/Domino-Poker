import type { LobbyGame } from "../../../lib/classic/lobbyGame";
import { TARGET_RANGES } from "../../../lib/classic/targets";
import { classicTexts } from "../../../lib/classic/texts";
import { fivesTexts } from "../../../lib/fives/texts";
import type { Locale } from "../../../lib/i18n";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";
import type { LobbyFace } from "./lobbyParts";

/**
 * The lobby's face with Classic's switch: Domino Poker's own while the lobby
 * shows that game. While it shows Classic Domino or All Fives the arc chooses the points of that
 * game's match (R11, from its configuration), the single-player half starts a match against bots
 * and the multiplayer half opens that game's open rooms. Whether the server has any for All Fives
 * is said by the rooms' own screen: only the server knows, and the lobby holds no connection to it.
 */
export function lobbyFace(classic: LobbyClassic, shown: LobbyGame, locale: Locale, click: () => void, poker: LobbyFace): LobbyFace {
  if (shown === "poker") return poker;
  const t = classicTexts(locale);
  const { min, max, step } = TARGET_RANGES[shown];
  const target = classic.targets[shown];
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
      value: target,
      onChange: (next) => classic.onTargetChange(shown, next)
    },
    onStartSinglePlayer: afterClick(() => classic.onStartBots(shown)),
    onStartMultiplayer: afterClick(() => classic.onOpenRooms(shown)),
    about: shown === "fives" ? fivesTexts(locale)("about", { target }) : t("aboutClassic", { target })
  };
}
