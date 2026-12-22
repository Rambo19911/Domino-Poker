// TEST ONLY. Stands in for the game server's decision (apps/server/src/update): for every
// waiting release it writes the phase that /srv/test/phase names, `ready` when there is none.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

function read(path) {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return "";
  }
}

export function startDecider(directory = process.env.UPDATE_DIR) {
  if (!directory) {
    return;
  }
  let last = "";
  setInterval(() => {
    const text = read(`${directory}/pending.json`);
    const phase = read("/srv/test/phase") || "ready";
    if (text === "" || last === text + phase) {
      return;
    }
    last = text + phase;
    const { id, version } = JSON.parse(text);
    const decision = { pendingId: id, version, phase, deadline: null, forced: false, since: Date.now() };
    writeFileSync(`${directory}/decision.json.test`, JSON.stringify(decision));
    renameSync(`${directory}/decision.json.test`, `${directory}/decision.json`);
  }, 200).unref();
}
