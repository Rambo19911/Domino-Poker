// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TeamPage from "../app/(panel)/teams/[id]/page";
import TeamsPage from "../app/(panel)/teams/page";
import type { AdminTeam, TeamMovement, TeamRow } from "../lib/api";

/** The pages of the teams as the admin opens them, before a server that answers as the real one does. */

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "owls" }) }));

const FOUNDED = Date.UTC(2026, 11, 28, 10, 0, 0);
const HOUR = 3_600_000;
const [ann, ben, cid] = ["Ann", "Ben", "Cid"].map((name) => ({ id: `u/${name}`, name }));
const ROW: TeamRow = { id: "owls", name: "Night Owls", tag: "OWL", members: 2, leader: ann!, bank: 1_240, level: 0, createdAt: FOUNDED, closesAt: null, closedAt: null };
const member = { joinedAt: FOUNDED, lastSeenAt: FOUNDED + HOUR, isBanned: false, putIn: 0, got: 0 };
const OWLS: AdminTeam = {
  id: "owls", name: "Night Owls", tag: "OWL", crest: "3-7-12-4-11-2-v1", level: 0, bank: 1_240, leaderId: ann!.id, createdAt: FOUNDED, closesAt: null, closedAt: null, payoutsFrom: null,
  members: [{ ...member, ...ann!, putIn: 1_500 }, { ...member, ...ben!, lastSeenAt: null, isBanned: true, got: 300 }],
  others: { putIn: 0, got: 0 }, burned: 0, requests: [], applicants: []
};
const CLOSED: AdminTeam = { ...OWLS, bank: 0, leaderId: null, members: [], closedAt: FOUNDED + 5 * HOUR, others: { putIn: 1_540, got: 300 }, burned: 1_240 };

/** What the server says to a question or a change; a number is the status of a refusal, and `null` no answer at all. */
type Said = object | readonly [status: number, error: string] | null;
let says: Record<string, (search: URLSearchParams) => Said>;
let changes: unknown[];
let answerToChange: Said;

beforeEach(() => {
  changes = [];
  answerToChange = { isNew: true };
  says = { "/admin/teams": () => ({ teams: [ROW], hasMore: false }), "/admin/teams/owls": () => OWLS, "/admin/teams/owls/history": () => ({ rows: [], hasMore: false }) };
  vi.stubGlobal("fetch", async (address: string, { method, body }: RequestInit) => {
    const url = new URL(address, "http://localhost");
    if (method === "PATCH") changes.push([url.pathname, JSON.parse(body as string)]);
    const said = method === "PATCH" ? answerToChange : says[url.pathname]!(url.searchParams);
    if (said === null) throw new TypeError("Failed to fetch");
    return Array.isArray(said) ? Response.json({ error: said[1] }, { status: said[0] }) : Response.json(said);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const press = async (name: string, within_: HTMLElement = document.body): Promise<void> => {
  fireEvent.click(within(within_).getByRole("button", { name }));
  await settle();
};
const text = (): string => document.body.textContent!;
const rowsOf = (part: ParentNode): string[][] => [...part.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent!));

describe("the list of teams", () => {
  const open = async () => {
    render(<TeamsPage />);
    await settle();
  };

  it("says of each who leads it and what is in its bank, with the way to both, and what is about to end or has", async () => {
    says["/admin/teams"] = () => ({
      teams: [ROW, { ...ROW, id: "foxes", name: "Red Foxes", tag: "FOX", closesAt: FOUNDED + 7 * 24 * HOUR }, { ...ROW, id: "gone", name: "Short Life", tag: "GONE", members: 0, leader: null, bank: 0, closedAt: FOUNDED }],
      hasMore: false
    });
    await open();
    expect(rowsOf(document)).toEqual([
      ["Night Owls [OWL]", "2", "Ann", "1,240", "2026-12-28 10:00:00", "Open"],
      ["Red Foxes [FOX]", "2", "Ann", "1,240", "2026-12-28 10:00:00", "Closes 2027-01-04 10:00:00"],
      ["Short Life [GONE]", "0", "—", "0", "2026-12-28 10:00:00", "Closed 2026-12-28 10:00:00"]
    ]);
    expect(screen.getAllByRole("link").slice(0, 2).map((link) => link.getAttribute("href"))).toEqual(["/teams/owls", "/players/u%2FAnn"]);
  });

  it("is looked through by what was typed, page by page, and a new search begins at its first page", async () => {
    const asked: string[] = [];
    says["/admin/teams"] = (search) => {
      asked.push(search.toString());
      return { teams: [ROW], hasMore: true };
    };
    await open();
    await press("Next");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " night owls " } });
    await press("Search");
    await press("Next");
    expect(asked).toEqual(["limit=25&offset=0", "limit=25&offset=25", "limit=25&offset=0&q=night+owls", "limit=25&offset=25&q=night+owls"]);
  });

  it("tells nothing found from no answer", async () => {
    says["/admin/teams"] = () => ({ teams: [], hasMore: false });
    await open();
    expect(text()).toContain("No teams found.");
    says["/admin/teams"] = () => null;
    await press("Search");
    expect(text()).toContain("The server does not answer.");
  });
});

