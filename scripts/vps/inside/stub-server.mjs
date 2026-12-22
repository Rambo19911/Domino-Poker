// TEST ONLY: a game server of twenty lines. The release's `behaviour` file can make it
// `broken` (exits at once), `slow-stop` or `slow-start` (three seconds each).
import { readFileSync } from "node:fs";
import http from "node:http";

import { startDecider } from "/srv/test/decider.mjs";

const version = readFileSync("VERSION", "utf8").trim();
const behaviour = readFileSync("behaviour", "utf8").trim();
console.log(`stub server ${version} starts`);
if (behaviour === "broken") {
  process.exit(1);
}
const pause = () => new Promise((resolve) => setTimeout(resolve, 3000));
process.on("SIGTERM", async () => {
  if (behaviour === "slow-stop") {
    await pause();
  }
  process.exit(0);
});
if (behaviour === "slow-start") {
  await pause();
}
http
  .createServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify({ version, serverNow: Date.now(), notice: null, method: request.method }));
  })
  .listen(4000, "127.0.0.1");
startDecider();
