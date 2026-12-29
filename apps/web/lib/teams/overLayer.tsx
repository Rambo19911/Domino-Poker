"use client";

import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The place beside the layer, for the windows of its parts. */
export const BesideLayer = createContext<Element | null>(null);

/** Draws a window over the whole layer: inside the part it belongs to, which scrolls and fades at its edge, it would be cut off. */
export function OverLayer({ children }: { readonly children: ReactNode }) {
  const beside = useContext(BesideLayer);
  return beside === null ? null : createPortal(children, beside);
}
