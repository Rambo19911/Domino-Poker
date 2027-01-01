// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AccountsPage from "../app/(panel)/accounts/page";
import AuditPage from "../app/(panel)/audit/page";
import BansPage from "../app/(panel)/bans/page";
import CoinsPage from "../app/(panel)/coins/page";
import CupPage from "../app/(panel)/cup/page";
import ModerationPage from "../app/(panel)/moderation/page";
import OverviewPage from "../app/(panel)/overview/page";
import PlayerPage from "../app/(panel)/players/[id]/page";
import PlayersPage from "../app/(panel)/players/page";
import ReportPage from "../app/(panel)/reports/[id]/page";
import ReportsPage from "../app/(panel)/reports/page";
import TeamPage from "../app/(panel)/teams/[id]/page";
import TeamsPage from "../app/(panel)/teams/page";
import VisitsPage from "../app/(panel)/visits/page";
import { cupOf, overviewOf } from "./cupFixtures";
import { IDLE } from "./updateFixtures";

/** Every page of the panel that asks the server, when it is told nothing: it says why, and never that there is nothing. */

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "x1" }), useRouter: () => ({ replace: () => undefined }) }));

const AT = Date.UTC(2026, 11, 28, 10, 0, 0);
const NONE = { visits: 0, opened: 0, started: 0, finished: 0 };
const NUMBERS = { totalUsers: 4, newUsers7d: 3, newUsers30d: 3, activeUsers7d: 2, activeUsers30d: 2, totalMatches: 1, totalCoins: 12_500, bankCoins: 2_500, activeBans: 0 };
const ANN = { id: "x1", username: "Ann", email: "ann@example.test", avatar: "avatar-01", createdAt: AT, updatedAt: AT };
const TEAM = { id: "x1", name: "Night Owls", tag: "OWL", crest: "c", level: 0, bank: 0, leaderId: null, createdAt: AT, closesAt: null, closedAt: null, payoutsFrom: null, members: [], others: { putIn: 0, got: 0 }, burned: 0, requests: [], applicants: [] };

/** A server with nothing in it but one player and one team. */
const EMPTY: Readonly<Record<string, object>> = {
  "/admin/players": { players: [] },
  "/admin/players/x1": { account: ANN, balance: 5_000, stats: null, logins: { total: 0, failed: 0, recent: [] } },
  "/admin/players/x1/logins": { total: 0, failed: 0, entries: [] },
  "/admin/players/x1/team": { team: null },
  "/admin/players/x1/invitations": { inviter: null, friends: { total: 0, played: 0, sharing: 0, unknown: 0, coins: { given: 0, opened: 0 } }, needed: { games: 5, days: 3 }, invited: [] },
  "/admin/bans": { bans: [] },
  "/admin/audit": { entries: [] },
  "/admin/chat/blocked-words": { words: [] },
  "/admin/teams": { teams: [], hasMore: false },
  "/admin/teams/x1": TEAM,
  "/admin/teams/x1/history": { rows: [], hasMore: false },
  "/admin/teams/to-mend": { teams: [] },
  "/admin/letter-reports": { reports: [], hasMore: false, open: 0 },
  "/admin/letter-reports/x1": { id: "x1", reporter: { id: null, name: "Ann" }, reported: { id: null, name: "Ben" }, reason: "x", at: AT, closedAt: null, letters: [] },
  "/admin/analytics/overview": NUMBERS,
  "/admin/analytics/activity": { days: [] },
  "/admin/analytics/segments": { newPlayers: [], inactivePlayers: [], suspiciousPlayers: [], countries: [], platforms: [], geoTruncated: false },
  "/admin/analytics/leaderboard": { leaderboard: null, config: { minGames: 5, size: 50 } },
  "/admin/analytics/coins": { rows: [] },
  "/admin/analytics/visits": { total: NONE, by: { day: [], source: [], landing: [], country: [], language: [], platform: [] }, games: [] },
  "/admin/cup": overviewOf([cupOf({})]),
  "/admin/update": IDLE,
  "/admin/switches": { switches: [], connections: 0, queue: 0, load: 0.1 }
};

