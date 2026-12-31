import { afterEach, describe, expect, it, vi } from "vitest";

import { readMeasured } from "../../src/league/measured";
import { report } from "../../src/league/report";

afterEach(() => vi.restoreAllMocks());

describe("the tables", () => {
  it("have a number in every cell, and say what the strong player and the newcomer reach", () => {
    const tables = vi.spyOn(console, "table").mockImplementation(() => undefined);
    const lines = vi.spyOn(console, "log").mockImplementation(() => undefined);
    report(readMeasured());

    const printed = tables.mock.calls.map(([table]) => table as Record<string, Record<string, unknown>>);
    expect(printed).toHaveLength(8);
    expect(JSON.stringify(printed)).not.toMatch(/null|NaN|undefined|Infinity/u);
    expect(lines.mock.calls.flat().join("\n")).toMatch(/base: 100 \+ .* = 13\d/u);

    const weeks = printed[1]!;
    expect(weeks["newcomer: 88 a day, 4 days"]!["usual level"]).toBe(3);
    // The owner wants a strong player to be on 0-0 for the first time in less than a year.
    const first = weeks["strong: 135 a day, 7 days"]!["half on 0-0 after, weeks"];
    expect(first).toBeGreaterThan(9);
    expect(first).toBeLessThan(52);
  }, 120_000);
});
