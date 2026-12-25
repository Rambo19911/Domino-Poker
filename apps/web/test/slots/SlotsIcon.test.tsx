// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SlotsIcon } from "../../components/SlotsDialog";

const icon = (): HTMLElement => render(<SlotsIcon />).container.querySelector<HTMLElement>(".slotsAssetIcon")!;
const file = readFileSync(join(import.meta.dirname, "../../public/assets/icons/lucky777.svg"), "utf8");

describe("the slots icon", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("is made of all the pieces its file has, one after another", () => {
    const [, , width, height] = /viewBox="([^"]+)"/u.exec(file)![1]!.split(" ").map(Number);
    const pieces = [...icon().querySelectorAll<HTMLElement>(".slotsAssetPiece")].map((piece) => piece.style.getPropertyValue("--nth"));
    expect(pieces).toEqual(Array.from({ length: width! / height! }, (_, nth) => String(nth)));
    expect(pieces).toHaveLength(6);
  });

  it("is not read out: the button has the name", () => {
    expect(icon().getAttribute("aria-hidden")).toBe("true");
  });

  it("stands still in the browser tests", () => {
    expect(icon().dataset.motion).toBe("on");
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    expect(icon().dataset.motion).toBe("off");
  });
});
