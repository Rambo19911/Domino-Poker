// Facts about the Docker test environment that the cup:* scripts share.
// The topology itself (services, ports, routes) lives in deploy/docker-compose.yml
// and deploy/Caddyfile.docker; `npm run cup:smoke` fails if this file disagrees.

import { createSocket } from "node:dgram";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const composeFile = join(repoRoot, "deploy/docker-compose.yml");
export const seedFile = join(repoRoot, "deploy/docker.seed.json");
export const productionCaddyfile = join(repoRoot, "deploy/Caddyfile.example");

/** Named volume with the PostgreSQL data (`volumes.db-data.name` in the Compose file). */
export const DB_VOLUME = "domino-cup-db";

/** Host ports published by the `caddy` service. */
const GAME_PORT = 8443;
const ADMIN_PORT = 8444;
const HELPER_PORT = 8480;

/** The game origin: web client, `/ws` and the server API, split by path like production. */
export const gameOrigin = (host = "localhost") => `https://${host}:${GAME_PORT}`;
/** The admin origin (a separate subdomain in production, a separate port here). */
export const adminOrigin = () => `https://localhost:${ADMIN_PORT}`;
/** Plain HTTP helper: Caddy's root certificate and the server health endpoint. */
export const helperOrigin = (host = "localhost") => `http://${host}:${HELPER_PORT}`;
export const ROOT_CERTIFICATE_PATH = "/caddy-root.crt";

export function readSeedAccounts() {
  return JSON.parse(readFileSync(seedFile, "utf8")).accounts;
}

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/u;
const PRIVATE_IPV4 = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/u;

/**
 * The address a phone on the same Wi-Fi uses to reach this PC, or `undefined` when
 * there is none. `CUP_LAN_IP` overrides the detection; `CUP_LAN_IP=off` turns the
 * LAN address off. The value goes into the Caddy configuration, so it is checked here.
 */
export async function lanAddress(env = process.env) {
  const override = env.CUP_LAN_IP?.trim();
  if (override === "off") {
    return undefined;
  }
  if (override !== undefined && override !== "") {
    if (!IPV4.test(override)) {
      throw new Error(`CUP_LAN_IP must be an IPv4 address or "off", got "${override}".`);
    }
    return override;
  }
  const address = await primaryInterfaceAddress();
  return address !== undefined && PRIVATE_IPV4.test(address) ? address : undefined;
}

/**
 * The local address of the interface that carries the default route. Connecting a
 * UDP socket sends nothing; it only makes the operating system choose the route.
 * 192.0.2.1 is a documentation address (RFC 5737) that is never contacted.
 */
function primaryInterfaceAddress() {
  return new Promise((resolve) => {
    const socket = createSocket("udp4");
    const finish = (address) => {
      socket.close();
      resolve(address);
    };
    socket.once("error", () => finish(undefined));
    socket.connect(53, "192.0.2.1", () => finish(socket.address().address));
  });
}
