import { EXAMPLE_FINDINGS } from "@domino-poker/analyst/exampleFindings";
import { exampleReview } from "@domino-poker/analyst/exampleReview";
import { afterEach, describe, expect, it } from "vitest";

import { startComputeProcess, type ComputeProcess } from "../../src/compute/computeProcess.js";

/** The built one, as in `computeProcess.test.ts`. */
const BUILT = new URL("../../dist/compute/child.js", import.meta.url);

let child: ComputeProcess | undefined;
afterEach(() => child?.kill());

describe("a round of a finished game, looked over", () => {
  it("has in the process the very findings that the page has for it out of the whole game", async () => {
    const review = exampleReview();
    child = startComputeProcess(BUILT);
    await child.ready;
    for (const round of [2, 7]) {
      expect(await child.compute({ kind: "review", given: { review, round } }), `round ${round}`).toEqual({
        bids: EXAMPLE_FINDINGS.bids.filter((one) => one.round === round),
        moves: EXAMPLE_FINDINGS.moves.filter(({ index }) => review.decisions[index]!.round === round)
      });
    }
  }, 240_000);
});
