import type { NextConfig } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";

async function siteConfig(): Promise<NextConfig> {
  vi.resetModules();
  return (await import("../../next.config")).default;
}

afterEach(() => vi.unstubAllEnvs());

describe("what the page is told, so that nothing on the backgrounds or in front of them moves in the browser tests", () => {
  const told = async (): Promise<string | undefined> => (await siteConfig()).env?.NEXT_PUBLIC_STILL;

  it("goes by the switch", async () => {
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

  it("sends no picture anywhere else: the pictures themselves stand still", async () => {
    vi.stubEnv("STILL_BACKGROUNDS", "on");
    expect((await siteConfig()).rewrites).toBeUndefined();
  });
});
