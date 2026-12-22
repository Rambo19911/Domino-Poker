"use client";

import { useContext, type ReactNode } from "react";

import { TileDown } from "../../lib/slam/useLanding";
import { Presence } from "../usePresence";

/** A window with how a match ended, on a table that is still there: the server ends it before a slammed last tile has hit the table. */
export function EndWindow({ open, children }: { readonly open: boolean; readonly children: ReactNode }) {
  const down = useContext(TileDown);
  return <Presence open={open && down}>{children}</Presence>;
}
