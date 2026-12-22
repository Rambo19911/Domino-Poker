import { describe, expect, it } from "vitest";

import { spinFailureOf } from "../../components/slots/spinFailure";

const refused = (status: number, body?: unknown) => ({ ok: false as const, status, error: "x", body });

describe("spinFailureOf", () => {
  it("treats a proxy without a server like a lost network: the spin may be settled, so its id is kept", () => {
    for (const status of [0, 502, 503, 504]) expect(spinFailureOf(refused(status))).toEqual({ reason: "network" });
  });

  it("names the server's own refusals", () => {
    expect(spinFailureOf(refused(401))).toEqual({ reason: "unauthorized" });
    expect(spinFailureOf(refused(429))).toEqual({ reason: "rate_limited" });
    expect(spinFailureOf(refused(500))).toEqual({ reason: "failed" });
  });

  it("carries the server's balance when the coins do not suffice", () => {
    expect(spinFailureOf(refused(402, { balance: 120 }))).toEqual({ reason: "insufficient", balance: 120 });
    expect(spinFailureOf(refused(402))).toEqual({ reason: "insufficient" });
  });
});
