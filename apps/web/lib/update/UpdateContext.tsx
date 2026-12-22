"use client";

import { createContext, useContext, useEffect, useRef } from "react";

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

/** Takes the way to open "What's new", or `null` when there is none any more. */
export type OfferWhatsNew = (open: (() => void) | null) => void;

/** Where a screen that can show "What's new" says so; the update's bar offers it only then. */
export const WhatsNewContext = createContext<OfferWhatsNew>(() => undefined);

/** While this is drawn, the update's bar can open "What's new" here. */
export function WhatsNewOffer({ onOpen }: { readonly onOpen: () => void }): null {
  const offer = useContext(WhatsNewContext);
  const latest = useRef(onOpen);
  useEffect(() => {
    latest.current = onOpen;
  }, [onOpen]);
  useEffect(() => {
    offer(() => latest.current());
    return () => offer(null);
  }, [offer]);
  return null;
}
