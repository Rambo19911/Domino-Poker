// @vitest-environment happy-dom
import type { MyTeam } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Locale } from "../../lib/i18n";
import { shortAmount } from "../../lib/teams/amount";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asLeader, inDays, NOW, person } from "./answers";
import { grown } from "./crystals";
import { openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** Who has put how much into the crystal: on a computer in the list of the members, on a phone in one of its own under the crystal. */

type Mates = Extract<MyTeam, { readonly role: "member" }>["members"];
let isPhone = false;

/** Of each a name, the coins, and for how many days they were away; `undefined` coins: a server that tells of none. The first leads. */
const mates = (...of: readonly (readonly [name: string, invested: number | undefined, away?: number])[]): Mates =>
  of.map(([name, invested, away = 0], nth) => ({
    player: person(name),
    isLeader: nth === 0,
    ...(invested === undefined ? {} : { invested }),
    presence: away === 0 ? { online: true } : { online: false, seenAt: inDays(-away) }
  }));
/** In the order they joined. Ben looks. */
const OWLS = mates(["Ann", 0], ["Ben", 6_900_000, 2], ["Cid", 12_400_000, 12], ["Dan", 0], ["Eve", 700_000]);

const openAs = async (members: Mates, { language = "en", ...setup }: Partial<Setup> & { readonly language?: Locale } = {}): Promise<void> => {
  server.mine = grown(7, 6_200_000, { members });
  await open({ who: "Ben", locale: language, ...setup });
  if (isPhone) act(() => void fireEvent.click(screen.getByRole("tab", { name: teamTexts(language)("tabCrystal") })));
};
const t = teamTexts("en");
const list = (): HTMLElement => screen.getByRole("region", { name: t(isPhone ? "contributions" : "members") });
const rows = (): readonly HTMLElement[] => within(list()).getAllByRole("listitem").filter((row) => row.querySelector(".tmMate") !== null);
const nameIn = (row: HTMLElement): string => row.querySelector(".tmMate")!.textContent!;
const names = (): readonly string[] => rows().map(nameIn);
const row = (name: string): HTMLElement => rows().find((one) => nameIn(one) === name)!;
const sums = (): readonly (string | undefined)[] => rows().map((one) => one.querySelector(".tmSum")?.textContent ?? undefined);
/** How much of its whole length each bar is long. */
const bars = (): readonly number[] => rows().map((one) => Number(/^scaleX\((.+)\)$/u.exec(one.querySelector<HTMLElement>(".tmBar > i")!.style.transform)![1]));
/** The server says that the team is another now. */
const become = async (members: Mates): Promise<void> => {
  server.mine = grown(7, 6_200_000, { members });
  act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "crystal", applicant: null }));
  await settle(200);
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  startServer();
  stubSockets();
  isPhone = false;
  play.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") || (isPhone && query === "(max-width: 820px)"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([["in the list of the members", false], ["under the crystal of a phone", true]])("who has invested how much, %s", (_where, phone) => {
  beforeEach(() => void (isPhone = phone));

  it("begins with the largest, whose bar is the longest and measures the others; two with nothing stand last, as they joined", async () => {
    await openAs(OWLS);
    expect(names()).toEqual(["Cid", "Ben", "Eve", "Ann", "Dan"]);
    expect(sums()).toEqual(["12.4M", "6.9M", "700K", "0", "0"]);
    expect(bars()).toEqual([1, 6_900_000 / 12_400_000, 700_000 / 12_400_000, 0, 0]);
    // No sum of them all: that is the crystal's own.
    expect(list().textContent).not.toContain(shortAmount("en", 20_000_000));
  });

  it("puts whoever joined first before another with as much", async () => {
    await openAs(mates(["Ann", 500], ["Ben", 900, 3], ["Cid", 900], ["Dan", 500]));
    expect(names()).toEqual(["Ben", "Cid", "Ann", "Dan"]);
    expect(bars()).toEqual([1, 1, 5 / 9, 5 / 9]);
  });

  it("has no bar at all where nobody has invested, and a whole one for who is alone", async () => {
    await openAs(mates(["Ann", 0], ["Ben", 0]));
    expect([names(), sums(), bars()]).toEqual([["Ann", "Ben"], ["0", "0"], [0, 0]]);
    cleanup();
    await openAs(mates(["Ben", 300]));
    expect([names(), sums(), bars()]).toEqual([["Ben"], ["300"], [1]]);
  });

  it("marks the row of who looks, says every sum in full, and opens the card of whom one presses", async () => {
    await openAs(OWLS);
    expect(rows().filter((one) => one.hasAttribute("data-me"))).toEqual([row("Ben")]);
    expect(within(row("Cid")).getByRole("img", { name: t("inTheCrystal", { coins: 12_400_000 }) }).textContent).toBe("12.4M");
    // The button of the card lies over the row: what is short is told by the row to who points at it.
    expect(row("Cid").title.endsWith(` · ${t("inTheCrystal", { coins: 12_400_000 })}`)).toBe(true);
    act(() => void fireEvent.click(row("Cid").querySelector<HTMLElement>(".openPlayer")!));
    expect(screen.getByRole("dialog").textContent).toContain("Cid");
    expect(play).toHaveBeenLastCalledWith("uiClick");
  });

  it("follows what others invest: the order, the sums and the length of every bar; who has left is in it no more", async () => {
    await openAs(OWLS, { isOnLine: true });
    act(() => void StubSocket.last.up());
    await become(mates(["Ann", 24_800_000], ["Ben", 6_900_000, 2], ["Cid", 12_400_000, 12], ["Dan", 0]));
    expect(names()).toEqual(["Ann", "Cid", "Ben", "Dan"]);
    expect(sums()).toEqual(["24.8M", "12.4M", "6.9M", "0"]);
    expect(bars()).toEqual([1, 0.5, 6_900_000 / 24_800_000, 0]);
  });

  it("moves no row under a hand that is at work on it, though its sum is new", async () => {
    await openAs(OWLS, { isOnLine: true });
    act(() => void StubSocket.last.up());
    act(() => void fireEvent.pointerDown(row("Ben")));
    await become(mates(["Ann", 24_800_000], ["Ben", 6_900_000, 2], ["Cid", 12_400_000, 12], ["Dan", 0], ["Eve", 700_000]));
    expect(names()).toEqual(["Cid", "Ben", "Eve", "Ann", "Dan"]);
    expect(sums()).toEqual(["12.4M", "6.9M", "700K", "24.8M", "0"]);
  });

  it("writes the sums as the language does", async () => {
    await openAs(OWLS, { language: "de" });
    expect([...document.querySelectorAll(".tmSum")].map(({ textContent }) => textContent)).toEqual([12_400_000, 6_900_000, 700_000, 0, 0].map((coins) => shortAmount("de", coins)));
  });
});