/** What becomes of a question, by its address; `undefined`: it is answered. */
type Fate = number | "cut" | undefined;
let fateOf: (path: string, search: URLSearchParams) => Fate;
let says: Record<string, object>;
let isChanged: boolean;

beforeEach(() => {
  isChanged = false;
  fateOf = () => undefined;
  says = { ...EMPTY };
  vi.stubGlobal("fetch", async (address: string, { method }: RequestInit) => {
    const { pathname, searchParams } = new URL(address, "http://localhost");
    const fate = fateOf(pathname, searchParams);
    if (fate === "cut") throw new TypeError("Failed to fetch");
    if (fate === 401) return Response.json({ error: "unauthorized" }, { status: 401 });
    if (fate === 403) return Response.json({ error: "csrf_failed" }, { status: 403 });
    if (fate !== undefined) return new Response("Bad gateway", { status: fate });
    if (method !== "GET") isChanged = true;
    return Response.json(method === "GET" ? says[pathname]! : { ok: true });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const open = async (Page: ComponentType): Promise<void> => {
  render(<Page />);
  await settle();
};
const text = (): string => document.body.textContent!;
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};

const NOTHING_THERE =
  /No players found|not found|No bans recorded|No audit entries|No blocked words|No teams found|No open reports|No letters|no such report|No login attempts|No coin|No visits|No ranked|No data|None\.|Nothing now|[Nn]obody|Loading/u;
const AWAY = "The server does not answer.";
const SIGNED_OUT = "You are signed out.";

const PAGES: readonly (readonly [name: string, Page: ComponentType, whenEmpty: string])[] = [
  ["Overview", OverviewPage, "Nothing now."],
  ["Accounts", AccountsPage, "No ranked players yet."],
  ["Audit", AuditPage, "No audit entries yet."],
  ["Bans", BansPage, "No bans recorded."],
  ["Coins", CoinsPage, "No coin movements."],
  ["Weekly Challenge", CupPage, "cup-2026-W51"],
  ["Chat moderation", ModerationPage, "No blocked words."],
  ["Players", PlayersPage, "No players found."],
  ["a player", PlayerPage, "No login attempts recorded."],
  ["Teams", TeamsPage, "No teams found."],
  ["a team", TeamPage, "Nobody is in it."],
  ["Reports", ReportsPage, "No open reports."],
  ["a report", ReportPage, "No letters were left to copy."],
  ["Visits", VisitsPage, "No visits."]
];

describe.each(PAGES)("%s", (_name, Page, whenEmpty) => {
  it("says that there is nothing only when the server said so", async () => {
    await open(Page);
    expect(text()).toContain(whenEmpty);
    expect(text()).not.toContain(AWAY);
  });

  it.each([502, 500, "cut"] as const)("says that the server does not answer (%s)", async (fate) => {
    fateOf = () => fate;
    await open(Page);
    expect(text()).toContain(AWAY);
    expect(text()).not.toMatch(NOTHING_THERE);
  });

  it("says that the admin is signed out, once, with the way to sign in", async () => {
    fateOf = () => 401;
    await open(Page);
    expect(text().split(SIGNED_OUT)).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/");
    expect(text()).not.toMatch(NOTHING_THERE);
  });

  it("says that the server refused", async () => {
    fateOf = () => 403;
    await open(Page);
    expect(text()).toMatch(/Refused by the server: csrf_failed\.|The server did not accept this page's session\./u);
    expect(text()).not.toMatch(NOTHING_THERE);
  });
});

describe("the first page", () => {
  const REFRESH_MS = 30_000;
  const openAndLook = async (fate: typeof fateOf): Promise<void> => {
    vi.useFakeTimers();
    render(<OverviewPage />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    fateOf = fate;
    await act(async () => void (await vi.advanceTimersByTimeAsync(REFRESH_MS + 10)));
  };

  it.each([
    ["switches", "/admin/switches"],
    ["reports of letters", "/admin/letter-reports"]
  ])("does not say that nothing needs a look while it does not know the %s", async (name, address) => {
    fateOf = (path) => (path === address ? 502 : undefined);
    await open(OverviewPage);
    expect(text()).toContain(`The server does not answer. Without an answer: ${name}.`);
    expect(text()).not.toContain("Nothing now.");
    expect(text()).toContain("2,500Coins in team banks");
  });

  it("keeps what it saw last, and says that it is old", async () => {
    says["/admin/switches"] = { switches: [{ key: "teams", on: false, whenOff: "x", lastChange: null }], connections: 0, queue: 0, load: 0.1 };
    await openAndLook(() => 502);
    expect(text()).toContain("Switched off: Teams");
    expect(text()).toContain("2,500Coins in team banks");
    expect(text()).toContain("The server does not answer. What is shown is from before.");
    fateOf = () => undefined;
    await act(async () => void (await vi.advanceTimersByTimeAsync(REFRESH_MS + 10)));
    expect(text()).not.toContain(AWAY);
  });

  it("shows the reports that are open", async () => {
    says["/admin/letter-reports"] = { reports: [], hasMore: true, open: 2 };
    await open(OverviewPage);
    expect(screen.getByRole("link", { name: "Reports of letters: 2 open" }).getAttribute("href")).toBe("/reports");
  });

  it("takes a part that is off for no trouble", async () => {
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", async (address: string, init: RequestInit) => (address.endsWith("/admin/cup") ? Response.json({ error: "cup_off" }, { status: 404 }) : answered(address, init)));
    await open(OverviewPage);
    expect(text()).toContain("Nothing now.");
    expect(text()).not.toContain("Refused");
  });
});

describe("the page of the challenge", () => {
  it("keeps what it saw last, and says that it is old", async () => {
    vi.useFakeTimers();
    render(<CupPage />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    fateOf = () => "cut";
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_010)));
    expect(text()).toContain("cup-2026-W51");
    expect(text()).toContain("The server does not answer. What is shown is from before.");
  });
});

describe("a player's page", () => {
  it("says that there is no such player only when the server said so", async () => {
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", async (address: string, init: RequestInit) => (address.endsWith("/admin/players/x1") ? Response.json({ error: "player_not_found" }, { status: 404 }) : answered(address, init)));
    await open(PlayerPage);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Player not found");
    expect(screen.getByRole("link", { name: "Back to players" })).toBeDefined();
  });

  it("does not hide that the team is not known", async () => {
    fateOf = (path) => (path.endsWith("/team") ? 502 : undefined);
    await open(PlayerPage);
    expect([...document.querySelectorAll("dt")].find(({ textContent }) => textContent === "Team")?.nextElementSibling?.textContent).toBe("not known");
  });

  it("keeps what was typed when a change is made and the page cannot be asked for again", async () => {
    await open(PlayerPage);
    const reason = screen.getAllByLabelText<HTMLInputElement>("Reason")[1]!;
    fireEvent.change(reason, { target: { value: "half a sentence" } });
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Anna" } });
    // The change is done, and the server goes away right after it.
    fateOf = () => (isChanged ? 502 : undefined);
    await press("Save changes");
    expect(text()).toContain("Account updated.");
    expect(text()).toContain("The server does not answer. What is shown is from before.");
    expect(reason.isConnected && reason.value).toBe("half a sentence");
  });
});

describe("the bans", () => {
  const bans = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `b${index}`, ip: `address-${index}`, reason: "abuse", kind: "permanent", durationLabel: "Permanent", createdAt: AT, createdBy: "admin" }));
  const pageNumber = () => document.querySelector(".pager span")?.textContent;

  it("on a page without an answer are not taken for none: the admin is not led back", async () => {
    says["/admin/bans"] = { bans: bans(100) };
    await open(BansPage);
    fateOf = (_path, search) => (search.get("offset") === "100" ? 502 : undefined);
    await press("Next");
    expect(pageNumber()).toBe("page 2");
    expect(text()).toContain(AWAY);
    expect(document.querySelectorAll("tbody tr")).toHaveLength(0);
    fateOf = () => undefined;
    await press("Prev");
    expect([pageNumber(), document.querySelectorAll("tbody tr").length, text().includes(AWAY)]).toEqual(["page 1", 100, false]);
  });

  it("stay on the screen when they cannot be asked for again, and what was typed too", async () => {
    says["/admin/bans"] = { bans: bans(1) };
    await open(BansPage);
    fireEvent.change(screen.getByLabelText("IP address"), { target: { value: "203.0.113.7" } });
    fateOf = () => 401;
    await press("Revoke");
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(text()).toContain("You are signed out. What is shown is from before.");
    expect(screen.getByLabelText<HTMLInputElement>("IP address").value).toBe("203.0.113.7");
  });
});

