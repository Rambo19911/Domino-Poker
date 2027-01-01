"use client";

import { useRef, useState } from "react";

/**
 * What a press asks of the server: a second press while the first is on its way does nothing. `said`: what the last one came to;
 * null before that, and as long as the next one is on its way.
 */
export function useOneAtATime<Asked, Said>(ask: (asked: Asked) => Promise<Said>) {
  const isOnWay = useRef(false);
  const [now, setNow] = useState<{ readonly isBusy: boolean; readonly said: Said | null }>({ isBusy: false, said: null });
  const send = async (asked: Asked): Promise<void> => {
    if (isOnWay.current) return;
    isOnWay.current = true;
    setNow({ isBusy: true, said: null });
    const said = await ask(asked);
    isOnWay.current = false;
    setNow({ isBusy: false, said });
  };
  return { send, ...now };
}
