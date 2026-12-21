// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CupBranch } from "../../components/cup/CupBranch";
import { cupTexts } from "../../lib/cup/texts";

/**
 * Where the cup's branch is drawn on the wheel, in the wheel's own units: the
 * plate, the shaft to the centre and the dotted orbit, for each width of the
 * desktop lobby. The numbers are the prototype's.
 */

afterEach(cleanup);

const number = (element: Element, name: string): number => Number(element.getAttribute(name));

describe("the cup's branch on the wheel", () => {
  it("draws its plate, shaft and orbit where the prototype has them", () => {
    render(
      <CupBranch
        place="wheel"
        view={{ value: { kind: "text", text: "Live" }, live: true, spoken: "Weekly Cup. Live" }}
        t={cupTexts("en")}
        now={() => 0}
        onOpen={() => undefined}
      />
    );
    const drawn = [...document.querySelectorAll("svg g[data-size]")].map((group) => {
      const [plate, ring] = [...group.querySelectorAll("circle")].slice(1);
      const shaft = group.querySelector("line")!;
      return {
        size: group.getAttribute("data-size"),
        plate: [number(plate!, "cx"), number(plate!, "cy"), number(plate!, "r")],
        ring: number(ring!, "r"),
        shaft: [number(shaft, "x1"), number(shaft, "x2"), number(shaft, "y1"), number(shaft, "y2")],
        orbit: group.querySelector("path")!.getAttribute("d")
      };
    });
    expect(drawn).toEqual([
      { size: "wide", plate: [-98, 250, 80], ring: 71, shaft: [140, -9, 250, 250], orbit: "M -45.1 434.4 A 348 348 0 0 1 -45.1 65.6" },
      { size: "narrow", plate: [-78, 250, 62], ring: 53, shaft: [140, -7, 250, 250], orbit: "M -28.2 423.8 A 328 328 0 0 1 -28.2 76.2" },
      { size: "tight", plate: [-51, 250, 45], ring: 36, shaft: [140, -2, 250, 250], orbit: "M -5.3 409.5 A 301 301 0 0 1 -5.3 90.5" }
    ]);
    const button = document.querySelector<HTMLElement>("button.cupBranchWheel")!;
    const box = (size: string) => ["x", "y", "d"].map((part) => button.style.getPropertyValue(`--cup-${size}-${part}`));
    expect([box("wide"), box("narrow"), box("tight")]).toEqual([
      ["-35.60%", "34.00%", "32.00%"],
      ["-28.00%", "37.60%", "24.80%"],
      ["-19.20%", "41.00%", "18.00%"]
    ]);
  });
});
