// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadPicture } from "../../lib/slam/picture";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import type { Leader, Member, Offer, Outside } from "../../lib/teams/model";
import type { Body, Deed, Outcome } from "../../lib/teams/teamsApi";
import { useTeam } from "../../lib/teams/useTeam";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { purseOf } from "../purse";
import { asLeader, asMember, inDays, NOW, outside, person, toJoin, wants } from "./answers";
import { server, startServer } from "./server";

vi.mock("../../lib/slam/picture", () => ({ loadPicture: vi.fn(async () => new Image()) }));

/** The one hook of Teams on a page with the social line, and the server behind both, played by the test. */

const CODE = "K7QM2X";
const TEAM = "team-Owls";
const HUNDRED = { teamId: TEAM, amount: 100 };
let tests = 0;

const settle = (ms = 0): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** So long after news the page has asked, and been answered. */
const SOON = 200;
const tell = (...frames: object[]): void => act(() => frames.forEach((frame) => StubSocket.last.emit(frame)));
const nothingWaits = { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 };
const lineOpens = { type: "SOCIAL_STATE", now: 1, online: [], unread: nothingWaits };
const changed = { type: "SOCIAL_TEAM_CHANGED", what: "bank", applicant: null };
const line = (kind: string, more: object) => ({ type: "SOCIAL_TEAM_LINE", notice: false, line: { seq: 1, at: NOW, kind, ...more } });

/** Who plays: `null` is a guest, `undefined` is not known yet. */
type Who = string | null | undefined;

function openPage(first: Who, code: string | null = null) {
  const run = (tests += 1);
  const tokenOf = (who: Who) => (who ? `token of ${who} ${run}` : undefined);
  let current: Who = first;
  const [applyBalance, refresh] = [vi.fn(purseOf()), vi.fn<() => void>()];
  // As the account's own: the same function whoever plays.
  const getToken = (): string | undefined => tokenOf(current);
  const authOf = (who: Who) => ({
    status: who === undefined ? ("loading" as const) : who === null ? ("anonymous" as const) : ("authenticated" as const),
    user: who ? { id: who, publicKey: keyOf(who), username: who, avatar: "avatar-01" } : null,
    getToken,
    applyBalance,
    refresh
  });
  const Page = ({ children }: { readonly children: ReactNode }) => <SocialLineProvider token={tokenOf(current) ?? null}>{children}</SocialLineProvider>;
  const { result, rerender, unmount } = renderHook(({ who, link }) => useTeam(authOf(who), link), { wrapper: Page, initialProps: { who: first as Who, link: code } });
  /** Presses, and gives what will come of it. */
  const press = <D extends Deed>(deed: D, body: Body<D>): { readonly outcome: Promise<Outcome<D>> } => {
    let outcome!: Promise<Outcome<D>>;
    act(() => void (outcome = result.current.press(deed, body)));
    return { outcome };
  };
  return {
    now: () => result.current,
    state: () => result.current.state,
    token: tokenOf,
    applyBalance,
    refresh,
    press,
    become: (who: Who) => {
      current = who;
      rerender({ who, link: code });
    },
    close: unmount
  };
}
/** An account's page, with the line open and everything asked. */
async function opened(who: Who, code: string | null = null) {
  const page = openPage(who, code);
  if (who) act(() => void StubSocket.last.up());
  await settle();
  server.asked.length = 0;
  return page;
}
const names = (teams: readonly Offer[]) => teams.map(({ name }) => name);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  sessionStorage.clear();
  stubSockets();
  startServer();
});
afterEach(async () => {
  await settle(60_000);
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what is asked, and of whom", () => {
  it("nothing is, while it is not known who plays, and nothing for a guest without a link", async () => {
    const page = openPage(undefined, CODE);
    await settle();
    expect(page.state()).toEqual({ role: "asking" });
    page.become(null);
    cleanup();
    const guest = openPage(null);
    await settle();
    expect(guest.state()).toEqual({ role: "guest", link: null });
    expect(server.asked.filter((address) => !address.startsWith("by-invite"))).toEqual([]);
  });

  it("a guest with a link sees the team it leads to", async () => {
    server.links = { [CODE]: toJoin("Foxes") };
    const page = openPage(null, CODE);
    expect(page.state()).toEqual({ role: "guest", link: "asking" });
    await settle();
    expect(page.state()).toEqual({ role: "guest", link: { ...toJoin("Foxes"), standing: "free" } });
    expect(server.asked).toEqual([`by-invite/${CODE}`]);
  });

  it("an account without a team has the list, and the link's team apart from it", async () => {
    server.links = { [CODE]: toJoin("Foxes") };
    server.list = { teams: [toJoin("Foxes"), toJoin("Wolves")], isAnyTeam: true, joinAnotherFrom: null };
    const page = openPage("Ben", CODE);
    expect(page.state()).toEqual({ role: "asking" });
    await settle();
    expect(page.state()).toMatchObject({ role: "none", link: { name: "Foxes" }, list: { teams: [{ name: "Wolves" }] } });
  });

  it("an account that came without a link asks for none", async () => {
    openPage("Ben");
    await settle();
    expect(server.asked).toEqual(["mine", "list"]);
  });

  it("a member asks for no list, and for the team of a link only when they came by one", async () => {
    server.mine = asMember();
    server.links = { [CODE]: toJoin("Foxes") };
    const page = openPage("Ben", CODE);
    await settle();
    expect(page.state()).toMatchObject({ role: "member", name: "Owls", online: 2, otherTeam: { name: "Foxes" } });
    expect(server.asked).toEqual(["mine", `by-invite/${CODE}`]);
  });

  it("a member who came without a link asks for the team alone", async () => {
    server.mine = asMember();
    openPage("Ben");
    await settle();
    expect(server.asked).toEqual(["mine"]);
  });

  it("what did not come can be asked for again, and what is known stays without a connection", async () => {
    server.mine = null;
    const page = await opened("Ben");
    expect(page.state()).toEqual({ role: "failed" });
    server.mine = asMember();
    act(() => page.now().refresh());
    await settle();
    expect(page.state().role).toBe("member");
    server.mine = null;
    act(() => page.now().refresh());
    await settle();
    expect(page.state().role).toBe("member");
  });

  it("the page opens again with what was known, and asks anew", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    page.close();
    const { result } = renderHook(() => useTeam({ status: "authenticated", user: { id: "Ben", publicKey: keyOf("Ben"), username: "Ben", avatar: "avatar-01" }, getToken: () => page.token("Ben"), applyBalance: vi.fn(), refresh: vi.fn() }, null));
    expect(result.current.state.role).toBe("member");
    await settle();
    expect(server.asked).toEqual(["mine"]);
  });
});

