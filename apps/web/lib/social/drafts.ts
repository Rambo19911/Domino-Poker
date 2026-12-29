"use client";

import { useEffect, useRef, useState } from "react";

import { reloadGate } from "../pwa/reloadGate";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";

const keyOf = (talk: string): string => `domino-poker-draft:${talk}`;

export interface Draft {
  readonly text: string;
  readonly change: (text: string) => void;
  /** What was sent did not go: it is back, before whatever was written since. Also after the field is gone. */
  readonly putBack: (sent: string) => void;
}

/**
 * What the player has begun to write in a talk. It is there again when the talk is opened again, or the page is loaded
 * again, until the tab is closed; and as long as there is any the page does not load itself anew.
 */
export function useDraft(talk: string): Draft {
  const [text, setText] = useState(() => readSessionStorage(keyOf(talk)) ?? "");
  const latest = useRef(text);
  const change = (next: string): void => {
    latest.current = next;
    writeSessionStorage(keyOf(talk), next);
    setText(next);
  };
  const isEmpty = text === "";
  useEffect(() => (isEmpty ? undefined : reloadGate.hold()), [isEmpty]);
  return { text, change, putBack: (sent) => change([sent, latest.current].filter(Boolean).join(" ")) };
}
