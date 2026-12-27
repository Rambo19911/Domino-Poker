// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TableControls } from "../components/ui/TableControls";
import { getAppStrings } from "../lib/i18n";
import type { AudioSettings } from "../lib/useAudioSettings";

const labels = getAppStrings("en");
const onRules = vi.fn();
const onExit = vi.fn();
const play = vi.fn();

/** The corner of a table, with a sound that can be muted, and something of the table beside it. */
function Corner({ exitLabel }: { readonly exitLabel?: string }) {
  const [isMuted, setMuted] = useState(false);
  const audio = { isMuted, isMusicEnabled: true, musicVolume: 0.5, effectsVolume: 0.7, play, toggleMute: () => setMuted(!isMuted) } as unknown as AudioSettings;
  return (
    <>
      <button type="button">5-4</button>
      <TableControls audio={audio} labels={labels} onRules={onRules} exitLabel={exitLabel} onExit={onExit} />
    </>
  );
}

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const panel = (): HTMLElement | null => document.querySelector(".soundPanel");
/** The buttons as they stand: the name of each and its sign. */
const corner = (): (string | null | undefined)[][] =>
  [...document.querySelectorAll<HTMLElement>(".safeControls > button, .safeControls > .soundMenu > button")].map((one) => [one.getAttribute("aria-label"), one.querySelector<HTMLElement>(".reliefIcon")?.dataset.icon]);

const focus = (element: HTMLElement): void => act(() => element.focus());

/** The sound's panel, opened from its button with the keyboard on it. */
function openPanel(): HTMLElement {
  focus(button("Sound settings"));
  fireEvent.click(button("Sound settings"));
  return panel()!;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("the corner of a table", () => {
  it("has the sound, the rules and the way out, in this order, each with its name and its sign", () => {
    render(<Corner />);
    expect(corner()).toEqual([["Sound settings", "sound"], ["Game rules", "help"], ["Exit", "exit"]]);
    fireEvent.click(button("Game rules"));
    expect([onRules.mock.calls.length, onExit.mock.calls.length]).toEqual([1, 0]);
    fireEvent.click(button("Exit"));
    expect([onRules.mock.calls.length, onExit.mock.calls.length]).toEqual([1, 1]);
  });

  it("calls the way out what it is at this table", () => {
    render(<Corner exitLabel="Close room" />);
    expect(corner().map(([name]) => name)).toEqual(["Sound settings", "Game rules", "Close room"]);
  });
});

describe("the sound's panel", () => {
  it("opens and closes from its button, which says so and clicks", () => {
    render(<Corner />);
    const sound = button("Sound settings");
    expect([panel(), sound.getAttribute("aria-expanded")]).toEqual([null, "false"]);
    fireEvent.click(sound);
    expect([within(panel()!).getAllByRole("checkbox").length, sound.getAttribute("aria-expanded")]).toEqual([2, "true"]);
    fireEvent.pointerDown(sound);
    fireEvent.click(sound);
    expect([panel(), sound.getAttribute("aria-expanded")]).toEqual([null, "false"]);
    expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
  });

  it("stays while it is used, and the button shows that all sounds are off", () => {
    render(<Corner />);
    const [all] = within(openPanel()).getAllByRole("checkbox");
    fireEvent.pointerDown(all!);
    focus(all!);
    fireEvent.click(all!);
    expect(panel()).not.toBeNull();
    expect(corner()[0]).toEqual(["All sounds muted", "sound_off"]);
  });

  it("closes by Escape and by no other key, and the keyboard is on its button again", () => {
    render(<Corner />);
    const [all] = within(openPanel()).getAllByRole("checkbox");
    focus(all!);
    fireEvent.keyDown(all!, { key: "a" });
    expect(panel()).not.toBeNull();
    fireEvent.keyDown(all!, { key: "Escape" });
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(button("Sound settings"));
  });

  it("leaves the keyboard where it is when Escape comes from elsewhere", () => {
    render(<Corner />);
    fireEvent.click(button("Sound settings"));
    const tile = button("5-4");
    focus(tile);
    fireEvent.keyDown(tile, { key: "Escape" });
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(tile);
  });

  it("closes by a press beside it, on the table or on another of the three", () => {
    render(<Corner />);
    for (const beside of ["5-4", "Game rules", "Exit"]) {
      openPanel();
      fireEvent.pointerDown(button(beside));
      expect(panel(), beside).toBeNull();
    }
  });

  it("listens to the page only while it is open", () => {
    render(<Corner />);
    const listeners = ({ mock }: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } }) => mock.calls.filter(([type]) => type === "pointerdown" || type === "keydown").map(([type, listener]) => ({ type, listener }));
    const [begun, ended] = [vi.spyOn(document, "addEventListener"), vi.spyOn(document, "removeEventListener")];
    openPanel();
    expect(listeners(begun).map(({ type }) => type)).toEqual(["pointerdown", "keydown"]);
    fireEvent.click(button("Sound settings"));
    expect(listeners(ended)).toEqual(listeners(begun));
  });

  it("closes when the keyboard goes on to something else, as to a window that opened", () => {
    render(<Corner />);
    openPanel();
    focus(button("5-4"));
    expect(panel()).toBeNull();
  });
});