describe("a press", () => {
  it("is answered, the purse is told, and the team is asked for anew", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    const { outcome } = page.press("deposit", HUNDRED);
    expect(page.now().onWay).toEqual([{ deed: "deposit", body: HUNDRED }]);
    server.mine = asMember({ bank: 1_100 });
    await settle();
    expect(await outcome).toEqual({ ok: true, said: { isNew: true, balance: 900 } });
    expect(page.applyBalance.mock.calls).toEqual([[900]]);
    expect(page.state()).toMatchObject({ bank: 1_100 });
    expect([page.now().onWay, server.asked]).toEqual([[], ["mine"]]);
  });

  it("is on its way until the page shows what came of it, but is answered before", async () => {
    server.mine = asMember({ requests: [wants("Ben")] });
    const page = await opened("Ben");
    const heard = vi.fn();
    server.waits = [500];
    void page.press("request/cancel", { teamId: TEAM, requestId: "request-Ben" }).outcome.then(heard);
    await settle(100);
    expect(heard).toHaveBeenCalledWith({ ok: true, said: { isNew: true } });
    expect(page.now().onWay).toHaveLength(1);
    await settle(500);
    expect(page.now().onWay).toEqual([]);
  });

  it("that is made again after its answer is another press, also while the team is asked for", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    server.waits = [500];
    page.press("deposit", HUNDRED);
    await settle(100);
    page.press("deposit", HUNDRED);
    await settle(1_000);
    expect(server.bank).toBe(200);
  });

  it("that is refused says why, and the team is asked for anew all the same: the page was out of date", async () => {
    server.mine = asLeader({ requests: [wants("Cid")] });
    const page = await opened("Ann");
    server.fates = ["gone"];
    server.mine = asLeader();
    const { outcome } = page.press("decline", { teamId: TEAM, requestId: "request-Cid" });
    await settle();
    expect(await outcome).toEqual({ ok: false, refused: { error: "gone" } });
    expect((page.state() as Leader).requests).toEqual([]);
  });

  it("of a guest, or before it is known who plays, is refused at once and goes nowhere", async () => {
    for (const who of [null, undefined]) {
      const page = await opened(who);
      expect(await page.press("apply", { teamId: TEAM }).outcome).toEqual({ ok: false, refused: { error: "signedOut" } });
      cleanup();
    }
    expect(server.came).toEqual([]);
  });

  it("whose answer is lost pays once, however often the player presses", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    server.fates = ["lost", "away"];
    const { outcome } = page.press("deposit", HUNDRED);
    // Pressed again while it is on its way.
    page.press("deposit", HUNDRED);
    await settle(2_000);
    expect(await outcome).toEqual({ ok: false, refused: { error: "noConnection" } });
    // The coins may have gone, and nobody said how many are left.
    expect(page.refresh).toHaveBeenCalled();
    expect(page.applyBalance).not.toHaveBeenCalled();
    page.press("deposit", HUNDRED);
    await settle();
    expect(page.applyBalance.mock.calls).toEqual([[900]]);
    expect([server.bank, server.came.length, new Set(server.came.map(({ body }) => body.pressId)).size]).toEqual([100, 3, 1]);
  });

  it("asks for the purse where the answer does not tell of it, and only where coins can have moved", async () => {
    server.mine = asLeader();
    const page = await opened("Ann");
    page.press("apply/read", { teamId: TEAM });
    page.press("disband", { teamId: TEAM, on: true });
    server.fates = [{ says: { read: true } }, { says: { isNew: true } }];
    await settle();
    expect([page.refresh.mock.calls, page.applyBalance.mock.calls]).toEqual([[], []]);
    server.fates = [{ says: { isNew: true } }];
    page.press("give", { ...HUNDRED, player: keyOf("Ann") });
    await settle();
    expect(page.refresh).toHaveBeenCalledTimes(1);
    server.fates = [500];
    page.press("invest", HUNDRED);
    await settle(2_000);
    expect(page.refresh, "nobody knows whether they went into the crystal").toHaveBeenCalledTimes(2);
  });

  it("about one thing does not hold up another", async () => {
    server.mine = asLeader({ applicants: [person("Dan"), person("Eve")] });
    const page = await opened("Ann");
    const answers = ["Dan", "Eve"].map((name) => page.press("applications/answer", { teamId: TEAM, player: keyOf(name), accept: true }));
    expect(page.now().onWay).toHaveLength(2);
    await settle();
    expect((await Promise.all(answers.map(({ outcome }) => outcome))).map(({ ok }) => ok)).toEqual([true, true]);
    expect(server.came).toHaveLength(2);
  });

  it("without a team asks for the list and the link's team too: they may be full by now", async () => {
    server.links = { [CODE]: toJoin("Foxes") };
    server.list = { teams: [toJoin("Foxes"), toJoin("Wolves")], isAnyTeam: true, joinAnotherFrom: null };
    const page = await opened("Ben", CODE);
    server.fates = ["full"];
    server.links = { [CODE]: toJoin("Foxes", { members: 10 }) };
    server.list = { ...server.list, teams: [toJoin("Bears")] };
    page.press("apply", { teamId: "team-Foxes" });
    await settle();
    const state = page.state() as Outside;
    expect(state.link).toMatchObject({ name: "Foxes", standing: "full" });
    expect(typeof state.list === "object" && names(state.list.teams)).toEqual(["Bears"]);
    expect([...server.asked].sort()).toEqual([`by-invite/${CODE}`, "list", "mine"]);
  });
});

