"use client";

import { createContext, useContext } from "react";

import type { Stage } from "./watch";

export interface UpdateState {
  readonly stage: Stage;
  /** The server starts no new game now. */
  readonly startsHeld: boolean;
  /** Asks the server at once, as after a start it refused. */
  readonly checkNow: () => void;
}

const NO_UPDATE: UpdateState = { stage: { kind: "none" }, startsHeld: false, checkNow: () => undefined };

/** What the screens know of the server's update; nothing outside the app's shell. */
export const UpdateContext = createContext<UpdateState>(NO_UPDATE);

export function useUpdateState(): UpdateState {
  return useContext(UpdateContext);
}
