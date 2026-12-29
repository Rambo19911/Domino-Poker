"use client";

import { useState } from "react";

export interface OneWindow<What> {
  /** What the window that is open is about; `null`: none is. */
  readonly open: What | null;
  /** The key of that window: each opening is a window of its own, and one that comes while the last still fades begins anew. */
  readonly nth: number;
  readonly openWith: (what: What) => void;
  /** Closes the window that was open as this was made. What it did may be done later than it was closed, and another may be open by then. */
  readonly close: () => void;
}

/** The windows of one part, of which one is open at a time. */
export function useOneWindow<What>(): OneWindow<What> {
  const [{ open, nth }, setOpen] = useState<{ readonly open: What | null; readonly nth: number }>({ open: null, nth: 0 });
  return {
    open,
    nth,
    openWith: (what) => setOpen({ open: what, nth: nth + 1 }),
    close: () => setOpen((now) => (now.nth === nth ? { open: null, nth } : now))
  };
}
