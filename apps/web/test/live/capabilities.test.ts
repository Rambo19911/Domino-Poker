import { describe, expect, it } from "vitest";

import { capabilitiesOf } from "../../lib/live/browserConnection";

describe("what HELLO names", () => {
  it("names the cup and Classic Domino each only when the build has it on", () => {
    expect(capabilitiesOf(false, false)).toEqual({});
    expect(capabilitiesOf(true, false)).toEqual({ capabilities: ["cup1"] });
    expect(capabilitiesOf(false, true)).toEqual({ capabilities: ["classic1"] });
    expect(capabilitiesOf(true, true)).toEqual({ capabilities: ["cup1", "classic1"] });
  });
});
