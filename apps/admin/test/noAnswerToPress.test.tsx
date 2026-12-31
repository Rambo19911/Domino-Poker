// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminShell } from "../app/(panel)/AdminShell";
import BansPage from "../app/(panel)/bans/page";
import CupPage from "../app/(panel)/cup/page";
import ModerationPage from "../app/(panel)/moderation/page";
import PlayerPage from "../app/(panel)/players/[id]/page";
import { cupOf, overviewOf } from "./cupFixtures";

/** Every button of the panel that does something, when the server does not say what came of it. */

const went = vi.hoisted((): string[] => []);
const at = vi.hoisted(() => ({ pathname: "/bans" }));
vi.mock("next/navigation", () => {
  const router = { replace: (to: string) => void went.push(to) };
  return { useParams: () => ({ id: "x1" }), useRouter: () => router, usePathname: () => at.pathname };
});

const AT = Date.UTC(2026, 11, 28, 10, 0, 0);
const CUP = cupOf({ state: "check_in", actions: { resume: { allowed: false, reason: "cup_not_halted" }, retrySettlement: { allowed: false, reason: "cup_not_settling" }, cancel: { allowed: true } } });

/** What becomes of a press. `lost`: it is done, and the line breaks before the answer. */
type Fate = "answered" | "cut" | "lost" | "silent" | { readonly status: number; readonly error?: string; readonly isDone?: boolean };
let fate: Fate;
let coins: number;
let given: Set<string>;
let pressed: string[];
let asked: string[];

/** Does what the real one does where a second press matters: an adjustment counts once by its key. */
function done(path: string, body: string | undefined): object {
  if (!path.endsWith("/coins")) return { ok: true };
  const { delta, adjustmentId } = JSON.parse(body!) as { delta: number; adjustmentId: string };
  const applied = !given.has(adjustmentId);
  if (applied) coins += delta;
  given.add(adjustmentId);
  return { balance: coins, applied };
}

const seen = (path: string): object =>
  ({
    "/admin/session": { authenticated: true },
    "/admin/players/x1": { account: { id: "x1", username: "Ann", email: "ann@example.test", avatar: "avatar-01", createdAt: AT, updatedAt: AT }, balance: coins, stats: null, logins: { total: 0, failed: 0, recent: [] } },
    "/admin/players/x1/logins": { total: 0, failed: 0, entries: [] },
    "/admin/players/x1/team": { team: null },
    "/admin/players/x1/invitations": { inviter: null, friends: { total: 0, played: 0, sharing: 0, unknown: 0, coins: { given: 0, opened: 0 } }, needed: { games: 5, days: 3 }, invited: [] },
    "/admin/players/x1/export": { account: {} },
    "/admin/bans": { bans: [{ id: "b1", ip: "198.51.100.1", reason: "abuse", kind: "permanent", durationLabel: "Permanent", createdAt: AT, createdBy: "admin" }] },
    "/admin/chat/blocked-words": { words: ["rude"] },
    "/admin/cup": overviewOf([CUP])
  })[path]!;

