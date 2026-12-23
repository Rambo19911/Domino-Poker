"use client";

import type { ButtonPlace } from "../../lib/reactions/buttonPlaces";
import { Countdown } from "../Countdown";
import { FlockText } from "../FlockText";
import { useFeed, useReactions } from "./TableReactions";
import { secondsOf } from "./waiting";

/**
 * Opens the reactions, or closes them; while the player must wait for the next one it shows the
 * seconds. Drawn on the table's stage, at the player's own seat (`lib/reactions/buttonPlaces.ts`).
 */
export function ReactionButton({ place }: { readonly place: ButtonPlace }) {
  const reactions = useReactions();
  return reactions === null || !reactions.canReact ? null : <Button reactions={reactions} place={place} />;
}

function Button({ reactions, place }: { readonly reactions: NonNullable<ReturnType<typeof useReactions>>; readonly place: ButtonPlace }) {
  const { text, isOpen, setOpen } = reactions;
  const waitUntil = useFeed(reactions, (now) => now.waitUntil);
  return (
    // One button all the time: it keeps the focus as the wait begins and ends.
    <button
      type="button"
      className="reactionButton glass"
      style={{ left: place.x, top: place.y, width: place.size, height: place.size, fontSize: place.size }}
      aria-label={waitUntil === null ? text("reactions") : undefined}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      data-waits={waitUntil !== null || undefined}
      onClick={() => setOpen(!isOpen)}
    >
      {waitUntil === null ? (
        <ReactionsIcon />
      ) : (
        <Countdown until={waitUntil} now={Date.now}>
          {(left) => (
            <>
              <span className="srOnly">{text("reactionsWait", { seconds: secondsOf(left) })}</span>
              <span className="reactionSeconds" aria-hidden="true"><FlockText text={String(secondsOf(left))} /></span>
            </>
          )}
        </Countdown>
      )}
    </button>
  );
}

/** A face that laughs, with a spark: the chat's emoji button is a plain one. */
function ReactionsIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M19.4 10.5a8.5 8.5 0 1 1-5.9-5.9" />
      <path d="M8 10.2h.01" />
      <path d="M14 10.2h.01" />
      <path d="M7 14a4.4 4.4 0 0 0 8 0Z" />
      <path d="M19 2.5v5" />
      <path d="M16.5 5h5" />
    </svg>
  );
}
