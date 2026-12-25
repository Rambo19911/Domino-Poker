import type { NextConfig } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";

const SCREENS = ["lobby", "mp-lobby", "sp-room", "mp-room"];

async function siteConfig(): Promise<NextConfig> {
  vi.resetModules();
  return (await import("../../next.config")).default;
}

/** Where the site sends a request for a picture, and what it answers there. */
async function rewrites(): Promise<readonly unknown[]> {
  const all = await (await siteConfig()).rewrites!();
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

describe("what the page is told, so that nothing in front of the backgrounds moves either", () => {
  const told = async (): Promise<string | undefined> => (await siteConfig()).env?.NEXT_PUBLIC_STILL;

  it("goes by the same switch", async () => {
    vi.stubEnv("STILL_BACKGROUNDS", "");
    expect(await told()).toBe("off");
    vi.stubEnv("STILL_BACKGROUNDS", "on");
    expect(await told()).toBe("on");
  });

  it("is never on in a production build, whatever the environment says", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STILL_BACKGROUNDS", "on");
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    // Said, not left out: Next takes a NEXT_PUBLIC_ word from the environment when the config is silent.
    expect(await told()).toBe("off");
  });
});
