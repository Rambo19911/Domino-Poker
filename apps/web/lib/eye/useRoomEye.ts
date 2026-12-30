"use client";

import { useCallback, useState } from "react";

import type { ClientError } from "../mp/clientView";
import type { EyePress } from "../sp/spTable";

/**
 * Crystal Eye in a room. The server refuses everything in one way, in English: what it says of the Eye is told apart by the
 * name of the request. `ask` sends a press and gives that name; undefined: it could not go.
 */
export function useRoomEye(lastError: ClientError | undefined, ask: (press: EyePress) => string | undefined): {
  /** False: the press could not go. */
  readonly open: (press: EyePress) => boolean;
  /** Why the last press opened nothing. */
  readonly refusal: ClientError | undefined;
  /** What was refused that is not of the Eye. */
  readonly otherError: ClientError | undefined;
} {
  // All of this game: the last refusal is told again and again, also once another press has gone out.
  const [requests, setRequests] = useState<readonly string[]>([]);
  const open = useCallback((press: EyePress) => {
    const requestId = ask(press);
    if (requestId === undefined) return false;
    setRequests((all) => [...all, requestId]);
    return true;
  }, [ask]);
  const isOfEye = lastError?.requestId !== undefined && requests.includes(lastError.requestId);
  return { open, refusal: isOfEye ? lastError : undefined, otherError: isOfEye ? undefined : lastError };
}
