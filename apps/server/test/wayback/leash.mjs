import process from "node:process";

// Loaded into each server before its own code. A server is told to stop as the live site's is, with SIGTERM: on Windows
// one process cannot send that to another. And it ends with whoever started it, even one that was killed: then nobody
// is left who could stop it.
process.on("message", (word) => {
  if (word === "stop") process.emit("SIGTERM", "SIGTERM");
});
process.on("disconnect", () => process.exit(1));

// A story can have a server live at another moment than now: just after midnight. Its clock is so much ahead, or behind.
const { WAY_BACK_AHEAD_MS } = process.env;
if (WAY_BACK_AHEAD_MS !== undefined) {
  const RealDate = Date;
  const now = () => RealDate.now() + Number(WAY_BACK_AHEAD_MS);
  globalThis.Date = class extends RealDate {
    static now = now;
    constructor(...given) {
      super(...(given.length === 0 ? [now()] : given));
    }
  };
}

// All a server asks outside of this computer is a mail to be sent. None goes out: the mail service is not asked, and has taken it.
globalThis.fetch = async () => globalThis.Response.json({});