describe("an answer that comes late", () => {
  it("never takes the place of a newer one", async () => {
    server.mine = asMember({ bank: 1 });
    const page = await opened("Ben");
    server.waits = [5_000];
    act(() => page.now().refresh());
    await settle(10);
    server.mine = asMember({ bank: 2 });
    page.press("deposit", { teamId: TEAM, amount: 1 });
    await settle(10);
    expect((page.state() as Member).bank).toBe(2);
    await settle(10_000);
    expect((page.state() as Member).bank).toBe(2);
  });

  it("does not put an older purse over a newer one: when two presses cross, the account is asked", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    server.slow = [500];
    page.press("deposit", HUNDRED);
    page.press("deposit", { ...HUNDRED, amount: 200 });
    await settle(100);
    expect([page.applyBalance.mock.calls, page.refresh.mock.calls]).toEqual([[[700]], []]);
    await settle(1_000);
    expect([page.applyBalance.mock.calls, page.refresh.mock.calls]).toEqual([[[700]], [[]]]);
    page.press("deposit", HUNDRED);
    await settle();
    expect(page.applyBalance.mock.calls).toEqual([[700], [600]]);
  });

  it("to somebody who has left is shown to nobody after them, and their purse is not the next one's", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    server.waits = [500];
    act(() => page.now().refresh());
    const { outcome } = page.press("deposit", HUNDRED);
    server.mine = null;
    page.become("Cid");
    expect(page.state()).toEqual({ role: "asking" });
    await settle(1_000);
    expect((await outcome).ok).toBe(true);
    expect([page.state(), page.applyBalance.mock.calls, page.refresh.mock.calls]).toEqual([{ role: "failed" }, [], []]);
    // Nobody asks in the name of who has left.
    expect(server.asked).toEqual(["mine", "mine"]);
    expect(page.now().onWay).toEqual([]);
    page.become(null);
    expect(page.state()).toEqual({ role: "guest", link: null });
  });
});

