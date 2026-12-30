import { botChooser } from "@domino-poker/analyst/bots";
import { autoChooser, playToEnd } from "@domino-poker/core/multiplayer";

import type { Job, JobKind, Jobs } from "./jobs.js";

/** Heavy: only the child process and the tests take this in. Between two pieces of its work it waits for `pause`. */
export function workOut({ kind, given }: Job, pause: () => Promise<unknown>): Promise<Jobs[JobKind]["result"]> {
  return WORK[kind](given, pause);
}

const WORK: { readonly [Kind in JobKind]: (given: Jobs[Kind]["given"], pause: () => Promise<unknown>) => Promise<Jobs[Kind]["result"]> } = {
  async strongBot({ level, game }, pause) {
    const { coreState } = await playToEnd(game, [botChooser(level, pause), autoChooser, autoChooser, autoChooser]);
    return coreState.players[0]!.totalScore;
  }
};
