import type { CSSProperties, ReactNode } from "react";

import { PLACES } from "../../lib/decor/places";
import { Decor } from "./Decor";

/** What waits in a place that nothing has come to yet, and under it the words that say so. It takes the room that is left there, and is as large as that lets it. */
export function EmptyPlace({ place, children }: { readonly place: "freePlaces" | "noWords" | "noTeams"; readonly children: ReactNode }) {
  const [wide, high] = PLACES[place].region;
  return (
    <div className="emptyPlace" data-place={place} style={{ "--wide": wide, "--high": high } as CSSProperties}>
      <div>
        <div>
          <Decor place={place} full={false} />
        </div>
        <p>{children}</p>
      </div>
    </div>
  );
}
