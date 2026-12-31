// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { Mover } from "../../lib/slam/mover";

const STYLES = join(import.meta.dirname, "../../styles");

afterEach(() => {
  document.body.innerHTML = "";
});

it("says of an element that it is thrown about, for the light on a frozen hand, and leaves no trace of it", () => {
  document.body.innerHTML = '<span class="frozenHand"><span class="frozenTile"></span></span>';
  const drawn = document.body.innerHTML;
  const tile = document.querySelector<HTMLElement>(".frozenTile")!;
  const mover = new Mover(tile, { x: 0, y: 0 });
  mover.move({ x: 4, y: 2, turn: 5, scale: 1.1 });
  expect(document.querySelector(".frozenHand:has(> .frozenTile[data-thrown])")).not.toBeNull();
  mover.putBack();
  expect(document.body.innerHTML).toBe(drawn);
});

it("no style asks for what stands in an element's own style: then every such change is one for all that the rule is about", () => {
  const asking = readdirSync(STYLES).filter((file) => file.endsWith(".css") && /:has\([^)]*\[style/u.test(readFileSync(join(STYLES, file), "utf8")));
  expect(asking).toEqual([]);
});
