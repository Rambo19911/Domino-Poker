"use client";

import { useEffect } from "react";

import { startLiquidGlass } from "../../lib/glass/liquidGlass";

/** The glass of the windows as the game draws it. */
export function Glass() {
  useEffect(() => startLiquidGlass(), []);
  return null;
}
