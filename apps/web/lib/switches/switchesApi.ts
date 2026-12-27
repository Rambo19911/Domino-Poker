import { social } from "@domino-poker/shared";

import { requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";

/** `GET /switches`: every part that is off now; `null`: no answer in time, or none that makes sense. */
export async function fetchSwitchedOff(): Promise<readonly string[] | null> {
  const answer = await requestJson<object>("/switches", inTime({ cache: "no-store" }));
  if (!answer.ok) return null;
  // The same list as the social line tells, so it is read in the same way.
  const read = social.readServerMessage({ ...answer.data, type: "SOCIAL_SWITCHES" });
  return read?.type === "SOCIAL_SWITCHES" ? read.off : null;
}
