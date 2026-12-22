/** domino-updater.service: puts the waiting release on when the game server allows it. */
import { system } from "./system.ts";
import { Updater } from "./updater.ts";

const TURN_MS = 5_000;

const parts = system(console.log);
const updater = new Updater(parts);
parts.host.log(`started; ${parts.releases.current() ?? "no release"} is current`);
for (;;) {
  try {
    await updater.tick();
  } catch (error) {
    // Everything unfinished is on the disk: the next turn goes on from there.
    parts.host.log(`this turn failed: ${error instanceof Error ? error.stack : String(error)}`);
  }
  await parts.host.sleep(TURN_MS);
}
