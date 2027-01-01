import type { MayWrite } from "@domino-poker/shared";

import type { TalkNow } from "./TalkOfTwo";

/** What stands at the foot of a talk: the field to write in, the question of a stranger's request, or why nothing can be written. */
export type Foot = "field" | "answer" | Exclude<MayWrite, "open" | "request">;

/** Who waits for a yes reads that they wait, also after a no or a block: the server then says `closed`, and that would tell it. */
export function footOf({ state, may }: Pick<TalkNow, "state" | "may">): Foot {
  if (state === "asks") return "answer";
  if (state === "waits" && may !== "open") return "waits";
  return may === null || may === "open" || may === "request" ? "field" : may;
}
