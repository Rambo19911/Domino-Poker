// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GlassSlider, GlassSwitch } from "../components/GlassControls";

afterEach(cleanup);

describe("GlassSlider", () => {
  it("is a labelled slider that reports the new value", () => {
    const seen: string[] = [];
    const onChange = vi.fn((e: { target: HTMLInputElement }) => seen.push(e.target.value));
    render(<GlassSlider aria-label="Music" min={0} max={1} step={0.1} value={0.5} onChange={onChange} />);
    const slider = screen.getByRole("slider", { name: "Music" }) as HTMLInputElement;
    expect(slider.value).toBe("0.5");
    fireEvent.change(slider, { target: { value: "0.8" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(["0.8"]);
  });

  it("places the glass knob at the value's share of the track", () => {
    const { container } = render(<GlassSlider aria-label="Depth" min={2} max={60} value={31} onChange={() => {}} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.getPropertyValue("--f")).toBe("0.5");
    expect(container.querySelector(".lgKnob")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps the knob inside the track for out-of-range values and passes disabled on", () => {
    const { container } = render(<GlassSlider aria-label="X" min={0} max={10} value={14} disabled onChange={() => {}} />);
    expect((container.firstElementChild as HTMLElement).style.getPropertyValue("--f")).toBe("1");
    expect((screen.getByRole("slider") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("GlassSwitch", () => {
  it("is a checkbox named by its label that toggles", () => {
    const onChange = vi.fn();
    render(
      <label>
        <span>All sounds</span>
        <GlassSwitch checked={false} onChange={onChange} />
      </label>
    );
    const box = screen.getByRole("checkbox", { name: "All sounds" });
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("shows its state and can be disabled", () => {
    render(<GlassSwitch aria-label="Music" checked disabled onChange={() => {}} />);
    const box = screen.getByRole("checkbox", { name: "Music" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
  });
});
