// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CoinsPage from "../app/(panel)/coins/page";
import OverviewPage from "../app/(panel)/overview/page";

/** What there is of coins, on the first page and on the coins' own. */

let answers: Record<string, object>;
beforeEach(() => {
  answers = { "/admin/analytics/overview": { newUsers7d: 3, totalCoins: 12_500, bankCoins: 2_500 }, "/admin/analytics/coins": { reasons: [] }, "/admin/teams/to-mend": { teams: [{ id: "owls", name: "Bad Owls", tag: "OWL" }] } };
  vi.stubGlobal("fetch", async (address: string) => {
    const said = answers[new URL(address, "http://localhost").pathname];
    return said === undefined ? Response.json({ error: "not_found" }, { status: 404 }) : Response.json(said);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async (page: React.ReactNode): Promise<void> => {
  render(page);
  await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
};
const metrics = (): string[] => [...document.querySelectorAll(".metric")].map((metric) => [...metric.querySelectorAll("span")].map(({ textContent }) => textContent).join(" "));

describe("coins", () => {
  it("in the banks of the teams stand on the first page, with the way to the teams and to one with a name to change", async () => {
    await open(<OverviewPage />);
    expect(metrics()).toContain("2,500 Coins in team banks");
    expect(screen.getByRole("link", { name: "2,500 Coins in team banks" }).getAttribute("href")).toBe("/teams");
    expect(screen.getByRole("link", { name: /Bad Owls/u }).getAttribute("href")).toBe("/teams/owls#name");
  });

  it("are told apart on their own page: all, and where they are", async () => {
    await open(<CoinsPage />);
    expect(metrics()).toEqual(["12,500 All coins", "10,000 In players’ purses", "2,500 In team banks"]);
  });

  it("are not said to be none when the server did not say", async () => {
    answers = {};
    await open(<CoinsPage />);
    expect(metrics()).toEqual(["— All coins", "— In players’ purses", "— In team banks"]);
  });
});
