import { Server } from "node:http";

/**
 * Loaded into the server under test before its own code (playwright.config.ts). The server counts what a guest asks
 * for by address, and a whole run asks from one: after a quarter of an hour it was refused. So here each connection
 * comes from an address of its own, as behind a proxy. One who names an address keeps it (`newcomer`).
 */
const emit = Server.prototype.emit;
Server.prototype.emit = function (event, request, ...rest) {
  if (event === "request" || event === "upgrade") request.headers["x-forwarded-for"] ??= addressOf(request.socket.remotePort ?? 0);
  return emit.call(this, event, request, ...rest);
};

const addressOf = (port) => `10.255.${port >> 8}.${port & 255}`;
