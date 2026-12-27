// @vitest-environment happy-dom
import type { VisitReport } from "@domino-poker/shared";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createVisitCounter, sourceOf } from "../../lib/visits/visitCounter";
import { useCountedGame } from "../../lib/visits/useCountedGame";

/** One tab: its storage lasts, and every page it opens has a counter of its own. */
function tab(referrer = "") {
  const sent: VisitReport[] = [];
  let kept: string | null = null;
  const page = () =>
    createVisitCounter({
      send: (report) => sent.push(report),
      storage: { read: () => kept, write: (text) => void (kept = text) },
      from: () => ({ referrer, host: "domino-poker.com" })
    });
  return { sent, page, spoil: (text: string) => void (kept = text) };
}

describe("where a visit comes from", () => {
  it("tells searches, Pagat and other sites apart", () => {
    const from = (referrer: string) => sourceOf(referrer, "domino-poker.com");
    expect(from("")).toBe("direct");
    expect(from("https://www.google.com/")).toBe("google");
    expect(from("https://www.google.co.id/search?q=x")).toBe("google");
    expect(from("android-app://com.google.android.googlequicksearchbox/")).toBe("google");
    expect(from("https://www.bing.com/")).toBe("search");
    expect(from("https://duckduckgo.com/")).toBe("search");
    expect(from("https://www.pagat.com/invented/")).toBe("pagat");
    expect(from("https://example.org/links")).toBe("site");
    expect(from("https://google.example.org/")).toBe("site");
    expect(from("https://domino-poker.com/en")).toBe("direct");
    expect(from("not an address")).toBe("direct");
  });

  it("knows a friend's link by the page it leads over, and tells nothing of its codes", () => {
    const { sent, page } = tab("https://domino-poker.com/j/ABC234/QRSTUV");
    page().arrive("game");
    expect(sent).toEqual([
      { step: "visit", source: "friend", landing: "game" },
      { step: "open", source: "friend", landing: "game" }
    ]);
    const from = (referrer: string) => sourceOf(referrer, "domino-poker.com");
    expect(from("https://domino-poker.com/i/QRSTUV")).toBe("friend");
    expect(from("https://domino-poker.com/j")).toBe("friend");
    expect(from("https://domino-poker.com/it/rules")).toBe("direct");
    expect(from("https://domino-poker.com/en/j/ABC234")).toBe("direct");
    expect(from("https://example.org/j/ABC234")).toBe("site");
  });
});

describe("a visit", () => {
  it("is told once, with the page it began on, however many pages the tab opens", () => {
    const { sent, page } = tab("https://www.google.com/");
    page().arrive("rules");
    page().arrive("strategy");
    page().arrive("game");
    page().arrive("game");
    expect(sent).toEqual([
      { step: "visit", source: "google", landing: "rules" },
      { step: "open", source: "google", landing: "rules" }
    ]);
  });

  it("that begins in the game is both told and opened at once", () => {
    const { sent, page } = tab();
    page().arrive("game");
    expect(sent.map(({ step }) => step)).toEqual(["visit", "open"]);
  });

  it("marks its first game, also after the page was loaded again, and tells the others too", () => {
    const { sent, page } = tab();
    const first = page();
    first.arrive("game");
    first.game("start", "poker");
    first.game("finish", "poker");
    const again = page();
    again.arrive("game");
    again.game("start", "classic");
    expect(sent.slice(2)).toEqual([
      { step: "start", source: "direct", landing: "game", game: "poker", first: true },
      { step: "finish", source: "direct", landing: "game", game: "poker", first: true },
      { step: "start", source: "direct", landing: "game", game: "classic", first: false }
    ]);
  });

  it("starts anew when what the tab kept cannot be read", () => {
    for (const text of ["", "{", "null", "[]", '{"source":7}', '{"source":"google","landing":"rules"}']) {
      const { sent, page, spoil } = tab();
      spoil(text);
      page().arrive("home");
      expect(sent, text).toEqual([{ step: "visit", source: "direct", landing: "home" }]);
    }
  });

  it("tells of no game on a page that never arrived", () => {
    const { sent, page } = tab();
    page().game("start", "poker");
    expect(sent).toEqual([]);
  });
});

describe("a game at its table", () => {
  type At = { readonly nth: unknown; readonly isOver: boolean };
  function table(initialProps: At) {
    const told: string[] = [];
    const count = (step: string, game: string) => void told.push(`${step} ${game}`);
    const view = renderHook(({ nth, isOver }: At) => useCountedGame("classic", nth, isOver, count), { initialProps });
    return { told, show: (nth: unknown, isOver: boolean) => view.rerender({ nth, isOver }) };
  }

  it("is told when it starts and when it is over, once each", () => {
    const { told, show } = table({ nth: null, isOver: false });
    show("a", false);
    show("a", false);
    show("a", true);
    show("a", true);
    expect(told).toEqual(["start classic", "finish classic"]);
  });

  it("is another one with another name, and when the same table begins again", () => {
    const { told, show } = table({ nth: "a", isOver: false });
    show("b", false);
    show("b", true);
    show("b", false);
    expect(told).toEqual(["start classic", "start classic", "finish classic", "start classic"]);
  });

  it("is not told by one who comes to see its result", () => {
    const { told } = table({ nth: "a", isOver: true });
    expect(told).toEqual([]);
  });
});
