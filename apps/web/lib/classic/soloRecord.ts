import { soloGameStartedSchema, type SoloGameRecord, type SoloGameSetup, type SoloGameStarted } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { reloadGate } from "../pwa/reloadGate";

/**
 * A match against bots that the server can check: it gives the deals before the
 * match (`POST /classic/solo/start`) and takes every play after it
 * (`POST /classic/solo/finish`). Neither may ever be noticed: without the
 * server's deals the page deals the match itself, and a record that does not
 * arrive is told to nobody.
 */

/** The player waits for the match to begin: after this the page deals it itself. */
const GIVE_UP_MS = 1_500;

/** The waits between the tries of a record. */
const RETRY_DELAYS_MS: readonly number[] = [2_000, 6_000, 20_000];

/** The server's deals for this match; `null` for a guest, and when the server refuses or is late. */
export async function askForMatch(token: string | undefined, setup: SoloGameSetup): Promise<SoloGameStarted | null> {
  if (token === undefined) return null;
  const answer = await requestJson<unknown>("/classic/solo/start", { ...jsonInit("POST", setup, token), signal: AbortSignal.timeout(GIVE_UP_MS) });
  const started = soloGameStartedSchema.safeParse(answer.ok ? answer.data : undefined);
  return started.success ? started.data : null;
}

/** A record with the account that played it: another may have signed in by the time it is sent again. */
interface Outgoing {
  readonly token: string;
  readonly record: SoloGameRecord;
}

/** The records that no try could deliver. A module's state: a record outlives the table it was played at. */
const waiting: Outgoing[] = [];

/**
 * Sends the plays of a finished match, again while the server can not take them.
 * The server counts a match once, so a record that arrives twice does no harm.
 * The page is not loaded again by itself until the tries are over.
 */
export async function sendRecord(token: string | undefined, record: SoloGameRecord): Promise<void> {
  if (token === undefined) return;
  const outgoing: Outgoing = { token, record };
  const release = reloadGate.hold();
  let settled = await send(outgoing);
  for (const delay of RETRY_DELAYS_MS) {
    if (settled) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    settled = await send(outgoing);
  }
  if (!settled) waiting.push(outgoing);
  release();
}

/** The lobby shows: what still waits is sent one last time. */
export function sendWaitingRecords(): void {
  for (const outgoing of waiting.splice(0)) void send(outgoing);
}

/** Whether the server has decided on the record, taken or refused: the same one is then not sent again. */
async function send({ token, record }: Outgoing): Promise<boolean> {
  const answer = await requestJson<unknown>("/classic/solo/finish", jsonInit("POST", record, token));
  return answer.ok || !(answer.status === 0 || answer.status === 429 || answer.status >= 500);
}
