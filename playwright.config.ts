import { defineConfig, devices } from "@playwright/test";
import { serverOrigin, serverPort, webPort } from "./tests/e2e/ports";

// A second checkout that runs beside another one moves the two servers (tests/e2e/ports.ts)
// and names its own browser through the environment. Without it CI's Playwright Chromium runs.
const chromiumPath = process.env.PW_CHROMIUM_PATH;

// The client asks for the Weekly Cup only when it is built with the cup on. So the
// cup's specs run in a run of their own, CUP_E2E=1, against a client built with the
// cup on and with the server's answers mocked; every other spec runs without it.
const cupOn = process.env.CUP_E2E === "1";
// Classic Domino likewise: its specs run in a run of their own, CLASSIC_E2E=1, against
// a client built with it on; every other run checks that it is not there.
const classicOn = process.env.CLASSIC_E2E === "1";
// All Fives is a game of Classic Domino's module: FIVES_E2E=1 turns its two switches on, in a run with Classic on.
const fivesOn = classicOn && process.env.FIVES_E2E === "1";
// The server's side of either (Classic Domino's open rooms, the cup) needs PostgreSQL:
// a run that gives one (E2E_DATABASE_URL, e.g. a throwaway container) turns on there
// what the client has on, as a deployment does. Both together, CUP_E2E=1 CLASSIC_E2E=1,
// is the site with both games, and needs it: Classic's specs let the client ask the
// server for the cup, and a server without one leaves an error in the browser's console.
const database = classicOn || cupOn ? process.env.E2E_DATABASE_URL : undefined;
if (classicOn && cupOn && database === undefined) throw new Error("CUP_E2E=1 with CLASSIC_E2E=1 needs E2E_DATABASE_URL: the server's cup and rooms are in PostgreSQL");
// The specs read the site's registry of public pages (`apps/web/lib/publicDocuments.ts`),
// and that registry reads the same switches the client is built with (Classic Domino's
// rules page with the one, the Weekly Cup's page with the other): the specs must expect
// the pages the client under test has. The workers inherit this process's environment.
if (classicOn) process.env.NEXT_PUBLIC_CLASSIC_MODE = "on";
if (fivesOn) process.env.NEXT_PUBLIC_CLASSIC_FIVES = "on";
if (cupOn) process.env.NEXT_PUBLIC_CUP_MODE = "on";
const webEnv = {
  // Without a graphics card, as on GitHub, the moving backgrounds leave the page 8 frames a second.
  STILL_BACKGROUNDS: "on",
  // The client finds the game server on port 4000 by itself; told only when it is elsewhere.
  ...(serverPort === 4000 ? {} : { NEXT_PUBLIC_MP_WS_URL: `ws://127.0.0.1:${serverPort}/ws` }),
  ...(cupOn ? { NEXT_PUBLIC_CUP_MODE: "on" } : {}),
  ...(classicOn ? { NEXT_PUBLIC_CLASSIC_MODE: "on" } : {}),
  ...(fivesOn ? { NEXT_PUBLIC_CLASSIC_FIVES: "on" } : {})
};

// These take pictures and check nothing: they are there only for who names a directory.
const pictures = { "weekly-cup-shots": "CUP_SHOTS_DIR", "update-shots": "UPDATE_SHOTS_DIR", "public-shots": "PUBLIC_SHOTS_DIR", "season-shots": "SEASON_SHOTS" };

export default defineConfig({
  testDir: "tests/e2e",
  testIgnore: [
    ...Object.entries(pictures).flatMap(([spec, directory]) => (process.env[directory] === undefined ? [`**/${spec}.spec.ts`] : [])),
    // The longest of all: on GitHub it has machines of its own (ci.yml).
    ...(process.env.WINDOWS_APART === "1" ? ["**/windows.spec.ts"] : [])
  ],
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // GitHub's runner has no graphics card and draws several times slower than a desk computer:
  // there the limits are to catch a test that hangs, not a slow one.
  timeout: process.env.CI ? 120_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  // Of a file, not of one test: some hold nearly two hundred, and are named only when they take longer than those do.
  reportSlowTests: { max: 5, threshold: 20 * 60_000 },
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    // A browser-context option, so it goes under `contextOptions`: a bare `use.reducedMotion`
    // is no Playwright option, and the runner quietly dropped it.
    contextOptions: { reducedMotion: "reduce" },
    screenshot: "only-on-failure",
    trace: "on-first-retry"
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 720 },
        ...(chromiumPath === undefined ? {} : { launchOptions: { executablePath: chromiumPath } })
      }
    }
  ],
  // Divi serveri: multiplayer WS serveris (4000) + web klients (3000). MP smoke tests
  // izmanto reālo browser→WS→room engine ceļu; pārējie e2e lieto tikai web serveri.
  // MP serveris prasa uzbūvētu `apps/server/dist` (CI to būvē pirms Playwright soļa).
  webServer: [
    {
      command: "node --import ../../tests/e2e/many-addresses.mjs dist/index.js",
      cwd: "./apps/server",
      url: `${serverOrigin}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
      stdout: "ignore",
      stderr: "pipe",
      env: {
        HTTP_PORT: String(serverPort),
        DATABASE_URL: database ?? ":memory:",
        ...(classicOn && database !== undefined ? { CLASSIC_MODE: "on", ...(fivesOn ? { CLASSIC_FIVES: "on" } : {}) } : {}),
        ...(cupOn && database !== undefined ? { CUP_MODE: "on" } : {}),
        // The specs that register say whose address they come from (tests/e2e/newcomer.ts).
        TRUST_PROXY: "true",
        NODE_ENV: "development"
      }
    },
    {
      command: `npm run dev -- --hostname=127.0.0.1 --port=${webPort}`,
      cwd: "./apps/web",
      url: `http://127.0.0.1:${webPort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
      stdout: "ignore",
      stderr: "pipe",
      env: webEnv
    }
  ]
});
