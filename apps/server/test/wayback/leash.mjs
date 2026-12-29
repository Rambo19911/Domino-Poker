import process from "node:process";

// Loaded into each server before its own code. A server is told to stop as the live site's is, with SIGTERM: on Windows
// one process cannot send that to another. And it ends with whoever started it, even one that was killed: then nobody
// is left who could stop it.
process.on("message", () => process.emit("SIGTERM", "SIGTERM"));
process.on("disconnect", () => process.exit(1));

// All a server asks outside of this computer is a mail to be sent. None goes out: the mail service is not asked, and has taken it.
globalThis.fetch = async () => globalThis.Response.json({});
