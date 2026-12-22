import { describe, expect, it, vi } from "vitest";

import { ReloadGate } from "../../lib/pwa/reloadGate";

describe("the reload gate", () => {
  it("is shut until the shell says the place is free, and where it is not", () => {
    const gate = new ReloadGate();
    expect(gate.isOpen()).toBe(false);
    expect(gate.getPlace()).toBe("unknown");
    gate.setPlace("free");
    expect(gate.isOpen()).toBe(true);
    gate.setPlace("busy");
    expect(gate.isOpen()).toBe(false);
  });

  it("is held shut by everything open over a free place, each letting go once", () => {
    const gate = new ReloadGate();
    gate.setPlace("free");
    const [first, second] = [gate.hold(), gate.hold()];
    first();
    first();
    expect(gate.isOpen()).toBe(false);
    second();
    expect(gate.isOpen()).toBe(true);
  });

  it("runs what waits once: at once when open, else when the player is back and nothing is open", () => {
    const gate = new ReloadGate();
    const run = vi.fn();
    gate.setPlace("busy");
    gate.whenOpen(run);
    const release = gate.hold();
    gate.setPlace("free");
    expect(run).not.toHaveBeenCalled();
    release();
    gate.setPlace("free");
    expect(run).toHaveBeenCalledTimes(1);
    gate.whenOpen(run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("forgets what waits when told so", () => {
    const gate = new ReloadGate();
    const run = vi.fn();
    gate.whenOpen(run);
    gate.whenOpen(null);
    gate.setPlace("free");
    expect(run).not.toHaveBeenCalled();
  });
});
