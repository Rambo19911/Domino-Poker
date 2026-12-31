// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keepAnalysis, keptAnalysis } from "../../lib/review/keptAnalyses";
import { foundBid } from "./findings";

const KEY = "domino-poker-analyses";
const findings = (loss = 0) => ({ bids: [foundBid(1, loss)], moves: [] });

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("the finished analyses that the browser keeps", () => {
  it("come out as they went in, the last ten of them", () => {
    for (let nth = 0; nth < 11; nth += 1) keepAnalysis(`g${nth}`, findings(nth));
    expect(keptAnalysis("g0")).toBeNull();
    expect(keptAnalysis("g1")).toEqual(findings(1));
    expect(keptAnalysis("g10")).toEqual(findings(10));
  });

  it("are kept once each", () => {
    keepAnalysis("g", findings(1));
    keepAnalysis("g", findings(2));
    expect(keptAnalysis("g")).toEqual(findings(2));
    expect((JSON.parse(localStorage.getItem(KEY)!) as { games: unknown[] }).games).toHaveLength(1);
  });

  it.each(["", "{", "null", '{"version":0,"games":[{"matchId":"g","findings":{"bids":[],"moves":[]}}]}', '{"version":1,"games":[{"matchId":"g","findings":{"bids":[],"moves":[]}}]}', '{"version":2,"games":[{"matchId":"g"}]}'])("are none where something else is written: %s", (text) => {
    localStorage.setItem(KEY, text);
    expect(keptAnalysis("g")).toBeNull();
    keepAnalysis("g", findings());
    expect(keptAnalysis("g")).toEqual(findings());
  });

  it("are fewer when the storage is full, and none when it takes nothing", () => {
    const storage = localStorage;
    const { length } = JSON.stringify(findings());
    const room = (most: number) =>
      vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.getItem(key),
        setItem: (key: string, value: string) => {
          if (value.length > most) throw new DOMException("full", "QuotaExceededError");
          storage.setItem(key, value);
        }
      });
    room(2.5 * length);
    for (const id of ["a", "b", "c"]) keepAnalysis(id, findings());
    expect(["a", "b", "c"].map((id) => keptAnalysis(id) !== null)).toEqual([false, true, true]);
    room(10);
    keepAnalysis("d", findings());
    expect(keptAnalysis("d")).toBeNull();
    expect(keptAnalysis("c")).not.toBeNull();
  });
});
