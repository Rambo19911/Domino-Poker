"use client";

import { useEffect, type CSSProperties } from "react";

import type { BubblePlaces, TableSide } from "../../lib/reactions/bubblePlaces";
import { giftName, GIFTS } from "../../lib/reactions/gifts";
import { giftPath } from "../../lib/store/shopArt";
import { useReactions, useShownGifts } from "./TableReactions";

type Reactions = NonNullable<ReturnType<typeof useReactions>>;

/** On a table's stage, as the bubbles are: what each player was given in this round, on the edge of their avatar. */
export function GiftIcons({ places }: { readonly places: BubblePlaces }) {
  const reactions = useReactions();
  return reactions === null ? null : <Icons places={places} reactions={reactions} />;
}

function Icons({ places, reactions }: { readonly places: BubblePlaces; readonly reactions: Reactions }) {
  const shown = useShownGifts(reactions);
  usePicturesReady();
  const boxOf = (at: TableSide): CSSProperties => ({ left: places.at[at].x, top: places.at[at].y, width: places.size, height: places.size, fontSize: places.size });
  /** From the giver's avatar to here. */
  const wayFrom = (seat: number, to: TableSide): CSSProperties => {
    const from = places.at[reactions.seats.find((each) => each.seat === seat)?.at ?? to];
    return { "--dx": `${from.x - places.at[to].x}px`, "--dy": `${from.y - places.at[to].y}px` } as CSSProperties;
  };
  return (
    <>
      {shown.map(({ seat: { at, marks }, resting, flying }) => (
        <div key={at} className="giftPlace" aria-hidden="true">
          {resting === null ? null : (
            <div className="giftIcon" data-at={at} data-marks={marks} style={boxOf(at)}>
              <img src={giftPath(resting.giftId)} alt="" draggable={false} />
              {resting.count > 1 ? <b>×{resting.count}</b> : null}
            </div>
          )}
          {flying === null ? null : (
            <div className="giftFlight" data-at={at} data-marks={marks} style={{ ...boxOf(at), ...wayFrom(flying.fromSeat, at) }}>
              <img src={giftPath(flying.giftId)} alt="" draggable={false} />
            </div>
          )}
        </div>
      ))}
      <p className="srOnly" role="status">
        {shown.flatMap(({ seat, resting }) => (resting === null ? [] : [`${seat.name}: ${giftName(resting.giftId)}${resting.count > 1 ? ` ×${resting.count}` : ""}`])).join(". ")}
      </p>
    </>
  );
}

/** A gift is on its way for a second: its picture must be there before. */
function usePicturesReady(): void {
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const id of GIFTS) new Image().src = giftPath(id);
    }, 1_500);
    return () => clearTimeout(timer);
  }, []);
}
