import { CLASSIC_RUN } from "./classic-run";

// All Fives' specs need a client built with it on (NEXT_PUBLIC_CLASSIC_FIVES=on) beside
// Classic Domino, whose module it is a game of: a run with `CLASSIC_E2E=1 FIVES_E2E=1`
// (playwright.config.ts).
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const FIVES_RUN = CLASSIC_RUN && process.env.FIVES_E2E === "1";
export const FIVES_RUN_NOTE = "All Fives' specs need a client built with it on: run with CLASSIC_E2E=1 FIVES_E2E=1";
