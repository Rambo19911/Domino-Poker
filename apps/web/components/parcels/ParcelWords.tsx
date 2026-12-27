import { Fragment, type CSSProperties, type RefObject } from "react";

import { wordsOf } from "../../lib/parcels/words";

/** A thing that stays with the player. */
export interface ParcelItem {
  readonly name: string;
  /** The address of its picture. A title can be its name alone. */
  readonly picture?: string;
}

/** What lies in a parcel, with finished sentences: coins or a thing, why it came, and what else there is to say. */
export type ParcelReward = ({ readonly coins: number; readonly item?: undefined } | { readonly item: ParcelItem; readonly coins?: undefined }) & {
  readonly why: string;
  readonly note?: string;
};

/** When a line begins to come, in milliseconds after the lid jumped: after a picture they wait a little longer. */
const NAME_MS = 520;
const WHY_MS = { coins: 330, item: 760 };
const NOTE_MS = { coins: 520, item: 940 };

/** What came and why: out of the light, letter by letter, and away in the same way. `sum`: written into while it counts up. */
export function ParcelWords({ reward: { coins, item, why, note }, shown, sum }: { readonly reward: ParcelReward; readonly shown: string; readonly sum: RefObject<HTMLSpanElement | null> }) {
  const what = coins === undefined ? "item" : "coins";
  return (
    <div className="parcelWords" aria-hidden="true">
      {item === undefined ? (
        <p className="parcelSum">
          <span ref={sum}>{shown}</span>
        </p>
      ) : (
        <>
          {item.picture === undefined ? null : <img src={item.picture} alt="" />}
          <Line className="parcelName" text={item.name} at={NAME_MS} />
        </>
      )}
      <Line className="parcelWhy" text={why} at={WHY_MS[what]} />
      {note === undefined ? null : <Line className="parcelNote" text={note} at={NOTE_MS[what]} />}
    </div>
  );
}

function Line({ className, text, at }: { readonly className: string; readonly text: string; readonly at: number }) {
  return (
    <p className={className} style={{ "--at": `${at}ms` } as CSSProperties}>
      {wordsOf(text).map((letters, word) => (
        <Fragment key={word}>
          {word === 0 ? null : " "}
          <span>
            {letters.map(({ sign, nth }) => (
              <i key={nth} style={{ "--nth": nth } as CSSProperties}>
                {sign}
              </i>
            ))}
          </span>
        </Fragment>
      ))}
    </p>
  );
}
