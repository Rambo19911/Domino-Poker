"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

import { ALL_ON, type SwitchBoard, type Switches } from "./SwitchBoard";

/** Outside the game nobody asks, and every part is on. */
export const SwitchesContext = createContext<Pick<SwitchBoard, "get" | "subscribe">>({ get: () => ALL_ON, subscribe: () => () => undefined });

/**
 * Which parts of the game are on, anywhere and without props: `const { isSettled, isOn } = useSwitches()`. A button
 * that needs a part is drawn while `isSettled && isOn("social")`, and has its place kept, if others stand beside it,
 * while `isOn("social")`. Read it in the button itself: whoever reads it is drawn again when the answer comes.
 */
export function useSwitches(): Switches {
  const { get, subscribe } = useContext(SwitchesContext);
  return useSyncExternalStore(subscribe, get, get);
}
