"use client";

import type { VisitLanding } from "@domino-poker/shared";
import { useEffect } from "react";

import { visits } from "../lib/visits/countVisits";

/** Counts the visit this page is a part of (`lib/visits/`). Draws nothing. */
export function VisitCounter({ page }: { readonly page: VisitLanding }): null {
  useEffect(() => visits.arrive(page), [page]);
  return null;
}
