// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CompactLobbyPanel, LobbyWheel, type LobbyBranch } from "../components/LobbyWheel";
import { getAppStrings } from "../lib/i18n";

const t = getAppStrings("en");

interface Dial {
  readonly min: number;
  readonly max: number;
  readonly value: number;
  readonly step?: number;
}

/** The wheel and the compact panel as the lobby draws them, around one dial. */
function draw(dial: Dial, { branches = [], lastPlate }: { readonly branches?: readonly LobbyBranch[]; readonly lastPlate?: ReactNode } = {}) {
  const onChange = vi.fn();
  const shared = {
    disabled: false,
    labels: t,
    dial: { label: t.roundCount, decreaseLabel: t.decreaseRounds, increaseLabel: t.increaseRounds, step: 1, ...dial, onChange },
    onStartSinglePlayer: () => undefined,
    onStartMultiplayer: () => undefined,
    branches
  };
  render(
    <>
      <LobbyWheel {...shared} />
      <CompactLobbyPanel {...shared} lastPlate={lastPlate} />
    </>
  );
  return onChange;
}

const within = (selector: string, name: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)].find((button) => button.getAttribute("aria-label") === name);
  if (!found) throw new Error(`no "${name}" in ${selector}`);
  return found;
};

/** The arc, measured as a 500 px wheel, and the pointer's place on it at an angle (270 is straight up). */
function arcAt(degrees: number): { readonly svg: SVGSVGElement; readonly at: { clientX: number; clientY: number; pointerId: number } } {
  const svg = document.querySelector<SVGSVGElement>(".roundArcSvg");
  if (!svg) throw new Error("no arc");
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 500 }) as DOMRect;
  svg.setPointerCapture = () => undefined;
  const radians = (degrees * Math.PI) / 180;
  return { svg, at: { clientX: 250 + 214 * Math.cos(radians), clientY: 250 + 214 * Math.sin(radians), pointerId: 1 } };
}

/** A press on the arc at an angle of the wheel, as a pointer would make it. */
function pressArcAt(degrees: number): void {
  const { svg, at } = arcAt(degrees);
  fireEvent.pointerDown(svg, at);
}

/** The pointer moves over the arc to an angle, pressed or not. */
function moveArcTo(degrees: number): void {
  const { svg, at } = arcAt(degrees);
  fireEvent.pointerMove(svg, at);
}

afterEach(cleanup);

