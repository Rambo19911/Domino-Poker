import type { MayWrite } from "@domino-poker/shared";

import type { Between } from "../storage/LetterStore.js";

/**
 * Whether a player may write to another. The order of the lines is the rule: a block and the choice of the other one come before
 * all that the two are to each other, and only a friend gets past "friends alone".
 */
export function mayWrite({ blocked, lettersFrom, friends, sameTeam, metToday, talk }: Between): MayWrite {
  if (blocked || lettersFrom === "none") return "closed";
  if (friends) return "open";
  if (lettersFrom === "friends") return "closed";
  if (sameTeam) return "open";
  if (talk !== null) return isOpenToMe(talk) ? "open" : "waits";
  return metToday ? "request" : "not_allowed";
}

/** An answer to a stranger is a yes, also after a no. */
const isOpenToMe = ({ state, startedByMe }: NonNullable<Between["talk"]>): boolean => state === "open" || !startedByMe;
