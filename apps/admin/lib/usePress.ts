import { useCallback, useRef, useState } from "react";

import type { NoAnswer } from "./answer";
import type { Answer } from "./api";

/** What a form says of its last press. `null`: nothing. */
export type PressStatus = { readonly isDone: boolean; readonly text: string } | "busy" | null;

interface Ways<View> {
  /** What the form does once it is done, and what it says. */
  readonly onDone: (view: View) => string;
  readonly whyNot: (why: NoAnswer) => string;
  /** Asks again for what the page shows, whatever came of the press: without an answer that is how the admin sees whether it was done. */
  readonly reload?: () => Promise<void>;
}

/** One press at a time, from "Working…" to what came of it. An action never rejects, so a form is always free again. */
export function usePress() {
  const [status, setStatus] = useState<PressStatus>(null);
  const isBusy = useRef(false);

  const press = async <View>(action: () => Promise<Answer<View>>, { onDone, whyNot, reload }: Ways<View>): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    setStatus("busy");
    const answer = await action();
    isBusy.current = false;
    setStatus(answer.kind === "view" ? { isDone: true, text: onDone(answer.view) } : { isDone: false, text: whyNot(answer) });
    await reload?.();
  };
  /** For what is wrong before anything is sent. */
  const complain = (text: string): void => {
    if (!isBusy.current) setStatus({ isDone: false, text });
  };
  const clear = useCallback(() => setStatus(null), []);
  return { status, press, complain, clear };
}
