// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpChatFeed, type ChatLine } from "../components/mp/MpChatFeed";
import { getAppStrings } from "../lib/i18n";

const labels = getAppStrings("en");
const line = (id: string, text: string): ChatLine => ({ id, author: "Nora", text });
const feed = (lines: readonly ChatLine[]) => <MpChatFeed labels={labels} lines={lines} empty="No messages yet." />;
const written = (): readonly (string | undefined)[] => [...document.querySelectorAll("[data-writing] .liveTextWords")].map((words) => words.textContent ?? undefined);

let reduced = false;

beforeEach(() => {
  reduced = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a line that comes into a chat", () => {
  it("is written out, while the lines that were there are only shown", () => {
    const { rerender } = render(feed([line("1", "gl hf")]));
    expect(written()).toEqual([]);
    rerender(feed([line("1", "gl hf"), line("2", "hello")]));
    expect(written()).toEqual(["hello"]);
    expect(screen.getByText("hello")).toBeTruthy();
  });

  it("is plain text again once its last letter has landed", () => {
    const { rerender } = render(feed([]));
    rerender(feed([line("1", "gg 👨‍👩‍👧")]));
    const letters = document.querySelectorAll(".liveTextLetters i");
    expect([...letters].map((letter) => letter.textContent)).toEqual(["g", "g", " ", "👨‍👩‍👧"]);
    fireEvent.animationEnd(letters[letters.length - 1]!);
    expect(written()).toEqual([]);
    expect(screen.getByText("gg 👨‍👩‍👧")).toBeTruthy();
  });

  it("is only shown when a whole history arrives at once, and for who asked for less motion", () => {
    const { rerender } = render(feed([]));
    rerender(feed([line("1", "a"), line("2", "b"), line("3", "c")]));
    expect(written()).toEqual([]);
    reduced = true;
    rerender(feed([line("1", "a"), line("2", "b"), line("3", "c"), line("4", "d")]));
    expect(written()).toEqual([]);
    expect(screen.getByText("d")).toBeTruthy();
  });
});