describe("a team", () => {
  const open = async () => {
    render(<TeamPage />);
    await settle();
  };
  const part = (name: string): HTMLElement => {
    fireEvent.click(screen.getByRole("tab", { name }));
    return screen.getByRole("tabpanel");
  };
  /** What the card says beside `label`. */
  const card = (label: string): string | undefined => [...document.querySelectorAll("dt")].find(({ textContent }) => textContent === label)?.nextElementSibling?.textContent ?? undefined;

  it("shows what it is, who is in it, and what each put in and got", async () => {
    says["/admin/teams/owls"] = () => ({ ...OWLS, others: { putIn: 40, got: 0 } });
    await open();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Night Owls [OWL]");
    expect(document.querySelector("img")!.getAttribute("src")).toMatch(/\/admin\/teams\/crest\/3-7-12-4-11-2-v1$/u);
    expect(["State", "Leader", "Bank", "Put in", "Given out", "Burned", "Crystal level", "Founded"].map(card)).toEqual(["Open", "Ann", "1,240", "1,540", "300", undefined, "0", "2026-12-28 10:00:00"]);
    expect(card("Chat")).toBe("Private: only its members read it");
    const members = part("Members (2)");
    expect(rowsOf(members)).toEqual([
      ["Ann Leader", "2026-12-28 10:00:00", "2026-12-28 11:00:00", "1,500", "0"],
      ["Ben Banned", "2026-12-28 10:00:00", "never", "0", "300"],
      ["Players who are in it no more", "", "", "40", "0"]
    ]);
    expect(within(members).getByRole("link", { name: "Ben" }).getAttribute("href")).toBe("/players/u%2FBen");
  });

  it("offers no way to its coins, its leader or its end: the only thing to change is how it is called and looks", async () => {
    await open();
    for (const tab of screen.getAllByRole("tab")) fireEvent.click(tab);
    expect(screen.getAllByRole("tab").map(({ textContent }) => textContent)).toEqual(["Members (2)", "Bank", "Requests (0)", "Name and crest"]);
    expect(screen.getAllByRole("button", { hidden: true }).map(({ textContent }) => textContent)).toEqual(["Save changes"]);
    expect(screen.getAllByRole("textbox", { hidden: true })).toHaveLength(3);
  });

  it("tells of its end, and of the day until which the bank of a saved team is shut", async () => {
    says["/admin/teams/owls"] = () => ({ ...OWLS, closesAt: FOUNDED + 24 * HOUR });
    await open();
    expect(card("State")).toBe("Closes 2026-12-29 10:00:00");
    cleanup();
    says["/admin/teams/owls"] = () => ({ ...OWLS, payoutsFrom: FOUNDED + 24 * HOUR });
    await open();
    expect(card("Gives nothing out before")).toBe("2026-12-29 10:00:00");
  });

  it("the bank says in words where the coins went, a page at a time", async () => {
    const at = CLOSED.closedAt!;
    // Two rows of one bank never have the same time.
    let last = at - HOUR + 100;
    const row = (more: Partial<TeamMovement>): TeamMovement => ({ at: (last -= 1), delta: -300, balance: 1_000, reason: "grant", member: ben!, by: ann!, ...more });
    says["/admin/teams/owls"] = () => CLOSED;
    says["/admin/teams/owls/history"] = (search) =>
      search.get("offset") === "0"
        ? {
            rows: [
              row({ at: at + 1, delta: -6, balance: 0, reason: "burned", member: null }),
              row({ at, delta: -5, reason: "share", by: null }),
              row({ reason: "share", member: cid! }),
              row({ reason: "share", member: cid!, by: null }),
              row({}),
              row({ member: ann! }),
              row({ member: null, by: null }),
              row({ delta: 500, reason: "deposit", by: ben! }),
              row({ delta: 227_500, reason: "income", member: null, by: null }),
              row({ delta: 7, reason: "of_later", member: null, by: null })
            ],
            hasMore: true
          }
        : { rows: [row({ delta: 500, reason: "deposit", by: ben! })], hasMore: false };
    await open();
    const bank = part("Bank");
    const [before, close] = ["2026-12-28 14:00:00", "2026-12-28 15:00:00"];
    expect(rowsOf(bank)).toEqual([
      [close, "Burned as the team closed: it could go to nobody", "—", "Ann", "-6", "0"],
      [close, "Share as the team closed", "Ben", "—", "-5", "1,000"],
      [before, "Share on being removed", "Cid", "Ann", "-300", "1,000"],
      [before, "Share on being removed", "Cid", "a deleted account", "-300", "1,000"],
      [before, "Given by the leader", "Ben", "Ann", "-300", "1,000"],
      [before, "Taken by the leader", "Ann", "—", "-300", "1,000"],
      [before, "Given by the leader", "a deleted account", "a deleted account", "-300", "1,000"],
      [before, "Put in", "Ben", "—", "+500", "1,000"],
      [before, "Paid by the crystal", "—", "—", "+227,500", "1,000"],
      [before, "of_later", "—", "—", "+7", "1,000"]
    ]);
    await press("Next", bank);
    expect(rowsOf(bank)).toHaveLength(1);
    expect(bank.textContent).toContain("page 2");
  });

  it("what waits for the leader is shown without a word of what was written", async () => {
    says["/admin/teams/owls"] = () => ({ ...OWLS, requests: [{ ...ben!, amount: 77, at: FOUNDED }], applicants: [cid!] });
    await open();
    const requests = part("Requests (2)");
    expect(rowsOf(requests)).toEqual([["Ben", "77", "2026-12-28 10:00:00"]]);
    expect(within(requests).getByRole("link", { name: "Cid" }).getAttribute("href")).toBe("/players/u%2FCid");
  });

  it("that is not there, or of which the server says nothing, is said so", async () => {
    says["/admin/teams/owls"] = () => [404, "not_found"];
    await open();
    expect(text()).toContain("Team not found");
    cleanup();
    says["/admin/teams/owls"] = () => null;
    await open();
    expect(text()).toContain("The server does not answer.");
  });

  describe("a rude name", () => {
    const field = (label: string): HTMLInputElement => screen.getByLabelText(label);
    const write = (label: string, value: string): boolean => fireEvent.change(field(label), { target: { value } });
    const save = (): Promise<void> => press("Save changes");
    const openForm = async (): Promise<HTMLElement> => {
      await open();
      return part("Name and crest");
    };

    it("is changed with a reason, only what is another one is sent, and the page shows the team as it is then", async () => {
      const form = await openForm();
      expect([field("Name").value, field("Tag").value]).toEqual(["Night Owls", "OWL"]);
      write("Name", "Day Owls");
      write("Reason (for the audit log)", " A rude name ");
      says["/admin/teams/owls"] = () => ({ ...OWLS, name: "Day Owls" });
      await save();
      expect(changes).toEqual([["/admin/teams/owls", { name: "Day Owls", reason: "A rude name" }]]);
      expect(form.textContent).toContain("Changed. The whole team sees it now.");
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Day Owls [OWL]");
      expect([field("Name").value, field("Reason (for the audit log)").value]).toEqual(["Day Owls", ""]);

      write("Tag", "DAY");
      fireEvent.change(field("Crest"), { target: { value: "plain" } });
      write("Reason (for the audit log)", "And its tag");
      await save();
      expect(changes[1]).toEqual(["/admin/teams/owls", { tag: "DAY", resetCrest: true, reason: "And its tag" }]);
    });

    it("needs a change and a reason before anything is sent", async () => {
      const form = await openForm();
      write("Reason (for the audit log)", "A rude name");
      await save();
      expect(form.querySelector(".error")!.textContent).toBe("Nothing is changed yet.");
      write("Name", "Day Owls");
      write("Reason (for the audit log)", "");
      await save();
      expect(form.querySelector(".error")!.textContent).toBe("A reason is needed.");
      write("Reason (for the audit log)", "xx");
      await save();
      expect(form.querySelector(".error")!.textContent).toBe("The reason needs at least 3 characters.");
      expect(changes).toEqual([]);
    });

    it.each([
      [[409, "name_taken"], "Another team has this name, or one that looks like it."],
      [[409, "tag_two_alphabets"], "The tag mixes Latin and Cyrillic letters."],
      [[409, "name_not_allowed"], "The name has a blocked word in it, is a name of the house, or has hardly a letter."],
      [[409, "name_of_later"], "Refused by the server: name_of_later."],
      [[401, "unauthorized"], "You are signed out. Sign in and try again."],
      [null, "The server did not answer, so it is not known whether this was done. Open the page again to see."]
    ] as const)("%j is said in words, and what was typed stays", async (answer, words) => {
      const form = await openForm();
      write("Name", "Day Owls");
      write("Reason (for the audit log)", "A rude name");
      answerToChange = answer;
      await save();
      expect(form.querySelector(".error")!.textContent).toBe(words);
      expect([field("Name").value, field("Reason (for the audit log)").value]).toEqual(["Day Owls", "A rude name"]);
    });

    it("that was changed meanwhile is not said to be changed by this", async () => {
      const form = await openForm();
      fireEvent.change(field("Crest"), { target: { value: "plain" } });
      write("Reason (for the audit log)", "A rude crest");
      answerToChange = { isNew: false };
      await save();
      expect(form.querySelector(".ok")!.textContent).toBe("The team was so already: nothing is changed.");
      expect(field("Crest").value).toBe("own");
    });

    it("of a closed team stays as it is", async () => {
      says["/admin/teams/owls"] = () => CLOSED;
      const form = await openForm();
      expect(form.textContent).toBe("The team is closed: nothing can be changed any more.");
    });
  });
});
