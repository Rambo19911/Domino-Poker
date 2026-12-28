import { memo, useSyncExternalStore, type ComponentType } from "react";

import { buildSwitch } from "../../lib/buildSwitch";
import { still } from "../../lib/still";
import type { ThemeId } from "../../lib/theme";
import { useTheme } from "../../lib/useTheme";
import { Bubbles } from "./Bubbles";
import { Confetti } from "./Confetti";
import { Luminous } from "./Luminous";
import { PopOut } from "./PopOut";
import type { OnScreen } from "./parts";
import { Rain } from "./Rain";
import { StandardMotion } from "./StandardMotion";
import { Twilight } from "./Twilight";

/** What moves on the still pictures of each look. A look that is not here has nothing that moves, or has it in the file of its picture (`MOVES_IN_ITS_FILE`). */
const LOOKS: Readonly<Partial<Record<ThemeId, ComponentType<OnScreen>>>> = {
  default: StandardMotion,
  bubbles: Bubbles,
  confetti: Confetti,
  luminous: Luminous,
  "pop-out": PopOut,
  rain: Rain,
  twilight: Twilight
};

/**
 * What moves on a screen's background in the look the page is drawn in: each thing a small picture of its own,
 * moved by the graphics card. The first child of the shell that has the background, which has
 * `position: relative; isolation: isolate`: so it lies over the background and behind all the rest.
 */
export const BackgroundMotion = memo(function BackgroundMotion({ screen }: OnScreen) {
  return <MotionOfLook look={useTheme()} screen={screen} />;
});

/** The same of a look that is named, for a picture of the screen. */
export function MotionOfLook({ look, screen }: OnScreen & { readonly look: ThemeId }) {
  const rests = useSyncExternalStore(neverChanges, still, stillOnServer);
  const Things = LOOKS[look];
  if (Things === undefined) return null;
  return (
    <div className="backgroundMotion" data-look={look} data-still={rests ? "" : undefined} aria-hidden="true">
      <Things screen={screen} />
    </div>
  );
}

const neverChanges = (): (() => void) => () => undefined;
const stillOnServer = (): boolean => buildSwitch(process.env.NEXT_PUBLIC_STILL);