describe("where nothing is said of the sums", () => {
  const OLDER = mates(["Ann", undefined, 3], ["Ben", undefined], ["Cid", undefined, 1]);

  it("the list of the members is that of a server that knows none: those who are here first", async () => {
    await openAs(OLDER);
    expect([names(), sums()]).toEqual([["Ben", "Cid", "Ann"], [undefined, undefined, undefined]]);
    expect(list().querySelector(".tmBar")).toBeNull();
    expect(row("Cid").title).toBe(`Cid · ${t("awayFor", { when: t("daysAgo", { count: 1 }) })}`);
  });

  it("a phone has no list under the crystal, and never one in the tab of the members", async () => {
    isPhone = true;
    await openAs(OLDER);
    expect(screen.queryByRole("region", { name: t("contributions") })).toBeNull();
    cleanup();
    await openAs(OWLS);
    act(() => void fireEvent.click(screen.getByRole("tab", { name: t("members") })));
    const members = screen.getByRole("region", { name: t("members") });
    expect([...members.querySelectorAll(".tmMate")].map(({ textContent }) => textContent)).toEqual(["Ann", "Dan", "Eve", "Ben", "Cid"]);
    expect(members.querySelector(".tmSum, .tmBar")).toBeNull();
  });
});

it("keeps in the list of a leader what can be done about a member beside the sum, and whose place is free", async () => {
  const [ann, ben, cid] = asLeader().members;
  server.mine = asLeader({ members: [{ ...ann!, invested: 5 }, { ...ben!, invested: 0 }, { ...cid!, invested: 9, presence: { online: false, seenAt: inDays(-12) } }] });
  await open({ who: "Ann" });
  expect(names()).toEqual(["Cid", "Ann", "Ben"]);
  const cids = within(row("Cid"));
  expect(cids.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual([expect.stringContaining("Cid"), t("remove"), t("memberMore", { name: "Cid" })]);
  expect([cids.getByRole("img", { name: t("awayFor", { when: t("daysAgo", { count: 12 }) }) }).textContent, cids.getByText("9")]).toEqual([t("daysAgo", { count: 12 }), row("Cid").querySelector(".tmSum")]);
  expect(list().querySelectorAll(".tmFree")).toHaveLength(7);
  expect(row("Cid").getAttribute("data-u")).toBe(keyOf("Cid"));
});
