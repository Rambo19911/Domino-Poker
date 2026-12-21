// Classic Domino's specs need a client built with it on (NEXT_PUBLIC_CLASSIC_MODE=on),
// which playwright.config.ts asks for in a run of its own: `CLASSIC_E2E=1`.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const CLASSIC_RUN = process.env.CLASSIC_E2E === "1";
export const CLASSIC_RUN_NOTE = "Classic Domino's specs need a client built with it on: run with CLASSIC_E2E=1";
