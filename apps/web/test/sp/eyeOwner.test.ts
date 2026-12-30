// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { hasEyeNow } from "../../lib/sp/eyeOwner";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";

/** Who begins a game against the computer with Crystal Eye. */

const MEMBER = ["slam.lightning", "reward.eye.crystal"];
const online = (isOnline: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(isOnline);

afterEach(() => vi.restoreAllMocks());

describe("Crystal Eye in a game that begins now", () => {
  it("is there for a member of a team that has it, on a page with a connection", () => {
    online(true);
    expect(hasEyeNow(MEMBER, ALL_ON)).toBe(true);
  });

  it.each([
    ["a guest", []],
    ["a member of a team that has not got so far", ["slam.lightning", "reward.theme.crystal-cave"]],
    ["who it is not known of yet", null]
  ])("is not there for %s", (_, owned) => {
    online(true);
    expect(hasEyeNow(owned, ALL_ON)).toBe(false);
  });

  it("is not there on a page without a connection", () => {
    online(false);
    expect(hasEyeNow(MEMBER, ALL_ON)).toBe(false);
  });

  it("is not there while it is switched off, nor before that is known; another part that is off does not matter", () => {
    online(true);
    const off = (key: string): Switches => ({ isSettled: true, isOn: (one) => one !== key });
    expect([off("crystalEye"), { ...ALL_ON, isSettled: false }, off("crystal")].map((switches) => hasEyeNow(MEMBER, switches))).toEqual([false, false, true]);
  });
});
