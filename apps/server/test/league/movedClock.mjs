import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import process from "node:process";
import { clearImmediate, setImmediate } from "node:timers";
import { URL } from "node:url";

import { WebSocketGateway } from "../../dist/net/WebSocketGateway.js";
import { SystemTurnTimerScheduler } from "../../dist/timers/SystemTurnTimerScheduler.js";

// Loaded into the built server before its own code: whole weeks of the league go by in it while it lives.
//
// The test says what moment it is (`Server.tell({ moment })`). From there the clock goes on by itself, and jumps over what a
// game only waits for: the pace of the bots and the pauses. What waits for longer, midnight, comes when the clock is there.
// The database, the sockets and the loops of the server keep their own time.

/** A game waits for less than this between two steps. */
const SHORT_MS = 60_000;

const RealDate = Date;
let ahead = Number(process.env.LEAGUE_MOMENT) - RealDate.now();
const now = () => RealDate.now() + ahead;
globalThis.Date = class extends RealDate {
  static now = now;
  constructor(...given) {
    super(...(given.length === 0 ? [now()] : given));
  }
};

/** What waits for a moment that is far away, by its scheduler. */
const far = new Map();

/** The clock never goes back. */
function goTo(moment) {
  ahead += Math.max(0, moment - now());
  for (const [scheduler, { fireAt, run }] of far) {
    if (fireAt > now()) continue;
    far.delete(scheduler);
    soon(scheduler, fireAt, run);
  }
}

/** What waits for a moment that is near: it comes as soon as the server has nothing else to do. */
const near = new Map();
function soon(scheduler, fireAt, run) {
  const handle = setImmediate(() => {
    near.delete(scheduler);
    goTo(fireAt);
    run();
  });
  near.set(scheduler, handle);
}

SystemTurnTimerScheduler.prototype.cancel = function () {
  clearImmediate(near.get(this));
  near.delete(this);
  far.delete(this);
};
SystemTurnTimerScheduler.prototype.schedule = function (fireAt, run) {
  this.cancel();
  if (fireAt - now() < SHORT_MS) soon(this, fireAt, run);
  else far.set(this, { fireAt, run });
};

// A page that has said nothing for a minute of this clock is not gone: that minute was a moment.
WebSocketGateway.prototype.sweepHeartbeats = () => undefined;

process.on("message", (word) => {
  if (typeof word === "object" && "moment" in word) goTo(word.moment);
});

// The strong bots think for a minute a day. Here they are quick, but for the days that say otherwise: see there.
const { fork } = childProcess;
childProcess.fork = (_script, options) => fork(new URL("./quickBots.mjs", import.meta.url), [process.env.LEAGUE_BROKEN_DAY, process.env.LEAGUE_REAL_DAY], options);
syncBuiltinESMExports();
