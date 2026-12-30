// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { moveLids, SHUT, sightOf } from "../../lib/eye/lids";
import { moment } from "../../lib/eye/moment";
import { letMove, moveNothing, moving } from "../teams/moving";

beforeEach(letMove);
afterEach(moveNothing);

const heightsOf = (element: Element) => moving().find((one) => one.element === element)!.frames.map(({ offset, transform }) => [offset, Number(/scaleY\(([\d.]+)\)/u.exec(String(transform))![1])] as const);

it("what is seen between the lids stands still while they open", () => {
  const sight = sightOf(60, []);
  const over = moment((timed) => moveLids(timed, sight, [[0, SHUT], [120, 1], [300, 1], [380, SHUT]]), () => undefined);
  const [lids, inside] = [heightsOf(sight.lids), heightsOf(sight.inside)];
  expect(inside.map(([offset]) => offset)).toEqual(lids.map(([offset]) => offset));
  for (const [nth, [, high]] of lids.entries()) expect(high * inside[nth]![1]).toBeCloseTo(1, 1);
  expect([lids[0]![1], Math.max(...lids.map(([, high]) => high)), lids.at(-1)![1]]).toEqual([SHUT, 1, SHUT]);
  over.end();
});

it("a moment leaves the table as it was once, whether it is called off or comes to its end", async () => {
  const putBack = vi.fn();
  const one = moment((timed) => timed(document.createElement("i"), [{ at: 0, opacity: 0 }, { at: 100, opacity: 1 }]), putBack);
  const [motion] = moving();
  expect(putBack).not.toHaveBeenCalled();
  one.end();
  motion!.end();
  await one.over;
  one.end();
  expect([putBack.mock.calls.length, moving().length]).toEqual([1, 0]);
});
