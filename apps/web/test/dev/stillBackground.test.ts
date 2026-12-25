import { afterEach, describe, expect, it, vi } from "vitest";

const SCREENS = ["lobby", "mp-lobby", "sp-room", "mp-room"];

/** Where the site sends a request for a picture, and what it answers there. */
async function rewrites(): Promise<readonly unknown[]> {
  vi.resetModules();
  const { default: config } = await import("../../next.config");
  const all = await config.rewrites!();
  return Array.isArray(all) ? all : (all.beforeFiles ?? []);
}

async function picture(screen: string): Promise<Response> {
  const { GET } = await import("../../app/dev/still-background/[screen]/route");
  return GET(new Request(`http://localhost/dev/still-background/${screen}`), { params: Promise.resolve({ screen }) });
}

afterEach(() => vi.unstubAllEnvs());

describe("the still backgrounds of the browser tests", () => {
  it.each(SCREENS)("%s is the game's own picture with its motion stopped", async (screen) => {
    const answer = await picture(screen);
    expect(answer.headers.get("content-type")).toBe("image/svg+xml");
    const svg = await answer.text();
    expect(svg).toMatch(/^<svg /u);
    expect(svg).toMatch(/<style>\*\{animation-play-state:paused!important\}<\/style><\/svg>\s*$/u);
  });

  it("nothing else is read from the disk", async () => {
    expect((await picture("../../../package")).status).toBe(404);
  });

  it("are asked for only where they are turned on", async () => {
    vi.stubEnv("STILL_BACKGROUNDS", "");
    expect(await rewrites()).toEqual([]);
    vi.stubEnv("STILL_BACKGROUNDS", "on");
    expect(await rewrites()).toHaveLength(1);
  });

  it("never reach the public site, even with the switch left on", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STILL_BACKGROUNDS", "on");
    expect(await rewrites()).toEqual([]);
    expect((await picture("lobby")).status).toBe(404);
  });
});
