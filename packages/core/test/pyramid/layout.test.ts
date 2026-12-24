import { expect, it } from "vitest";
import { COVERS } from "../../src/pyramid";

it("two tiles of the next row lie on every tile, and nothing lies on the bottom row", () => {
  expect(COVERS).toHaveLength(28);
  expect(COVERS.slice(0, 6)).toEqual([[1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9]]);
  expect(COVERS[20]).toEqual([26, 27]);
  expect(COVERS.slice(21)).toEqual([[], [], [], [], [], [], []]);
});
