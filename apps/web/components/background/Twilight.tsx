import type { CSSProperties } from "react";

import { starPictures } from "../../lib/background/motion";
import { DarkOver, type OnScreen } from "./parts";

/**
 * The stars twinkle, about eight hundred, and three pictures do it. Each picture brightens and dims as a whole, a third of a
 * round after the one before. A star lies in two of them, stronger in one: two waves together are again a wave, with its
 * height in between, so each star has a moment of its own. And the sky as a whole is always equally bright.
 */
export function Twilight({ screen }: OnScreen) {
  return (
    <div className="backgroundPlane">
      <svg width={0} height={0}>
        <filter id="twilightDark" x="0" y="0" width="1" height="1">
          <DarkOver over="SourceGraphic" />
        </filter>
      </svg>
      {starPictures(screen).map((picture, nth) => (
        <i key={picture} className="backgroundPiece" style={{ "--x": 0, "--y": 0, "--wide": 1536, "--high": 791, animation: `twinkles ${ROUND}s ease-in-out ${(-nth * ROUND) / 3}s infinite` } as CSSProperties}>
          <img src={picture} alt="" draggable={false} style={{ filter: "url(#twilightDark)" }} />
        </i>
      ))}
    </div>
  );
}

/** How long a star takes from bright to bright, in seconds. */
const ROUND = 0.714;
