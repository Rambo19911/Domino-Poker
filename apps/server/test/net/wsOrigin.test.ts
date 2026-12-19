import { describe, expect, it } from "vitest";

import {
  buildOriginAllowList,
  createRefusedOriginLog,
  isUpgradeOriginAllowed
} from "../../src/net/wsOrigin.js";

describe("isUpgradeOriginAllowed (cross-site WebSocket hijacking guard)", () => {
  const production = buildOriginAllowList([], false);

  it("allows a request without an Origin header (non-browser clients: tools, bots, tests)", () => {
    expect(isUpgradeOriginAllowed(undefined, production)).toBe(true);
  });

  it("allows the live game origin even when WEB_ORIGIN is not configured", () => {
    expect(isUpgradeOriginAllowed("https://domino-poker.com", production)).toBe(true);
    expect(isUpgradeOriginAllowed("https://www.domino-poker.com", production)).toBe(true);
  });

  it("refuses a foreign origin", () => {
    expect(isUpgradeOriginAllowed("https://evil.example", production)).toBe(false);
  });

  it("refuses the opaque `null` origin, even when someone configured it", () => {
    expect(isUpgradeOriginAllowed("null", production)).toBe(false);
    expect(isUpgradeOriginAllowed("null", buildOriginAllowList(["null"], false))).toBe(false);
  });

  it("refuses a present but empty Origin header, even when a configured entry is blank", () => {
    expect(isUpgradeOriginAllowed("", production)).toBe(false);
    expect(isUpgradeOriginAllowed("", buildOriginAllowList([" ", "/"], false))).toBe(false);
  });

  it("compares scheme, host and port exactly", () => {
    expect(isUpgradeOriginAllowed("http://domino-poker.com", production)).toBe(false);
    expect(isUpgradeOriginAllowed("https://domino-poker.com:8443", production)).toBe(false);
    expect(isUpgradeOriginAllowed("https://domino-poker.com.evil.example", production)).toBe(false);
    expect(isUpgradeOriginAllowed("https://evil-domino-poker.com", production)).toBe(false);
  });

  it("ignores case and a trailing slash, on both the header and the configured entry", () => {
    const list = buildOriginAllowList([" HTTPS://LocalHost:8443/ "], false);
    expect(isUpgradeOriginAllowed("https://localhost:8443", list)).toBe(true);
    expect(isUpgradeOriginAllowed("HTTPS://DOMINO-POKER.COM/", production)).toBe(true);
  });

  it("allows every configured WEB_ORIGIN entry (Docker test environment and its LAN address)", () => {
    const docker = buildOriginAllowList(["https://localhost:8443", "https://192.168.1.20:8443"], false);
    expect(isUpgradeOriginAllowed("https://localhost:8443", docker)).toBe(true);
    expect(isUpgradeOriginAllowed("https://192.168.1.20:8443", docker)).toBe(true);
    expect(isUpgradeOriginAllowed("https://192.168.1.21:8443", docker)).toBe(false);
  });

  it("allows any loopback origin in development, as the HTTP CORS rule does, and not in production", () => {
    const dev = buildOriginAllowList([], true);
    expect(isUpgradeOriginAllowed("http://127.0.0.1:3000", dev)).toBe(true);
    expect(isUpgradeOriginAllowed("http://localhost:3005", dev)).toBe(true);
    expect(isUpgradeOriginAllowed("http://127.0.0.1:3000", production)).toBe(false);
    expect(isUpgradeOriginAllowed("https://evil.example", dev)).toBe(false);
  });
});

describe("createRefusedOriginLog", () => {
  it("writes one line per refusal with the origin and nothing else", () => {
    const lines: string[] = [];
    const log = createRefusedOriginLog((line) => lines.push(line), () => 0);

    log("https://evil.example");

    expect(lines).toEqual([
      '[gateway] refused WebSocket upgrade: origin "https://evil.example" is not allowed'
    ]);
  });

  it("cuts the origin to 100 characters", () => {
    const lines: string[] = [];
    const log = createRefusedOriginLog((line) => lines.push(line), () => 0);
    const long = `https://${"a".repeat(200)}.example`;

    log(long);

    expect(lines[0]).toContain(`"${long.slice(0, 100)}"`);
    expect(lines[0]).not.toContain(long.slice(0, 101));
  });

  it("stops writing after a burst and reports how many refusals it skipped once time passes", () => {
    const lines: string[] = [];
    let now = 0;
    const log = createRefusedOriginLog((line) => lines.push(line), () => now);

    for (let i = 0; i < 25; i += 1) {
      log("https://evil.example");
    }
    expect(lines).toHaveLength(10);

    // Exactly one more line per 6 seconds.
    now += 6_000;
    log("https://evil.example");
    log("https://evil.example");

    expect(lines).toHaveLength(11);
    expect(lines[10]).toBe(
      '[gateway] refused WebSocket upgrade: origin "https://evil.example" is not allowed' +
        " (15 earlier refusals not logged)"
    );
    now += 6_000;
    log("https://evil.example");
    expect(lines[11]).toBe(
      '[gateway] refused WebSocket upgrade: origin "https://evil.example" is not allowed' +
        " (1 earlier refusals not logged)"
    );
    now += 6_000;
    log("https://evil.example");
    expect(lines[12]).not.toContain("not logged");
  });
});
