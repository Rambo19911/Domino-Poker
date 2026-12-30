"use client";

import { useEffect, useState, type ReactNode } from "react";

/** A table is laid out by the window. The server has none, so it comes once there is one: in the game, too, no page begins with a table. */
export function InWindow({ children }: { readonly children: ReactNode }) {
  const [isThere, setThere] = useState(false);
  useEffect(() => setThere(true), []);
  return isThere ? children : null;
}
