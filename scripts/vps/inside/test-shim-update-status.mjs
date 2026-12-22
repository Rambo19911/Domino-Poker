// TEST ONLY, never part of a release. The real game server gets GET /update/status and the
// decisions from apps/server/src/update. While a build does not have that directory yet,
// scripts/vps/full.mjs loads this file into the server process (NODE_OPTIONS in a systemd
// drop-in on the fake VPS), so that the release scripts and the updater can be proven.
import { readFileSync } from "node:fs";
import http from "node:http";

import { startDecider } from "./decider.mjs";

if (process.argv[1]?.endsWith("apps/server/dist/index.js")) {
  const version = readFileSync("VERSION", "utf8").trim();
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (name, request, response, ...rest) {
    if (name === "request" && request.url === "/update/status") {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ version, serverNow: Date.now(), notice: null }));
      return true;
    }
    return emit.call(this, name, request, response, ...rest);
  };
  startDecider();
}
