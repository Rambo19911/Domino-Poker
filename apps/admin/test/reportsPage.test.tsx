// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ReportPage from "../app/(panel)/reports/[id]/page";
import ReportsPage from "../app/(panel)/reports/page";
import type { Report, ReportRow } from "../lib/api";

/** The pages of the reported letters, before a server that writes each reading into its audit log as the real one does. */

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "r1" }) }));

const SENT = Date.UTC(2026, 11, 28, 10, 0, 0);
const MINUTE = 60_000;
const [ann, ben] = ["Ann", "Ben"].map((name) => ({ id: `u/${name}`, name }));
const ROW: ReportRow = { id: "r1", reporter: ann!, reported: ben!, reason: "He is rude", at: SENT, closedAt: null };
const REPORT: Report = {
  ...ROW,
  letters: [
    { by: "reporter", at: SENT - 2 * MINUTE, text: "Hello" },
    { by: "reported", at: SENT - MINUTE, text: "<b>Go</b> to https://bad.example\nnow" }
  ]
};

type Said = object | readonly [status: number, error: string] | null;
let list: (search: URLSearchParams) => Said;
let report: Said;
let answerToClosing: Said;
let audit: string[];
let asked: string[];
let closings: unknown[];

beforeEach(() => {
  [audit, asked, closings] = [[], [], []];
  list = () => ({ reports: [ROW], hasMore: false, open: 1 });
  report = REPORT;
  answerToClosing = { isNew: true };
  const answerTo = (method: string, { pathname, searchParams }: URL, body: string): Said => {
    if (method === "POST") {
      closings.push([pathname, JSON.parse(body)]);
      return answerToClosing;
    }
    if (pathname === "/admin/letter-reports") {
      asked.push(searchParams.toString());
      return list(searchParams);
    }
    audit.push(`read ${pathname}`);
    return report;
  };
  vi.stubGlobal("fetch", async (address: string, { method, body }: RequestInit) => {
    const said = answerTo(method!, new URL(address, "http://localhost"), body as string);
    if (said === null) throw new TypeError("Failed to fetch");
    return Array.isArray(said) ? Response.json({ error: said[1] }, { status: said[0] }) : Response.json(said);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const text = (): string => document.body.textContent!;
const rows = (): string[][] => [...document.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent!));
const hrefs = (part: HTMLElement = document.body): (string | null)[] => within(part).queryAllByRole("link").map((link) => link.getAttribute("href"));

describe("the list of reports", () => {
  const open = async () => {
    render(<ReportsPage />);
    await settle();
  };

  it("says who reported whom, in what words and when, and opens none: no letter is read", async () => {
    await open();
    expect(rows()).toEqual([["2026-12-28 10:00:00", "Ann", "Ben", "He is rude", "Read the letters"]]);
    expect(hrefs()).toEqual(["/players/u%2FAnn", "/players/u%2FBen", "/reports/r1"]);
    expect(audit).toEqual([]);
  });

  it("has a person whose account is gone by the name alone", async () => {
    list = () => ({ reports: [{ ...ROW, reported: { id: null, name: "Ben" } }], hasMore: false, open: 1 });
    await open();
    expect(rows()[0]![2]).toBe("Ben");
    expect(hrefs()).toEqual(["/players/u%2FAnn", "/reports/r1"]);
  });

  it("shows the closed ones apart, with when that was, page by page and from their first page", async () => {
    list = (search) => ({ reports: [search.get("state") === "closed" ? { ...ROW, closedAt: SENT + MINUTE } : ROW], hasMore: true, open: 40 });
    await open();
    await press("Next");
    await press("Closed");
    expect(screen.getByRole("button", { pressed: true }).textContent).toBe("Closed");
    expect(rows()).toEqual([["2026-12-28 10:00:00", "Ann", "Ben", "He is rude", "2026-12-28 10:01:00", "Read the letters"]]);
    await press("Next");
    await press("Open");
    expect(asked).toEqual(["limit=25&offset=0&state=open", "limit=25&offset=25&state=open", "limit=25&offset=0&state=closed", "limit=25&offset=25&state=closed", "limit=25&offset=0&state=open"]);
  });

  it("does not show the open ones for closed ones while those are on their way", async () => {
    await open();
    list = () => null;
    fireEvent.click(screen.getByRole("button", { name: "Closed" }));
    expect(rows()).toEqual([]);
    await settle();
    expect([rows(), text().includes("The server does not answer."), text().includes("No closed reports.")]).toEqual([[], true, false]);
  });

  it("says that there are none", async () => {
    list = () => ({ reports: [], hasMore: false, open: 0 });
    await open();
    expect(text()).toContain("No open reports.");
    await press("Closed");
    expect(text()).toContain("No closed reports.");
  });
});

describe("a report", () => {
  const open = async () => {
    render(<ReportPage />);
    await settle();
  };
  const card = (label: string): HTMLElement | undefined => ([...document.querySelectorAll("dt")].find(({ textContent }) => textContent === label)?.nextElementSibling as HTMLElement | null) ?? undefined;
  const says = (label: string): string | undefined => card(label)?.textContent ?? undefined;
  const word = (): HTMLInputElement => screen.getByLabelText("Reason (for the audit log)");
  const close = async (reason: string): Promise<void> => {
    fireEvent.change(word(), { target: { value: reason } });
    await press("Close the report");
  };

  it("is read once when it is opened, and the audit log has it", async () => {
    await open();
    expect(audit).toEqual(["read /admin/letter-reports/r1"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Ben, reported by Ann");
    expect(["State", "Sent (UTC)", "In these words"].map(says)).toEqual(["Open", "2026-12-28 10:00:00", "He is rude"]);
    expect(rows().map(([at, by]) => [at, by])).toEqual([["2026-12-28 09:58:00", "Ann"], ["2026-12-28 09:59:00", "Ben"]]);
    expect(hrefs()).not.toContain("/reports");
  });

  it("shows what players wrote as text: no link and no HTML is made of it", async () => {
    report = { ...REPORT, reason: "<i>see</i> https://bad.example" };
    await open();
    expect(rows()[1]![2]).toBe("<b>Go</b> to https://bad.example\nnow");
    expect(says("In these words")).toBe("<i>see</i> https://bad.example");
    expect(document.querySelectorAll("b, i")).toHaveLength(0);
    expect(hrefs().filter((href) => href?.includes("bad"))).toEqual([]);
    const words = screen.getByText(/^<b>Go/u);
    expect([words.dir, words.style.whiteSpace], "in its own direction and lines").toEqual(["auto", "pre-wrap"]);
  });

  it("has both letters of one moment", async () => {
    const complaints = vi.spyOn(console, "error").mockImplementation(() => undefined);
    report = { ...REPORT, letters: [REPORT.letters[0]!, { ...REPORT.letters[1]!, at: REPORT.letters[0]!.at }] };
    await open();
    expect(rows()).toHaveLength(2);
    expect(complaints).not.toHaveBeenCalled();
    complaints.mockRestore();
  });

  it("has the way to the ban of either, but not where the account is gone", async () => {
    report = { ...REPORT, reporter: { id: null, name: "Ann" } };
    await open();
    expect(hrefs(card("Reported"))).toEqual(["/players/u%2FBen", "/players/u%2FBen#ban"]);
    expect([says("Reported by"), hrefs(card("Reported by"))]).toEqual(["Ann", []]);
  });

  it("without a letter says so", async () => {
    report = { ...REPORT, letters: [] };
    await open();
    expect(text()).toContain("No letters were left to copy.");
  });

  it("is closed with a word, and the letters are not read again for that", async () => {
    await open();
    await close(" Warned ");
    expect(closings).toEqual([["/admin/letter-reports/r1/close", { reason: "Warned" }]]);
    expect(text()).toContain("The report is closed.");
    expect(says("State")).toBe("Closed");
    expect(screen.queryByRole("button", { name: "Close the report" })).toBeNull();
    expect(audit).toHaveLength(1);
  });

  it("needs a word of 3 to 300 characters before anything is sent", async () => {
    await open();
    for (const [typed, said] of [["  ", "A reason is needed."], ["xx", "The reason needs at least 3 characters."], ["x".repeat(301), "The reason is too long: 301 characters, and 300 is the most."]] as const) {
      await close(typed);
      expect(document.querySelector(".error")!.textContent).toBe(said);
    }
    expect(closings).toEqual([]);
  });

  it("that was closed meanwhile is not said to be closed by this", async () => {
    answerToClosing = { isNew: false };
    await open();
    await close("Warned");
    expect(text()).toContain("It was closed before. This reason is not kept.");
    expect(says("State")).toBe("Closed");
  });

  it.each([
    [null, "The server did not answer, so it is not known whether this was done. Open Reports to see."],
    [[401, "unauthorized"], "You are signed out. Sign in and try again."],
    [[404, "not_found"], "There is no such report any more."]
  ] as const)("closing it with %j is said in words, and the word stays", async (answer, said) => {
    answerToClosing = answer;
    await open();
    await close("Warned");
    expect(document.querySelector(".error")!.textContent).toBe(said);
    expect([word().value, says("State")]).toEqual(["Warned", "Open"]);
  });

  it("that is closed says since when, and has nothing to close", async () => {
    report = { ...REPORT, closedAt: SENT + MINUTE };
    await open();
    expect(says("State")).toBe("Closed 2026-12-28 10:01:00");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("that is not there is said so, with the way back", async () => {
    report = [404, "not_found"];
    await open();
    expect(text()).toContain("There is no such report any more.");
    expect(hrefs()).toEqual(["/reports"]);
  });
});
