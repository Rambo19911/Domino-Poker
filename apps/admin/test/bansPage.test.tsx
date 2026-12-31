// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BansPage from "../app/(panel)/bans/page";
import type { Ban } from "../lib/api";

/** The page of the bans as the admin uses it, before a server that keeps bans and gives them a page at a time, at most 100. */

let kept: Ban[];
const ban = (number: number): Ban => ({ id: `b${number}`, ip: `address-${number}`, reason: "abuse", kind: "permanent", durationLabel: "Permanent", createdAt: number, createdBy: "admin" });

beforeEach(() => {
  vi.stubGlobal("fetch", async (address: string, { method, body }: RequestInit) => {
    const { pathname, searchParams } = new URL(address, "http://localhost");
    if (method === "GET") {
      const offset = Number(searchParams.get("offset"));
      return Response.json({ bans: kept.slice(offset, offset + Math.min(100, Number(searchParams.get("limit")))) });
    }
    const revoked = /^\/admin\/bans\/(.+)\/revoke$/u.exec(pathname)?.[1];
    if (revoked === undefined) kept = [{ ...ban(kept.length + 1), ip: (JSON.parse(body as string) as { ip: string }).ip }, ...kept];
    else kept = kept.map((one) => (one.id === revoked ? { ...one, revokedAt: 1 } : one));
    return Response.json({ ok: true });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
/** So many bans, the newest first; the oldest is that of `address-1`. */
const open = async (count: number) => {
  kept = Array.from({ length: count }, (_, index) => ban(count - index));
  render(<BansPage />);
  await settle();
};
const press = async (button: HTMLElement): Promise<void> => {
  fireEvent.click(button);
  await settle();
};
const turn = (name: "Prev" | "Next") => press(screen.getByRole("button", { name }));
const rows = () => [...document.querySelectorAll<HTMLElement>("tbody tr")];
/** What the row of an address says of its ban, and whether it can be ended; `undefined` when the page does not show it. */
const seen = (ip: string) => {
  const row = rows().find((one) => one.querySelector("td")!.textContent === `ip ${ip}`);
  return row && { status: row.querySelector('[data-label="Status"]')!.textContent, canRevoke: row.querySelector("button") !== null };
};
const pageNumber = () => document.querySelector(".pager span")?.textContent;

describe("the page of the bans", () => {
  it("leads to a ban that has more than a hundred newer ones, ends it, and stays where it was", async () => {
    await open(201);
    expect([rows().length, seen("address-1")]).toEqual([100, undefined]);
    await turn("Next");
    expect([rows().length, seen("address-101")]).toEqual([100, { status: "active", canRevoke: true }]);
    await turn("Next");
    expect(seen("address-1")).toEqual({ status: "active", canRevoke: true });
    await press(screen.getByRole("button", { name: "Revoke" }));
    expect([pageNumber(), seen("address-1")]).toEqual(["page 3", { status: "revoked", canRevoke: false }]);
  });

  it("has nothing to turn while all of them stand on one page", async () => {
    await open(99);
    expect([rows().length, pageNumber()]).toEqual([99, undefined]);
  });

  it("goes back to the last page with bans when the next one has none", async () => {
    await open(200);
    await turn("Next");
    await turn("Next");
    expect([pageNumber(), rows().length, seen("address-1")?.status]).toEqual(["page 2", 100, "active"]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(true);
  });

  it("shows a new ban of an address at once, also from a later page", async () => {
    await open(101);
    await turn("Next");
    fireEvent.change(screen.getByLabelText("IP address"), { target: { value: "203.0.113.7" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "abuse" } });
    await press(screen.getByRole("button", { name: "Ban IP" }));
    expect([pageNumber(), seen("203.0.113.7")]).toEqual(["page 1", { status: "active", canRevoke: true }]);
  });
});