describe("a search", () => {
  it("that got no answer does not show the players of the one before", async () => {
    says["/admin/players"] = { players: [{ ...ANN, id: "x2", username: "Ben" }] };
    await open(PlayersPage);
    expect(text()).toContain("Ben");
    fateOf = () => 401;
    fireEvent.change(screen.getByLabelText("Search players"), { target: { value: "Ann" } });
    await press("Search");
    expect(text()).toContain(SIGNED_OUT);
    expect(text()).not.toContain("Ben");
    expect(screen.getByLabelText<HTMLInputElement>("Search players").value).toBe("Ann");
  });
});

describe("the file of the activity", () => {
  it("that did not come is said so", async () => {
    await open(AccountsPage);
    fateOf = (path) => (path.endsWith(".csv") ? 502 : undefined);
    await press("Download CSV");
    expect(text()).toContain(AWAY);
  });
});

describe("a slow answer", () => {
  /** The questions that wait, the oldest first; each is answered when the test says so. */
  let waiting: ((answer: Response) => void)[];
  beforeEach(() => {
    waiting = [];
    vi.stubGlobal("fetch", () => new Promise<Response>((come) => waiting.push(come)));
  });
  const answer = async (which: number, said: object, status = 200): Promise<void> => {
    waiting[which]!(Response.json(said, { status }));
    await settle();
  };
  const entry = (action: string) => ({ id: action, action, summary: "", createdAt: AT });
  const full = Array.from({ length: 25 }, (_, index) => entry(`first-${index}`));

  it("to the page before is not shown on the next one", async () => {
    await open(AuditPage);
    await answer(0, { entries: full });
    await press("Next");
    await press("Prev");
    await press("Next");
    await answer(2, {}, 502);
    expect(text()).not.toContain(AWAY);
    await answer(3, { entries: [entry("second")] });
    await answer(1, { entries: full });
    expect([...document.querySelectorAll("tbody tr")].map((row) => row.children[1]!.textContent)).toEqual(["second"]);
  });

  it("to another number of days is on its way: the old numbers are not shown as the new ones", async () => {
    await open(CoinsPage);
    await answer(0, NUMBERS);
    await answer(1, { rows: [{ reason: "signup", inflow: 77, outflow: 0, players: 1 }] });
    expect(text()).toContain("signup");
    await press("30 days");
    expect(text()).toContain("Loading…");
    expect(text()).not.toContain("signup");
  });

  it("does not take the place of a newer one", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await open(CupPage);
    await act(async () => void vi.advanceTimersByTime(5_000));
    expect(waiting).toHaveLength(2);
    await answer(1, EMPTY["/admin/cup"]!);
    await answer(0, {}, 502);
    expect(text()).toContain("cup-2026-W51");
    expect(text()).not.toContain(AWAY);
  });
});

describe("a server that is being restarted", () => {
  it("is waited for by a page that asks only once, as long as the proxy holds its request", async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const waited = new AbortController();
      setTimeout(() => waited.abort(), ms);
      return waited.signal;
    });
    vi.stubGlobal("fetch", (_address: string, { signal }: RequestInit) =>
      new Promise<Response>((come, fail) => {
        signal!.addEventListener("abort", () => fail(new DOMException("too late", "TimeoutError")));
        setTimeout(() => come(Response.json({ bans: [] })), 29_000);
      })
    );
    render(<BansPage />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_000)));
    expect(text()).toContain("Loading…");
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_000)));
    expect(text()).toContain("No bans recorded.");
  });
});

describe("the export of a player", () => {
  it("that did not come says why", async () => {
    await open(PlayerPage);
    fireEvent.click(screen.getByRole("tab", { name: "Export, delete" }));
    fateOf = () => 401;
    await press("Export data");
    expect(text()).toContain("Export failed. You are signed out.");
  });
});
