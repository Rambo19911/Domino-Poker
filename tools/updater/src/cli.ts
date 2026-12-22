/** `updater enqueue|cancel|rollback|status`. Run as the user `domino` (/opt/domino-poker/updater/updater does that). */
import { runCommand } from "./commands.ts";
import { system } from "./system.ts";

const { store, releases, host } = system(console.error);
try {
  console.log(runCommand(process.argv.slice(2), { store, releases, clock: host }));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
