import { league } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";

/** Lets the server know that the player has seen how this week ended, so that no other device shows it. False: it has not heard. */
export async function sawWeek(token: string, week: string): Promise<boolean> {
  const answer = await requestJson<unknown>("/league/seen", inTime(jsonInit("POST", { week }, token)));
  return answer.ok && league.sawAnswerSchema.safeParse(answer.data).success;
}
