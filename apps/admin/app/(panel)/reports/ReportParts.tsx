import type { ReportPerson } from "@/lib/api";

import { PlayerName } from "../PlayerName";

/** One of the two of a report; of an account that is gone only the name is left. */
export function Person({ who: { id, name } }: { readonly who: ReportPerson }) {
  return id === null ? name : <PlayerName id={id} name={name} />;
}

/** What a player wrote, as it was written and in the direction of its language. */
export function Words({ children }: { readonly children: string }) {
  return (
    <span className="breaks" dir="auto" style={{ whiteSpace: "pre-wrap" }}>
      {children}
    </span>
  );
}
