import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CoinsPanel } from "../app/(panel)/coins/CoinsPanel";
import type { CoinFlow } from "../lib/api";

const ROWS: readonly CoinFlow[] = [
  { reason: "signup", inflow: 10_000, outflow: 0, players: 2 },
  { reason: "admin_adjust", inflow: 700, outflow: 200, players: 2 },
  { reason: "mp_entry", inflow: 0, outflow: 12_400, players: 1 }
];

const htmlOf = (rows: readonly CoinFlow[] | null | undefined, days: 7 | 30 = 7): string =>
  renderToStaticMarkup(<CoinsPanel days={days} rows={rows} onDays={() => undefined} />);

/** Every table row as the texts of its cells. */
const cells = (html: string): string[][] =>
  [...html.matchAll(/<tr>(.*?)<\/tr>/gu)].map((row) =>
    [...row[1]!.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gu)].map((cell) => cell[1]!.replace(/<[^>]+>/gu, ""))
  );

describe("the coins table on the analytics page", () => {
  it("shows each ledger reason as it is written, and a total with the difference", () => {
    expect(cells(htmlOf(ROWS))).toEqual([
      ["Reason", "In", "Out", "Players"],
      ["signup", "10,000", "0", "2"],
      ["admin_adjust", "700", "200", "2"],
      ["mp_entry", "0", "12,400", "1"],
      ["Total", "10,700", "12,600", "Difference -1,900"]
    ]);
  });

  it("says in words what the lines of the teams are, and leaves one it does not know as it is written", () => {
    const lines = ["team_create", "team_deposit", "crystal_invest", "crystal_back", "team_grant", "team_share", "team_burned", "team_income", "team_of_later"].map((reason) => ({ reason, inflow: 5, outflow: 5, players: 1 }));
    expect(cells(htmlOf(lines)).slice(1, -1).map(([reason]) => reason)).toEqual([
      "Teams: price of founding",
      "Teams: put into a bank",
      "Teams: invested in a crystal",
      "Teams: a tenth back from a crystal",
      "Teams: given from a bank",
      "Teams: share of a bank",
      "Teams: burned with a bank",
      "Teams: paid by a crystal",
      "team_of_later"
    ]);
  });

  it("marks the chosen number of days", () => {
    expect(htmlOf(ROWS, 30)).toMatch(/aria-pressed="false"[^>]*>7 days<.*aria-pressed="true"[^>]*>30 days</u);
  });

  it("tells loading, a failed answer and an empty one apart, without a table", () => {
    expect(htmlOf(undefined)).toContain("Loading…");
    expect(htmlOf(null)).toContain("Unavailable.");
    expect(htmlOf([])).toContain("No coin movements.");
    for (const rows of [undefined, null, []]) {
      expect(htmlOf(rows)).not.toContain("<table");
    }
  });
});
