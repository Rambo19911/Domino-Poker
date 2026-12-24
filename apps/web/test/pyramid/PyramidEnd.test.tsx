// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PyramidEnd, type PyramidEndProps } from "../../components/pyramid/PyramidEnd";
import { endOf, type EndView } from "../../lib/pyramid/endView";
import { pyramidTexts } from "../../lib/pyramid/texts";

const waiting = { kind: "waiting", loggedOut: false, mayBeSaved: false } as const;
const view = (over: Partial<EndView> = {}): EndView => ({ ...endOf("account", 4, { parks: 5, timeMs: 154_000, undos: 0 }, undefined), ...over });

const onQuiet = vi.fn();
const onMain = vi.fn();
const onLeave = vi.fn();
const show = (end: EndView, props: Partial<PyramidEndProps> = {}) =>
  render(<PyramidEnd end={end} par={4} locale="en" t={pyramidTexts(props.locale ?? "en")} ways={[{ label: "Practice", onPress: onQuiet }, { label: "Done", onPress: onMain }]} onRetry={async () => undefined} onLeave={onLeave} {...props} />);
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const told = () => screen.getByRole("status").textContent;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("how a pyramid was cleared", () => {
  it("is told in the player's language, with the coins as the language writes them", () => {
    show(view({ place: 2, coins: 1000 }), { locale: "de" });
    expect(told()).toContain("+1.000");
    expect(document.querySelector(".pyrCoins img")).not.toBeNull();
    expect(document.querySelector(".pyrVerdict")!.textContent).toBe(pyramidTexts("de")("overPar", { over: 1 }));
  });

  it("has a place for the coins before the server has answered, and none in a game for oneself", () => {
    show(view());
    expect(told()).toBe("");
    cleanup();
    show(view({ player: "oneself" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("leads on by its two buttons, and out by Escape", () => {
    show(view());
    fireEvent.click(button("Practice"));
    fireEvent.click(button("Done"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect([onQuiet, onMain, onLeave].map((one) => one.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("tries again once at a time", async () => {
    let settle: () => void = () => undefined;
    const onRetry = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
    show(endOf("account", 4, view(), waiting), { onRetry });
    expect(told()).toBe("Not saved yet.Try again");
    fireEvent.click(button("Try again"));
    fireEvent.click(button("Try again"));
    expect([onRetry.mock.calls.length, button("Try again").disabled]).toEqual([1, true]);
    await act(async () => settle());
    expect(button("Try again").disabled).toBe(false);
  });
});
