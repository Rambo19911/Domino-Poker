// npm run update:vps            - the fast scenarios (about two minutes)
// npm run update:vps -- full    - the real game: flat layout, setup.sh, deploy.sh (slow)
// npm run update:vps -- players - an update under real browsers at tables for coins (slow)
// npm run update:vps -- down    - removes what a stopped run left
//
// Proves deploy/release, tools/updater and the units on a fake VPS: an Ubuntu container
// with systemd. It never contacts a real server. KEEP=1 leaves the container running.
import { Vps } from "./vps.mjs";

const commands = {
  fast: async () => (await import("./fast.mjs")).fast(),
  full: async () => (await import("./full.mjs")).full(),
  players: async () => (await import("./players.mjs")).players(),
  down: async () => {
    for (const name of ["upd-fast", "upd-full", "upd-players"]) {
      new Vps(name).stop();
    }
  }
};
const name = process.argv[2] ?? "fast";
if (!Object.hasOwn(commands, name)) {
  console.error(`Usage: npm run update:vps -- [${Object.keys(commands).join("|")}]`);
  process.exit(2);
}
await commands[name]();
