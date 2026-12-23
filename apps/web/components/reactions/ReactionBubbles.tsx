"use client";

import type { BubblePlaces } from "../../lib/reactions/bubblePlaces";
import { stickerName } from "../../lib/reactions/stickers";
import { ReactionPicture } from "./ReactionPicture";
import { useReactions, useShownBubbles } from "./TableReactions";

/** On a table's stage, so that they grow and shrink with it: each player's reaction of the moment, at their avatar. */
export function ReactionBubbles({ places }: { readonly places: BubblePlaces }) {
  const reactions = useReactions();
  return reactions === null ? null : <Bubbles places={places} reactions={reactions} />;
}

function Bubbles({ places, reactions }: { readonly places: BubblePlaces; readonly reactions: NonNullable<ReturnType<typeof useReactions>> }) {
  const shown = useShownBubbles(reactions);
  return (
    <>
      {shown.map(({ seat, bubble }) => (
        <div
          key={bubble.nth}
          className="reactionBubble reactionPlays"
          data-at={seat.at}
          style={{ left: places.at[seat.at].x, top: places.at[seat.at].y, width: places.size, height: places.size, fontSize: places.size }}
          aria-hidden="true"
        >
          <div className="reactionBox glass">
            <ReactionPicture id={bubble.reactionId} />
          </div>
        </div>
      ))}
      <p className="srOnly" role="status" aria-label={reactions.text("reactions")}>
        {shown.map(({ seat, bubble }) => `${seat.name}: ${stickerName(bubble.reactionId)}`).join(". ")}
      </p>
    </>
  );
}
