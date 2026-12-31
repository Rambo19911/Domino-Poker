import { describe, expect, it } from "vitest";

import { capabilitiesOf } from "../../lib/live/browserConnection";

describe("what HELLO names", () => {
  it("names the league always, the cup and Classic Domino each only when the build has it on", () => {
    expect(capabilitiesOf(false, false, false)).toEqual({ capabilities: ["league1"] });
    expect(capabilitiesOf(true, false, false)).toEqual({ capabilities: ["cup1", "league1"] });
    expect(capabilitiesOf(false, true, false)).toEqual({ capabilities: ["classic1", "league1"] });
    expect(capabilitiesOf(true, true, false)).toEqual({ capabilities: ["cup1", "classic1", "league1"] });
  });

  it("names All Fives beside Classic Domino, whose rooms it is played in", () => {
    expect(capabilitiesOf(false, true, true)).toEqual({ capabilities: ["classic1", "fives1", "league1"] });
  });
});