describe("the social line", () => {
  it("has the team asked for anew, once for all that is told in one go", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    server.mine = asMember({ bank: 5 });
    for (let n = 0; n < 10; n += 1) {
      tell(line("granted", { player: { u: null, name: "Cid" }, by: null, amount: 1 }), changed);
      await settle(5);
    }
    for (let n = 0; n < 20; n += 1) await settle(10);
    expect(server.asked).toEqual(["mine"]);
    expect((page.state() as Member).bank).toBe(5);
    tell(changed);
    await settle(SOON);
    expect(server.asked).toHaveLength(2);
  });

  it("changes nothing with what somebody has written, and does with who comes", async () => {
    server.mine = asMember();
    await opened("Ben");
    tell(line("text", { author: null, text: "Hello" }), { type: "SOCIAL_PRESENCE", changes: [{ u: keyOf("Ben"), friend: false, online: true, place: null }] });
    await settle(SOON);
    expect(server.asked).toEqual([]);
    tell({ type: "SOCIAL_PRESENCE", changes: [{ u: keyOf("Cid"), friend: false, online: true, place: null }] });
    await settle(SOON);
    expect(server.asked).toEqual(["mine"]);
  });

  it("lets somebody in: the list goes and the team comes", async () => {
    server.mine = outside({ applied: [toJoin("Owls")] });
    server.list = { teams: [toJoin("Owls"), toJoin("Wolves")], isAnyTeam: true, joinAnotherFrom: null };
    const page = await opened("Ben");
    expect(names((page.state() as Outside).asked)).toEqual(["Owls"]);
    server.mine = asMember();
    tell({ ...changed, what: "self" });
    await settle(SOON);
    expect(page.state()).toMatchObject({ role: "member", name: "Owls" });
  });

  it("shows another crest when its pictures have come, those of its hall too, and all else at once", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    let come = (): void => undefined;
    const asked = vi.mocked(loadPicture).mockClear().mockReturnValue(new Promise((resolve) => (come = () => resolve(new Image()))));
    server.mine = asMember({ crest: "1-1-1-1-2-1-v1", bank: 7 });
    tell({ ...changed, what: "self" });
    await settle(SOON);
    expect(page.state()).toMatchObject({ bank: 7, crest: asMember().crest });
    expect(asked.mock.calls.map(([address]) => new URL(address).search)).toEqual(["?s=256", "?s=1024"]);
    come();
    await settle();
    expect(page.state()).toMatchObject({ bank: 7, crest: "1-1-1-1-2-1-v1" });
  });

  it("asks on a phone, which has no hall, for the small picture of another crest alone", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("820px"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    server.mine = asMember();
    await opened("Ben");
    const asked = vi.mocked(loadPicture).mockClear();
    server.mine = asMember({ crest: "1-1-1-1-2-1-v1" });
    tell({ ...changed, what: "self" });
    await settle(SOON);
    expect(asked.mock.calls.map(([address]) => new URL(address).search)).toEqual(["?s=256"]);
  });

  it("shows the crest of a team the player has come to at once", async () => {
    const page = await opened("Ben");
    vi.mocked(loadPicture).mockReturnValue(new Promise(() => undefined));
    server.mine = asMember();
    tell({ ...changed, what: "self" });
    await settle(SOON);
    expect(page.state()).toMatchObject({ role: "member", crest: asMember().crest });
  });

  it("that was away has everything asked for again when it is back", async () => {
    server.mine = asMember();
    await opened("Ben");
    tell(lineOpens);
    await settle(SOON);
    expect(server.asked).toEqual(["mine"]);
  });

  it("wakes nobody once the page is closed", async () => {
    server.mine = asMember();
    const page = await opened("Ben");
    tell(changed);
    page.close();
    await settle(SOON);
    expect(server.asked).toEqual([]);
  });
});

it("the days are counted on while the page stays open, and nobody is asked for them", async () => {
  server.mine = asMember({ closes: { at: inDays(3), by: person("Ann") } });
  const page = await opened("Ben");
  const days = () => (page.state() as Member).closes?.days;
  expect(days()).toBe(3);
  await settle(inDays(1, 0) - NOW + 60_000);
  expect(days()).toBe(2);
  expect(server.asked).toEqual([]);
});
