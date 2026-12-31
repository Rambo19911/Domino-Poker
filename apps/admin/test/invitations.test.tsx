// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PlayerPage from "../app/(panel)/players/[id]/page";
import type { InvitedFriend, Inviter, PlayerInvitations } from "../lib/invitations";

/** A player's page as the admin opens it, before a server that knows the player's invitations. */

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "u/ann" }), useRouter: () => ({}) }));

const CAME = Date.UTC(2026, 11, 28, 10, 0, 0);
const HOUR = 3_600_000;
const NOBODY: PlayerInvitations = {
  inviter: null,
  friends: { total: 0, played: 0, sharing: 0, unknown: 0, coins: { given: 0, opened: 0 } },
  needed: { games: 5, days: 3 },
  invited: []
};
const invitation = { banned: false, address: "own", createdAt: CAME, playedAt: null, paidAt: null, progress: { games: 2, days: 1, online: false } } as const;
const friendOf = (more: Partial<InvitedFriend>): InvitedFriend => ({ ...invitation, id: "f1", name: "Ben", friendCoins: { given: 5_000, opened: 5_000 }, inviterCoins: { given: 0, opened: 0 }, ...more });
const inviterOf = (more: Partial<Inviter>): Inviter => ({ ...invitation, id: "u/zed", name: "Zed", coins: { given: 5_000, opened: 0 }, ...more });
const withFriends = (friends: Partial<PlayerInvitations["friends"]>, ...invited: InvitedFriend[]): PlayerInvitations => ({ ...NOBODY, friends: { ...NOBODY.friends, total: invited.length, ...friends }, invited });

