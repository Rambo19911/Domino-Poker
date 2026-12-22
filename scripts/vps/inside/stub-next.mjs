#!/usr/bin/env node
// TEST ONLY: `next start -H <host> -p <port>` that serves .next/static and one page.
import { readFileSync } from "node:fs";
import http from "node:http";

http
  .createServer((request, response) => {
    if (!request.url.startsWith("/_next/static/")) {
      response.end("page");
      return;
    }
    try {
      response.end(readFileSync(`.next/static/${request.url.slice("/_next/static/".length)}`));
    } catch {
      response.writeHead(404).end();
    }
  })
  .listen(Number(process.argv[process.argv.indexOf("-p") + 1]), "127.0.0.1");
process.on("SIGTERM", () => process.exit(0));
