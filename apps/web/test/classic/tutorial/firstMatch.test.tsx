// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { spScene } from "../../../lib/classic/spView";
import { FIVES_TUTORIAL_USED_KEY, markTutorialUsed, TUTORIAL_USED_KEY, tutorialUsed } from "../../../lib/classic/tutorial/firstMatch";
import { useTutorial } from "../../../lib/classic/tutorial/useTutorial";
import { humanToPlay } from "../fixtures";
import { fivesTurn } from "./fivesTable";

/**
 * The browser's notes of a first match, one for each game. The last test leaves this file's
 * page with a note that cannot be stored, so it is the last.
 */

const myTurn = spScene(humanToPlay(), { name: "You", avatarUrl: null, title: null });

/** A browser's storage, counting what is written to it; `denied` refuses every write, as private browsing may. */
function storage(denied = false) {
  const kept = new Map<string, string>();
  const fake = {
    writes: 0,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      fake.writes += 1;
      if (denied) throw new Error("storage is denied");
      kept.set(key, value);
    }
  };
  vi.stubGlobal("localStorage", fake);
  return fake;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the browser's note of a first match", () => {
  it("is not there in a browser new to Classic Domino", () => {
    storage();
    expect(tutorialUsed()).toBe(false);
  });

  it("is kept under one of the app's own keys once left, and leaving it again writes nothing", () => {
    const browser = storage();
    markTutorialUsed();
    expect(tutorialUsed()).toBe(true);
    expect(TUTORIAL_USED_KEY).toMatch(/^domino-poker-/u);
    expect(browser.getItem(TUTORIAL_USED_KEY)).not.toBeNull();
    markTutorialUsed();
    expect(browser.writes).toBe(1);
  });

  it("is another one for All Fives: neither game's first match uses up the other's", () => {
    const browser = storage();
    markTutorialUsed("fives");
    expect([tutorialUsed("fives"), tutorialUsed()]).toEqual([true, false]);
    expect(FIVES_TUTORIAL_USED_KEY).toBe("domino-poker-fives-tutorial");
    expect(browser.getItem(FIVES_TUTORIAL_USED_KEY)).not.toBeNull();
    storage();
    markTutorialUsed();
    expect([tutorialUsed("fives"), tutorialUsed()]).toEqual([false, true]);
  });

  it("is kept for the page in a browser that cannot store: the tutorial is in the first match and not in the one played after it", () => {
    const browser = storage(true);
    const first = renderHook(() => useTutorial(myTurn, { kind: "guest" }));
    expect(first.result.current?.hint).toBe("play");
    first.unmount();
    expect(browser.getItem(TUTORIAL_USED_KEY)).toBeNull();
    expect(renderHook(() => useTutorial(myTurn, { kind: "guest" })).result.current).toBeNull();
    // The other game's first match is still to come.
    const fives = spScene(fivesTurn(), { name: "You", avatarUrl: null, title: null });
    expect(renderHook(() => useTutorial(fives, { kind: "guest" }, "fives")).result.current?.hint).toBe("points");
  });
});