let answer: (offset: number) => PlayerInvitations | null;
let asked: string[];
let team: object | null;
let lastLoginAt: number | undefined;
beforeEach(() => {
  answer = () => NOBODY;
  team = null;
  lastLoginAt = undefined;
  asked = [];
  const account = { id: "u/ann", username: "Ann", avatar: "avatar-01", createdAt: CAME, updatedAt: CAME };
  const wrong = Array.from({ length: 10 }, (_, i) => ({ id: `wrong-${i}`, source: "password", success: false, createdAt: CAME + HOUR + i }));
  vi.stubGlobal("fetch", async (address: string) => {
    const url = new URL(address, "http://localhost");
    if (url.pathname === "/admin/players/u%2Fann") return Response.json({ account: { ...account, lastLoginAt }, balance: 5_000, stats: null, logins: { total: 11, failed: 10, recent: wrong } });
    if (url.pathname === "/admin/players/u%2Fann/logins") return Response.json({ total: 0, failed: 0, entries: [] });
    if (url.pathname === "/admin/players/u%2Fann/team") return Response.json({ team });
    if (url.pathname !== "/admin/players/u%2Fann/invitations") throw new Error(`not asked for by this page: ${address}`);
    asked.push(url.search);
    const said = answer(Number(url.searchParams.get("offset")));
    return said === null ? Response.json({ error: "internal_error" }, { status: 500 }) : Response.json(said);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const open = async () => {
  render(<PlayerPage />);
  await settle();
};
/** What the card says beside `label`. */
const card = (label: string): string => {
  const term = [...document.querySelectorAll(".player > section dt")].find(({ textContent }) => textContent === label)!;
  return term.nextElementSibling!.textContent!;
};
const openTab = (): boolean => fireEvent.click(screen.getByRole("tab", { name: "Invitations" }));
const tab = (): HTMLElement => document.getElementById("part-invitations")!;
const rows = (): string[][] => [...tab().querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent!));

describe("a player's last login", () => {
  it("stands on the card also when the last ten attempts failed", async () => {
    lastLoginAt = CAME;
    await open();
    expect(card("Last login")).toBe("2026-12-28 10:00:00");
  });

  it("is a dash for a player who never signed in", async () => {
    await open();
    expect(card("Last login")).toBe("—");
  });
});

describe("a player's team", () => {
  it("stands on the card with the way to it", async () => {
    team = { id: "owls", name: "Night Owls", tag: "OWL" };
    await open();
    expect(card("Team")).toBe("Night Owls [OWL]");
    expect(screen.getByRole("link", { name: "Night Owls [OWL]" }).getAttribute("href")).toBe("/teams/owls");
  });

  it("is not spoken of when there is none", async () => {
    await open();
    expect([...document.querySelectorAll("dt")].map(({ textContent }) => textContent)).not.toContain("Team");
  });
});

describe("a player's invitations", () => {
  it("friends of one address are seen on the card, before anything is opened", async () => {
    const address = { ips: { first: ["203.0.113.7"], more: 0 }, withPlayer: true, with: { first: ["Bea", "Bob", "Cat"], more: 16 } };
    answer = () => withFriends({ total: 20, played: 3, sharing: 20, coins: { given: 75_000, opened: 25_000 } }, friendOf({ address }));
    await open();
    expect(card("Invited")).toBe("20, 3 played enough20 of 20 share an IP");
    expect(card("Invited by")).toBe("nobody");
    expect(tab().textContent).toContain("3 of 20 played enough · coins to this player: 75,000, of that 25,000 opened");
    expect(tab().textContent).toContain("20 of 20 share an address with this player or another friend. A flag only: nothing is done about it automatically.");
    expect(rows()[0]!.at(-1)).toBe("Shared IP 203.0.113.7 with this player; Bea; Bob; Cat; 16 more");
  });

  it("nobody at all is said in words, without a mark, a table or a page to turn", async () => {
    await open();
    expect([card("Invited by"), card("Invited")]).toEqual(["nobody", "nobody"]);
    expect(tab().textContent).toBe("Invited byNobody: the player came without a friend’s link.Invited friends (0)None.");
  });

  it("says who invited the player, how far the player is and what came of it, with the way to the inviter", async () => {
    answer = () => ({ ...NOBODY, inviter: inviterOf({ address: { ips: { first: ["10.0.0.1", "10.0.0.2", "10.0.0.3"], more: 2 }, withPlayer: true, with: { first: [], more: 0 } } }) });
    await open();
    expect(card("Invited by")).toBe("ZedShared IP 10.0.0.1, 10.0.0.2, 10.0.0.3, 2 more with this player");
    openTab();
    expect(within(tab()).getByRole("link", { name: "Zed" }).getAttribute("href")).toBe("/players/u%2Fzed");
    expect(tab().querySelector("dl")!.textContent).toContain("Came (UTC)2026-12-28 10:00:00How far2 of 5 games, on 1 of 3 days, none online yetCoins for it5,000, not opened yet");
  });

  it("a friend of the inviter's address is not said to share the player's", async () => {
    answer = () => ({ ...withFriends({ sharing: 1 }, friendOf({ address: { ips: { first: ["10.0.0.1"], more: 0 }, withPlayer: false, with: { first: ["Zed"], more: 0 } } })), inviter: inviterOf({}) });
    await open();
    expect(tab().textContent).toContain("1 of 1 share an address with this player, the inviter or another friend.");
    expect(rows()[0]!.at(-1)).toBe("Shared IP 10.0.0.1 with Zed");
  });

  it("an inviter whose account is gone is not nobody", async () => {
    answer = () => ({ ...NOBODY, inviter: inviterOf({ id: null, name: null, address: "unknown", progress: null, playedAt: CAME, coins: { given: 15_000, opened: 15_000 } }) });
    await open();
    expect(card("Invited by")).toBe("a deleted account");
    expect(tab().querySelector("dl")!.textContent).toBe("Playera deleted accountCame (UTC)2026-12-28 10:00:00How farPlayed enough on 2026-12-28 10:00:00Coins for it15,000, opened");
  });

  it("tells how far each friend is and what was given for it", async () => {
    const played = { progress: null, playedAt: CAME + HOUR };
    answer = () =>
      withFriends(
        { unknown: 1 },
        friendOf({ progress: { games: 5, days: 2, online: true }, address: "unknown" }),
        friendOf({ ...played, id: "f2", name: "Cat", paidAt: CAME + HOUR, friendCoins: { given: 15_000, opened: 5_000 }, inviterCoins: { given: 25_000, opened: 0 } }),
        friendOf({ ...played, id: "f3", name: "Dan" }),
        friendOf({ ...played, id: "f4", name: "Eve", banned: true }),
        friendOf({ ...played, id: "f5", name: null, address: "unknown", paidAt: CAME + HOUR, friendCoins: null, inviterCoins: { given: 25_000, opened: 25_000 } }),
        friendOf({ id: "f6", name: null, address: "unknown", progress: null, friendCoins: null })
      );
    await open();
    const came = "2026-12-28 10:00:00";
    const enough = "Played enough on 2026-12-28 11:00:00";
    expect(rows()).toEqual([
      ["Ben", came, "5 of 5 games, on 2 of 3 days, online too", "To this player: noneTo the friend: 5,000, opened", "No address known"],
      ["Cat", came, enough, "To this player: 25,000, not opened yetTo the friend: 15,000, of that 5,000 opened", ""],
      ["Dan", came, enough, "To this player: none yet, the friend waits for a turnTo the friend: 5,000, opened", ""],
      ["EveBanned", came, enough, "To this player: none while the friend is bannedTo the friend: 5,000, opened", ""],
      ["player f5deleted", came, enough, "To this player: 25,000, openedTo the friend: not known any more", ""],
      ["player f6deleted", came, "Did not play enough", "To this player: noneTo the friend: not known any more", ""]
    ]);
    expect(tab().textContent).toContain("No address is known of 1: they registered before it was written down, and have not logged in since.");
  });

  it("five hundred friends come a page at a time, and the card stays as it is", async () => {
    answer = (offset) => withFriends({ total: 500 }, friendOf({ id: `f${offset}`, name: `Friend ${offset}` }));
    await open();
    openTab();
    expect(within(tab()).getByRole("button", { name: "Prev" })).toHaveProperty("disabled", true);
    fireEvent.click(within(tab()).getByRole("button", { name: "Next" }));
    await settle();
    expect(asked).toEqual(["?limit=25&offset=0", "?limit=25&offset=25"]);
    expect(rows().map(([name]) => name)).toEqual(["Friend 25"]);
    expect(card("Invited")).toBe("500, 0 played enough");
    expect(tab().textContent).toContain("page 2");
  });

  it("without an answer nothing is claimed", async () => {
    answer = () => null;
    await open();
    expect([card("Invited by"), card("Invited")]).toEqual(["not known", "not known"]);
    expect(tab().textContent).toBe("The server does not answer.");
    expect(screen.getByRole("heading", { name: "Ann" })).toBeDefined();
  });
});