describe("the wheel's dial of rounds", () => {
  it("says its range and value on the arc and on the compact slider", () => {
    draw({ min: 1, max: 50, value: 7 });
    const svg = document.querySelector(".roundArcSvg");
    expect(svg?.getAttribute("role")).toBe("slider");
    expect(svg?.getAttribute("aria-label")).toBe(t.roundCount);
    expect([svg?.getAttribute("aria-valuemin"), svg?.getAttribute("aria-valuemax"), svg?.getAttribute("aria-valuenow")]).toEqual(["1", "50", "7"]);
    expect(document.querySelector(".roundArcValue")?.textContent).toBe("7");
    expect(document.querySelector(".roundArcLabel")?.textContent).toBe(t.roundCount);
    const range = document.querySelector<HTMLInputElement>("#compact-single-player-round-count");
    expect([range?.min, range?.max, range?.value]).toEqual(["1", "50", "7"]);
    expect(document.querySelector(".compactRoundHeader output")?.textContent).toBe("7");
  });

  it("has no row of plates under the compact buttons while no branch is one", () => {
    draw({ min: 1, max: 31, value: 7 });
    expect(document.querySelector(".compactMultiplayerButton")).not.toBeNull();
    expect(document.querySelector(".lobbyPlates")).toBeNull();
  });

  it("has what is no branch as the last plate of that row, and nowhere on the wheel", () => {
    const plate = { id: "one", compact: "plate" as const, render: (place: string) => <i>{place}</i> };
    draw({ min: 1, max: 31, value: 7 }, { branches: [plate], lastPlate: <b>last</b> });
    expect(document.querySelector(".lobbyPlates")?.innerHTML).toBe("<i>compact</i><b>last</b>");
    expect(document.querySelector(".modeWheel b")).toBeNull();
    cleanup();
    draw({ min: 1, max: 31, value: 7 }, { lastPlate: <b>last</b> });
    expect(document.querySelector(".lobbyPlates")?.innerHTML).toBe("<b>last</b>");
  });

  it("steps by one from the arc's buttons, the compact buttons and the arrow keys", () => {
    const onChange = draw({ min: 1, max: 50, value: 7 });
    fireEvent.click(within(".roundArcSelector", t.increaseRounds));
    fireEvent.click(within(".roundArcSelector", t.decreaseRounds));
    fireEvent.click(within(".compactRoundSelector", t.increaseRounds));
    fireEvent.click(within(".compactRoundSelector", t.decreaseRounds));
    const svg = document.querySelector(".roundArcSvg") as Element;
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "ArrowUp" });
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    fireEvent.keyDown(svg, { key: "ArrowDown" });
    expect(onChange.mock.calls.map(([value]) => value)).toEqual([8, 6, 8, 6, 8, 8, 6, 6]);
  });

  it("stops at its ends", () => {
    draw({ min: 1, max: 50, value: 1 });
    expect(within(".roundArcSelector", t.decreaseRounds).disabled).toBe(true);
    expect(within(".compactRoundSelector", t.decreaseRounds).disabled).toBe(true);
    expect(within(".roundArcSelector", t.increaseRounds).disabled).toBe(false);
    cleanup();
    const onChange = draw({ min: 1, max: 50, value: 50 });
    expect(within(".roundArcSelector", t.increaseRounds).disabled).toBe(true);
    expect(within(".compactRoundSelector", t.increaseRounds).disabled).toBe(true);
    fireEvent.keyDown(document.querySelector(".roundArcSvg") as Element, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith(50);
  });

  it("takes the value under a press on the arc, rounded to a whole round", () => {
    const onChange = draw({ min: 1, max: 50, value: 7 });
    pressArcAt(270);
    expect(onChange).toHaveBeenLastCalledWith(26);
    pressArcAt(214);
    expect(onChange).toHaveBeenLastCalledWith(1);
    pressArcAt(326);
    expect(onChange).toHaveBeenLastCalledWith(50);
    pressArcAt(180);
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it("follows the pointer along the arc while it is pressed, and not before or after", () => {
    const onChange = draw({ min: 1, max: 50, value: 7 });
    moveArcTo(326);
    expect(onChange).not.toHaveBeenCalled();
    pressArcAt(214);
    moveArcTo(270);
    expect(onChange).toHaveBeenLastCalledWith(26);
    moveArcTo(326);
    expect(onChange).toHaveBeenLastCalledWith(50);
    for (const letGo of [fireEvent.pointerUp, fireEvent.pointerCancel]) {
      onChange.mockClear();
      pressArcAt(214);
      letGo(document.querySelector(".roundArcSvg") as Element);
      onChange.mockClear();
      moveArcTo(270);
      expect(onChange).not.toHaveBeenCalled();
    }
  });

  it("fills the arc up to its value, and leaves it bare at the lowest", () => {
    draw({ min: 1, max: 50, value: 1 });
    expect(document.querySelector(".roundArcActive")).toBeNull();
    cleanup();
    draw({ min: 0, max: 100, value: 25 });
    expect(document.querySelector(".roundArcActive")?.getAttribute("stroke-dasharray")).toBe("25.0000 100");
  });

  it("is still while the lobby is disabled: no press, no key", () => {
    const onChange = vi.fn();
    render(
      <LobbyWheel
        disabled
        labels={t}
        dial={{ label: t.roundCount, decreaseLabel: t.decreaseRounds, increaseLabel: t.increaseRounds, step: 1, min: 1, max: 50, value: 7, onChange }}
        onStartSinglePlayer={() => undefined}
        onStartMultiplayer={() => undefined}
        branches={[]}
      />
    );
    pressArcAt(270);
    fireEvent.keyDown(document.querySelector(".roundArcSvg") as Element, { key: "ArrowRight" });
    expect(onChange).not.toHaveBeenCalled();
    expect(document.querySelector(".roundArcSvg")?.getAttribute("tabindex")).toBe("-1");
  });

  it("takes the compact slider's value", () => {
    const onChange = draw({ min: 1, max: 50, value: 7 });
    fireEvent.change(document.querySelector("#compact-single-player-round-count") as Element, { target: { value: "31" } });
    expect(onChange).toHaveBeenLastCalledWith(31);
  });
});

describe("the wheel's dial with a step: Classic's points", () => {
  const POINTS = { min: 50, max: 300, step: 50 };

  it("steps by its step from the buttons and the arrow keys", () => {
    const onChange = draw({ ...POINTS, value: 100 });
    fireEvent.click(within(".roundArcSelector", t.increaseRounds));
    fireEvent.click(within(".roundArcSelector", t.decreaseRounds));
    fireEvent.click(within(".compactRoundSelector", t.increaseRounds));
    fireEvent.click(within(".compactRoundSelector", t.decreaseRounds));
    fireEvent.keyDown(document.querySelector(".roundArcSvg") as Element, { key: "ArrowRight" });
    fireEvent.keyDown(document.querySelector(".roundArcSvg") as Element, { key: "ArrowLeft" });
    expect(onChange.mock.calls.map(([value]) => value)).toEqual([150, 50, 150, 50, 150, 50]);
  });

  it("snaps a press on the arc to the nearest step, and never leaves the range", () => {
    const onChange = draw({ ...POINTS, value: 100 });
    pressArcAt(270);
    expect(onChange).toHaveBeenLastCalledWith(200);
    pressArcAt(230);
    expect(onChange).toHaveBeenLastCalledWith(100);
    pressArcAt(326);
    expect(onChange).toHaveBeenLastCalledWith(300);
    pressArcAt(350);
    expect(onChange).toHaveBeenLastCalledWith(300);
    pressArcAt(10);
    expect(onChange).toHaveBeenLastCalledWith(50);
  });

  it("gives the compact slider its step, and stops at the ends", () => {
    draw({ ...POINTS, value: 300 });
    expect(document.querySelector<HTMLInputElement>("#compact-single-player-round-count")?.step).toBe("50");
    expect(within(".roundArcSelector", t.increaseRounds).disabled).toBe(true);
    expect(within(".compactRoundSelector", t.increaseRounds).disabled).toBe(true);
  });
});
