import { expect, it } from "vitest";

import { wordsOf } from "../../lib/parcels/words";

it("takes a line apart by words and letters, and each takes its turn, the spaces too", () => {
  const words = wordsOf("Uz mēnesi 👩‍🚀");
  expect(words.map((letters) => letters.map(({ sign }) => sign).join(""))).toEqual(["Uz", "mēnesi", "👩‍🚀"]);
  expect(words.flatMap((letters) => letters.map(({ nth }) => nth))).toEqual([0, 1, 3, 4, 5, 6, 7, 8, 10]);
});
