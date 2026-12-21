// Where the e2e servers listen. playwright.config.ts starts them on these ports and the
// specs talk to them here, so both read the one place. A second checkout that runs beside
// another one moves them through the environment; without it they are the ones CI uses:
// web 3000, game server 4000.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const webPort = Number(process.env.E2E_WEB_PORT ?? 3000);
export const serverPort = Number(process.env.E2E_SERVER_PORT ?? 4000);
export const serverOrigin = `http://127.0.0.1:${serverPort}`;
