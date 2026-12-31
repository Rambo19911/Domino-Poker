import { setImmediate } from "node:timers/promises";
import process from "node:process";

import { autoChooser, playToEnd } from "@domino-poker/core/multiplayer";

import { workOut } from "../../dist/compute/work.js";

// In the place of `compute/child.js`, in a process of its own as that one is: each strong bot has what the server's own bot
// makes of the same tiles, and so many points more. On `brokenDay` every job ends the process, and on `realDay` Medium
// plays as it does on the live site. The Match Analyst finds nothing in any game.
const [brokenDay, realDay] = process.argv.slice(2);
const MORE = { medium: 10, hard: 25, epic: -150 };

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => undefined);
process.on("disconnect", () => process.exit());

process.on("message", async (job) => {
  if (job.kind !== "strongBot") return process.send({ bids: [], moves: [] });
  const { level, game } = job.given;
  if (game.gameId.endsWith(brokenDay)) process.exit(1);
  if (game.gameId.endsWith(realDay) && level === "medium") return process.send(await workOut(job, () => setImmediate()));
  const { coreState } = await playToEnd(game, [autoChooser, autoChooser, autoChooser, autoChooser]);
  process.send(coreState.players[0].totalScore + MORE[level]);
});
process.send("ready");
