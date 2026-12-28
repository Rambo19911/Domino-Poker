import { smallCrest } from "@domino-poker/shared";
import { expect, it } from "vitest";

import { crestAddress } from "../../lib/teams/crest";

const CODE = "8-11-3-7-9-6-v1";

it.each([
  [24, smallCrest(CODE), 96],
  [34, smallCrest(CODE), 96],
  [35, CODE, 96],
  [48, CODE, 96],
  [49, CODE, 256],
  [128, CODE, 256],
  [512, CODE, 1024],
  // There is no larger picture.
  [700, CODE, 1024]
])("asks for a crest %i px wide as %s, in the picture of %i px", (width, code, size) => {
  expect(new URL(crestAddress(CODE, width)).pathname + new URL(crestAddress(CODE, width)).search).toBe(`/teams/crest/${code}?s=${size}`);
});

it("has less on it where it is small", () => {
  expect(smallCrest(CODE)).not.toBe(CODE);
});