beforeEach(() => {
  [fate, coins, given, pressed, asked] = ["answered", 5_000, new Set(), [], []];
  went.length = 0;
  at.pathname = "/bans";
  vi.stubGlobal("fetch", (address: string, { method, body, signal }: RequestInit) => {
    const { pathname } = new URL(address, "http://localhost");
    if (method === "GET" && !pathname.endsWith("/export")) {
      asked.push(pathname);
      return Promise.resolve(Response.json(seen(pathname)));
    }
    pressed.push(pathname);
    if (fate === "cut") return Promise.reject(new TypeError("Failed to fetch"));
    if (fate === "silent") return new Promise((_, fail) => signal?.addEventListener("abort", () => fail(new DOMException("too late", "TimeoutError"))));
    if (typeof fate === "object" && fate.isDone !== true) return Promise.resolve(fate.error === undefined ? new Response("Bad gateway", { status: fate.status }) : Response.json({ error: fate.error }, { status: fate.status }));
    const said = method === "GET" ? seen(pathname) : done(pathname, body as string | undefined);
    if (fate === "lost") return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(typeof fate === "object" ? new Response("Bad gateway", { status: fate.status }) : Response.json(said));
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const settle = () => act(async () => void (await new Promise((done_) => setTimeout(done_, 20))));
const NOT_KNOWN = "The server did not answer, so it is not known whether this was done.";

interface Form {
  readonly Page: ComponentType;
  /** The tab of the player's page, or the heading of the panel. */
  readonly at: string;
  readonly typed?: Readonly<Record<string, string>>;
  readonly button: string;
  /** Where the words send the admin. */
  readonly look: string;
  /** What the page asks for again. */
  readonly again?: string;
}
const PLAYER = "/admin/players/x1";
const AGAIN = "Open the page again to see.";
const FORMS: Readonly<Record<string, Form>> = {
  "edit an account": { Page: PlayerPage, at: "edit", typed: { "Display name": "Anna" }, button: "Save changes", look: AGAIN, again: PLAYER },
  "adjust coins": { Page: PlayerPage, at: "coins", typed: { "Delta (+grant / −deduct)": "100", Reason: "prize" }, button: "Apply adjustment", look: "The same amount applied again counts once.", again: PLAYER },
  "correct stats": { Page: PlayerPage, at: "stats", typed: { Wins: "3", Reason: "mend" }, button: "Save stats", look: AGAIN, again: PLAYER },
  "send a reset e-mail": { Page: PlayerPage, at: "password", button: "Send reset email", look: "Open Audit to see." },
  "force a reset": { Page: PlayerPage, at: "password", button: "Force reset (revoke sessions)", look: "Open Audit to see." },
  "ban an account": { Page: PlayerPage, at: "ban", typed: { Reason: "abuse" }, button: "Ban account", look: "Open Bans to see." },
  "delete an account": { Page: PlayerPage, at: "delete", typed: { "Type the display name “Ann” to confirm deletion": "Ann" }, button: "Permanently delete account", look: AGAIN, again: PLAYER },
  "ban an address": { Page: BansPage, at: "Ban an IP", typed: { "IP address": "203.0.113.7", Reason: "abuse" }, button: "Ban IP", look: AGAIN, again: "/admin/bans" },
  "end a ban": { Page: BansPage, at: "All bans", button: "Revoke", look: AGAIN, again: "/admin/bans" },
  "block a word": { Page: ModerationPage, at: "Blocked words", typed: { "word to block": "bad" }, button: "Block", look: AGAIN, again: "/admin/chat/blocked-words" },
  "unblock a word": { Page: ModerationPage, at: "Blocked words", button: "remove rude", look: AGAIN, again: "/admin/chat/blocked-words" },
  "send an announcement": { Page: ModerationPage, at: "Announcement", typed: { Message: "hello" }, button: "Send announcement", look: "Open Audit to see." }
};

const open = async ({ Page, at }: Pick<Form, "Page" | "at">): Promise<HTMLElement> => {
  window.location.hash = at;
  render(<Page />);
  await settle();
  return document.getElementById(`part-${at}`) ?? screen.getByRole("heading", { name: at }).closest<HTMLElement>(".panel")!;
};
const field = (part: HTMLElement, name: string) => within(part).queryByLabelText<HTMLInputElement>(name) ?? within(part).getByPlaceholderText<HTMLInputElement>(name);
const write = (part: HTMLElement, typed: Form["typed"] = {}): void => {
  for (const [name, value] of Object.entries(typed)) fireEvent.change(field(part, name), { target: { value } });
};
const button = (part: HTMLElement, name: string) => within(part).getByRole<HTMLButtonElement>("button", { name });
const press = async (part: HTMLElement, name: string): Promise<void> => {
  fireEvent.click(button(part, name));
  await settle();
};
const said = (part: HTMLElement) => part.querySelector(".error, .ok")?.textContent;

describe.each(Object.entries(FORMS))("%s", (_name, form) => {
  const pressIt = async (what: Fate): Promise<HTMLElement> => {
    const part = await open(form);
    write(part, form.typed);
    [fate, asked] = [what, []];
    await press(part, form.button);
    expect(pressed).toHaveLength(1);
    return part;
  };

  it.each(["cut", { status: 502 }, { status: 500, error: "internal_error" }] as const)("without an answer (%j) says that it is not known, asks again for what is shown, and can be pressed again", async (what) => {
    const part = await pressIt(what);
    expect(said(part)).toBe(`${NOT_KNOWN} ${form.look}`);
    expect(asked).toEqual(form.again === undefined ? [] : [form.again]);
    for (const [name, value] of Object.entries(form.typed ?? {})) expect(field(part, name).value).toBe(value);
    fate = "answered";
    await press(part, form.button);
    expect(pressed).toHaveLength(2);
    expect(part.querySelector(".error")).toBeNull();
  });

  it("says that the admin is signed out", async () => {
    expect(said(await pressIt({ status: 401, error: "unauthorized" }))).toBe("You are signed out. Sign in and try again.");
  });

  it("says that the server refused", async () => {
    expect(said(await pressIt({ status: 409, error: "of_later" }))).toBe("Failed: of_later");
  });
});

describe("a server that never answers", () => {
  it("is waited for no longer than the proxy could hold the press", async () => {
    const part = await open(FORMS["adjust coins"]!);
    write(part, FORMS["adjust coins"]!.typed);
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const waited = new AbortController();
      setTimeout(() => waited.abort(), ms);
      return waited.signal;
    });
    fate = "silent";
    fireEvent.click(button(part, "Apply adjustment"));
    await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
    expect([part.textContent!.includes("Working…"), button(part, "Apply adjustment").disabled]).toEqual([true, true]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(said(part)).toContain(NOT_KNOWN);
    expect(button(part, "Apply adjustment").disabled).toBe(false);
  });
});

describe("while a press is under way", () => {
  it("nothing else of that form is sent, also not by the Enter key", async () => {
    const part = await open(FORMS["block a word"]!);
    write(part, { "word to block": "bad" });
    fate = "silent";
    await press(part, "Block");
    fireEvent.keyDown(field(part, "word to block"), { key: "Enter" });
    write(part, { "word to block": "" });
    fireEvent.keyDown(field(part, "word to block"), { key: "Enter" });
    await settle();
    expect(pressed).toHaveLength(1);
    expect([part.textContent!.includes("Working…"), button(part, "Block").disabled, button(part, "remove rude").disabled]).toEqual([true, true, true]);
  });

  it("no other ban can be ended", async () => {
    const part = await open(FORMS["end a ban"]!);
    fate = "silent";
    await press(part, "Revoke");
    expect(button(part, "Revoke").disabled).toBe(true);
  });
});

describe("coins", () => {
  const give = async (delta: string, reason = "prize"): Promise<HTMLElement> => {
    const part = document.getElementById("part-coins") ?? (await open(FORMS["adjust coins"]!));
    write(part, { "Delta (+grant / −deduct)": delta, Reason: reason });
    await press(part, "Apply adjustment");
    return part;
  };

  it.each(["lost", { status: 502, isDone: true }] as const)("given without an answer (%j) are shown, and pressed again are not given twice", async (what) => {
    fate = what;
    const part = await give("100");
    expect(part.textContent).toContain("Current balance: 5,100.");
    fate = "answered";
    await give("100", "prize of the week");
    expect([coins, said(part)]).toEqual([5_100, "No change (already applied). Balance: 5,100"]);
  });

  it("stay one adjustment also when the server refuses a press in between", async () => {
    fate = "lost";
    await give("100");
    fate = { status: 429, error: "rate_limited" };
    await give("100");
    fate = "answered";
    await give("100");
    expect(coins).toBe(5_100);
  });

  it("that did not arrive are given by the next press", async () => {
    fate = "cut";
    await give("100");
    fate = "answered";
    expect([said(await give("100")), coins]).toEqual(["New balance: 5,100", 5_100]);
  });

  it("are given once more after a known answer, and another amount is another adjustment", async () => {
    await give("100");
    await give("100");
    expect(coins).toBe(5_200);
    fate = "lost";
    await give("50");
    fate = "answered";
    await give("70");
    expect(coins).toBe(5_320);
    await give("50");
    expect(coins).toBe(5_320);
    await give("50");
    expect(coins).toBe(5_370);
  });
});

describe("a mail that could not be sent", () => {
  it("is known not to be sent, although the server says so with a 502", async () => {
    const part = await open(FORMS["force a reset"]!);
    fate = { status: 502, error: "email_failed" };
    await press(part, "Force reset (revoke sessions)");
    expect(said(part)).toBe("Failed: email_failed");
  });
});

describe("an account that is deleted", () => {
  it("leads back to the players, and its page is not asked for again", async () => {
    const part = await open(FORMS["delete an account"]!);
    write(part, FORMS["delete an account"]!.typed);
    asked = [];
    await press(part, "Permanently delete account");
    expect([went, asked]).toEqual([["/players"], []]);
  });
});

describe("the window that cancels the cup", () => {
  beforeEach(async () => {
    render(<CupPage />);
    await settle();
  });
  const openWindow = (): HTMLElement => {
    fireEvent.click(screen.getByRole("button", { name: "Cancel cup" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "power cut" } });
    return dialog;
  };

  it("says that it is not known whether it was done, keeps the note, and can be closed", async () => {
    const dialog = openWindow();
    [fate, asked] = ["cut", []];
    await press(dialog, "Cancel the cup");
    expect(said(dialog)).toBe(`${NOT_KNOWN} Go back to see.`);
    expect(asked).toEqual(["/admin/cup"]);
    expect(within(dialog).getByRole<HTMLTextAreaElement>("textbox").value).toBe("power cut");
    expect(button(dialog, "Cancel the cup").disabled).toBe(false);
    await press(dialog, "Back");
    expect(screen.queryByRole("dialog")).toBeNull();
    // What was said belongs to that window.
    expect(said(openWindow())).toBeUndefined();
  });

  it("tells a refusal in its own words", async () => {
    const dialog = openWindow();
    fate = { status: 409, error: "cup_cancelled" };
    await press(dialog, "Cancel the cup");
    expect(said(dialog)).toBe("The cup is cancelled already.");
  });
});

describe("signing out", () => {
  const signOut = async (what: Fate) => {
    const shell = render(<AdminShell>a page</AdminShell>);
    await settle();
    fate = what;
    await press(document.body, "Sign out");
    return shell;
  };

  it("that did not work is not told on the next page any more", async () => {
    const { rerender } = await signOut("cut");
    at.pathname = "/audit";
    rerender(<AdminShell>another page</AdminShell>);
    await settle();
    expect(said(document.body)).toBeUndefined();
  });

  it.each(["cut", { status: 502 }] as const)("without an answer (%j) is not taken for done", async (what) => {
    await signOut(what);
    expect([went, said(document.body)]).toEqual([[], `${NOT_KNOWN} Press Sign out again.`]);
  });

  it.each(["answered", { status: 401, error: "unauthorized" }] as const)("leads to the sign-in (%j)", async (what) => {
    await signOut(what);
    expect(went).toEqual(["/"]);
  });
});
