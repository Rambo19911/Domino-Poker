"use client";

import { createContext, useContext } from "react";

import type { Locale } from "../i18n";
import type { Stage } from "./watch";

export interface UpdateState {
  readonly stage: Stage;
  /** The server starts no new game now. */
  readonly startsHeld: boolean;
  /** Asks the server at once, as after a start it refused. */
  readonly checkNow: () => void;
}

/** The update, and the language the screens tell it in. */
export interface UpdateView extends UpdateState {
  readonly locale: Locale;
}

const NO_UPDATE: UpdateView = { stage: { kind: "none" }, startsHeld: false, checkNow: () => undefined, locale: "en" };

/** What the screens know of the server's update; nothing outside the app's shell. */
export const UpdateContext = createContext<UpdateView>(NO_UPDATE);

export function useUpdateState(): UpdateView {
  return useContext(UpdateContext);
}
