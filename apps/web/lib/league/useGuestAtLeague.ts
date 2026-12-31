"use client";

import { useEffect, useEffectEvent, useRef } from "react";

/**
 * A guest who comes by the league's address: they are asked to register first. The address stays meanwhile, so with an
 * account the window is there by itself; who closes without one leaves the address too.
 */
export function useGuestAtLeague({ isThere, reason, ask, onLeave }: {
  readonly isThere: boolean;
  /** Why there has to be an account; undefined: the words have not come yet. */
  readonly reason: string | undefined;
  readonly ask: (reason: string) => void;
  readonly onLeave: () => void;
}): { readonly signedIn: () => void; readonly closed: () => void } {
  // The page hears of the account only after the window to sign in has closed.
  const isSignedIn = useRef(false);
  const askNow = useEffectEvent(ask);
  useEffect(() => {
    if (isThere && reason !== undefined) askNow(reason);
  }, [isThere, reason]);
  return {
    signedIn: () => {
      isSignedIn.current = true;
    },
    closed: () => {
      if (isThere && !isSignedIn.current) onLeave();
      isSignedIn.current = false;
    }
  };
}
