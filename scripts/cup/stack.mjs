// npm run cup:up | cup:down | cup:reset | cup:near | cup:fill | cup:short - the Docker test environment (deploy/DOCKER.md).

import { spawnSync } from "node:child_process";

import {
  DB_VOLUME,
  ROOT_CERTIFICATE_PATH,
  adminOrigin,
  composeFile,
  gameOrigin,
  helperOrigin,
  lanAddress,
  seedFile
} from "./env.mjs";

/** Runs docker. With `quiet`, its output is shown only when it fails. */
function docker(args, { env = process.env, quiet = false } = {}) {
  const result = spawnSync("docker", args, {
    stdio: quiet ? "pipe" : "inherit",
    encoding: "utf8",
    env
  });
  if (result.error) {
    throw new Error(`Could not run docker: ${result.error.message}`);
  }
  if (result.status !== 0) {
    if (quiet) {
      process.stderr.write(`${result.stdout}${result.stderr}`);
    }
    throw new Error(`docker ${args.join(" ")} exited with code ${result.status}.`);
  }
}

function compose(args, { lan, quiet = false } = {}) {
  // The Compose file derives every LAN-dependent value from this one variable.
  docker(["compose", "--file", composeFile, ...args], {
    env: { ...process.env, CUP_LAN_IP: lan ?? "" },
    quiet
  });
}

/**
 * Builds, starts, waits until every service reports healthy, then seeds the test
 * accounts. Running it again rebuilds only what changed and seeds nothing twice.
 */
async function up() {
  const lan = await lanAddress();
  compose(["up", "--detach", "--build", "--wait", "--remove-orphans"], { lan });
  // Compose does not notice an edit to the mounted Caddyfile, so a running Caddy would
  // keep the old routes. A reload with an unchanged file does nothing: open game
  // connections survive a repeated cup:up.
  compose(
    ["exec", "--no-TTY", "caddy", "caddy", "reload", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"],
    { lan, quiet: true }
  );
  compose(["exec", "--no-TTY", "server", "node", "/cup/seed.mjs"], { lan });

  const lines = [
    "",
    "Docker test environment is up.",
    `  Game:   ${gameOrigin()}`,
    `  Admin:  ${adminOrigin()}`,
    `  Health: ${helperOrigin()}/health`,
    `  Test accounts: ${seedFile}`
  ];
  if (lan === undefined) {
    lines.push("  Phone:  no LAN address found (set CUP_LAN_IP to choose one).");
  } else {
    lines.push(
      `  Phone:  ${gameOrigin(lan)}`,
      `          first install the certificate from ${helperOrigin(lan)}${ROOT_CERTIFICATE_PATH}`
    );
  }
  lines.push("  The browser warns about the certificate until it is trusted: deploy/DOCKER.md");
  console.log(lines.join("\n"));
}

/** Stops and removes the containers. The database and Caddy's certificates stay. */
function down() {
  compose(["down", "--remove-orphans"]);
}

/** `down`, then drops the database volume. Caddy's certificate authority stays. */
function reset() {
  down();
  // --force: a volume that does not exist (never started, already reset) is not an error.
  docker(["volume", "rm", "--force", DB_VOLUME]);
  console.log(`Removed the database volume ${DB_VOLUME}. The next cup:up starts empty.`);
}

/**
 * Runs one of the test environment's own tools inside the `server` container,
 * with the argument it was given; the tool checks it. Only this test environment
 * has such commands, and the server has no part in them: each tool refuses to
 * run without CUP_TEST_ENVIRONMENT=docker, which only this function sets.
 * - near:  brings the start of the cup that is open for registration near (scripts/cup/near.mjs)
 * - fill:  adds test accounts to the current cup's field (scripts/cup/fill.mjs)
 * - short: makes the stages of the running cup that are not drawn yet short (scripts/cup/short.mjs)
 */
const inServer = (tool) => () =>
  compose(["exec", "--no-TTY", "--env", "CUP_TEST_ENVIRONMENT=docker", "server", "node", `/cup/${tool}.mjs`, ...process.argv.slice(3, 4)]);

const commands = { up, down, reset, near: inServer("near"), fill: inServer("fill"), short: inServer("short") };
const name = process.argv[2] ?? "";
if (!Object.hasOwn(commands, name)) {
  console.error(`Usage: node scripts/cup/stack.mjs <${Object.keys(commands).join("|")}>`);
  process.exit(2);
}
try {
  await commands[name]();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
