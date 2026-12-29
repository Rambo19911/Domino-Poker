// @vitest-environment happy-dom
import type { MyTeam, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { endFlights } from "../../lib/effects/coinFlight";
import { crystalPictures } from "../../lib/teams/crystalPictures";
import { teamTexts } from "../../lib/teams/texts";
import { forgetMoves, hidePage, inAir, moves, movesInAir, stubMoves, takenBack, wantMotion, wayOf, type Move } from "../effects/flights";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { layOut } from "../social/fakeLayout";
import { NOW, person } from "./answers";
import { grown, type Grown } from "./crystals";
import { openLayer as open, settle } from "./openLayer";
import { server, startServer } from "./server";

/** What moves round the crystal of a team: the coins somebody puts into it, and those it has paid the bank for yesterday. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const t = teamTexts("en");
type Mine = Extract<MyTeam, { readonly role: "member" }>;
type Paid = NonNullable<NonNullable<Mine["crystal"]>["paid"]>;
const [SAFE, PURSE, CRYSTAL] = [[80, 160], [800, 500], [660, 360]] as const;
const ROW = 31;

/** Where everything is. */
function placeOf(part: Element): readonly [number, number] | undefined {
  if (part.matches(".tmHeart")) return CRYSTAL;
  if (part.matches(".tmBank > .tmSafe")) return SAFE;
  if (part.matches(".tmSums dd")) return part.closest(".tmSums")!.querySelector("dd") === part ? PURSE : [800, 540];
  const mate = part.closest<HTMLElement>("li[data-u]");
  return mate !== null && part.matches(".cupAvatar") ? [50, 400 + mate.offsetTop] : undefined;
}
/** From where to where the coins in the air fly: each way once. */
const ways = (): readonly string[] => {
  const about = ({ x, y }: { readonly x: number; readonly y: number }): string => Object.entries({ safe: SAFE, purse: PURSE, crystal: CRYSTAL }).find(([, [left, top]]) => Math.hypot(left - x, top - y) < 32)?.[0] ?? "a face";
  return [...new Set(movesInAir().map((move) => `${about(wayOf(move)[0]!)} > ${about(wayOf(move).at(-1)!)}`))].sort();
};

/** Ben looks. In the order they joined. */
const sums = (of: Readonly<Record<string, number>>): Mine["members"] => Object.entries(of).map(([name, invested], nth) => ({ player: person(name), isLeader: nth === 0, invested, playedToday: false, presence: { online: true } }));
const BEFORE = { Ann: 9_000_000, Ben: 5_000_000, Cid: 6_000_000, Dan: 0 };
const team = (level: number, ahead: number, more: Grown = {}): Mine => ({ ...grown(level, ahead, { members: sums(BEFORE), ...more }), bank: more.bank ?? 0 });

const HAND = { detail: 1 };
const press = (button: HTMLElement, by: object = HAND): void => act(() => void fireEvent.click(button, by));
const dialog = () => within(screen.getByRole("dialog"));
const tell = (message: object): void => act(() => StubSocket.last.emit(message));
/** Time goes by as on a page: what is changed in it is seen at once, and not when all of it is over. */
const pass = async (ms: number): Promise<void> => {
  for (const until = performance.now() + ms; performance.now() < until; ) await settle(20);
};
const openAs = async (mine: Mine, who = "Ben"): Promise<void> => {
  server.mine = mine;
  await open({ who, isOnLine: true, balance: 50_000_000 });
  act(() => void StubSocket.last.up());
  await settle(20);
};
/** The server says that the team is another now. */
const become = async (mine: Mine): Promise<void> => {
  server.mine = mine;
  tell({ type: "SOCIAL_TEAM_CHANGED", what: "crystal", applicant: null });
  await settle(150);
};
const footBar = (): HTMLElement => document.querySelector<HTMLElement>(".tmFoot > .tmBar > i")!;
const rowOf = (name: string): HTMLElement => document.querySelector<HTMLElement>(`.tmMembers li[data-u="${person(name).u}"]`)!;
const names = (): readonly string[] => [...document.querySelectorAll(".tmMembers .tmMate")].map(({ textContent }) => textContent!);
const glideOf = (part: Element): readonly Move[] => moves.filter(({ element }) => element === part);
const fromTo = ({ frames }: Move): readonly unknown[] => frames.flatMap(({ transform }) => transform ?? []);
const pictures = (): readonly (string | null)[] => [...document.querySelectorAll(".tmCrystal img")].map((one) => one.getAttribute("src"));

beforeEach(() => {
  startServer();
  stubSockets();
  layOut();
  stubMoves(placeOf);
  // Rows of a list, each as high as the others.
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return [...(this.parentElement?.children ?? [])].indexOf(this) * ROW;
  });
  wantMotion(true);
  Object.assign(window, { innerWidth: 1366, innerHeight: 768 });
});
afterEach(() => {
  endFlights();
  hidePage(false);
  cleanup();
  forgetMoves();
  delete document.documentElement.dataset.themeMotion;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("own coins for the crystal", () => {
  const AFTER = { ...BEFORE, Ben: 10_000_000 };
  /** Types so many, and what the server says then. */
  async function invest(after: Mine, by: object = HAND, amount = 5_000_000): Promise<void> {
    press(screen.getByRole("button", { name: t("invest") }));
    act(() => void fireEvent.change(dialog().getByRole("textbox"), { target: { value: String(amount) } }));
    server.mine = after;
    press(dialog().getByRole("button", { name: t("doInvest", { coins: amount }) }), by);
    await settle(20);
  }

  it("fly out of what one has into the crystal; as they land both bars grow, and the own row goes up", async () => {
    await openAs(team(7, 3_000_000));
    expect(names()).toEqual(["Ann", "Cid", "Ben", "Dan"]);
    await invest(team(7, 8_000_000, { members: sums(AFTER) }));
    expect(ways()).toEqual(["purse > crystal"]);
    const lands = movesInAir().map(({ delay, duration }) => delay + duration);

    const [foot, own, up] = [glideOf(footBar()), glideOf(rowOf("Ben").querySelector(".tmBar > i")!), glideOf(rowOf("Ben"))];
    expect(foot.map(fromTo)).toEqual([[`scaleX(${3 / 15})`, `scaleX(${8 / 15})`]]);
    expect(own.map(fromTo)).toEqual([[`scaleX(${5 / 9})`, "scaleX(1)"]]);
    expect(names()).toEqual(["Ben", "Ann", "Cid", "Dan"]);
    expect(up.map(fromTo)).toEqual([[`translateY(${2 * ROW}px)`, "none"]]);
    for (const { delay, duration } of [...foot, ...own, ...up]) {
      expect(delay, "not before the first coin is there").toBeGreaterThan(Math.min(...lands) - 100);
      expect(delay).toBeLessThanOrEqual(Math.min(...lands));
      expect(delay + duration, "all of it is one moment").toBeLessThanOrEqual(1_000);
    }
    // What is said does not wait for them.
    expect(within(document.querySelector<HTMLElement>(".tmFoot")!).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("8000000");
    await pass(900);
    expect(inAir()).toHaveLength(0);
  });

  it("are as many as the crystal has taken, and not as many as were typed", async () => {
    await openAs(team(7, 3_000_000));
    server.fates = [{ says: { amount: 2, balance: 49_999_998, isNew: true } }];
    await invest(team(7, 3_000_002));
    expect(inAir()).toHaveLength(2);
  });

  it("that bring a new level fly as well; its picture and its number are simply there, and its bar begins anew", async () => {
    await openAs(team(7, 14_000_000));
    await invest(team(8, 4_000_000, { members: sums(AFTER) }));
    expect(ways()).toEqual(["purse > crystal"]);
    expect([screen.getByRole("heading", { name: t("level", { level: 8 }) }) !== null, pictures()[0]]).toEqual([true, crystalPictures(8).still]);
    expect([footBar().style.transform, glideOf(footBar())]).toEqual([`scaleX(${4 / 19})`, []]);
    expect(glideOf(rowOf("Ben"))).toHaveLength(1);
  });

  it("do not fly when they stay with the player, or after a key; nothing at all moves where less motion is wanted", async () => {
    await openAs(team(7, 3_000_000));
    server.fates = ["switched_off"];
    await invest(team(7, 3_000_000));
    expect(moves).toEqual([]);
    cleanup();
    startServer();
    await openAs(team(7, 3_000_000));
    await invest(team(7, 8_000_000, { members: sums(AFTER) }), { detail: 0 });
    expect([inAir().length, glideOf(footBar()).map(({ delay }) => delay)]).toEqual([0, [0]]);
    cleanup();
    moves.length = 0;
    startServer();
    document.documentElement.dataset.themeMotion = "static";
    await openAs(team(7, 3_000_000));
    await invest(team(7, 8_000_000, { members: sums(AFTER) }));
    expect([moves, names()[0], footBar().style.transform]).toEqual([[], "Ben", `scaleX(${8 / 15})`]);
  });

  it("leave nothing that goes on when the screen is closed in the middle", async () => {
    await openAs(team(7, 3_000_000));
    await invest(team(7, 8_000_000, { members: sums(AFTER) }));
    const [all, before] = [moves.length, takenBack()];
    cleanup();
    expect([inAir().length, takenBack() - before]).toEqual([0, all]);
  });
});

describe("what somebody else puts in", () => {
  const AFTER = { ...BEFORE, Cid: 18_000_000 };

  it("is seen on the bars and the rows at once, and no coin flies", async () => {
    await openAs(team(7, 0));
    await become(team(7, 12_000_000, { members: sums(AFTER) }));
    expect(inAir()).toHaveLength(0);
    expect(glideOf(footBar()).map((move) => [move.delay, ...fromTo(move)])).toEqual([[0, "scaleX(0)", `scaleX(${12 / 15})`]]);
    expect([names(), glideOf(rowOf("Cid")).map(fromTo), glideOf(rowOf("Ann")).map(fromTo), glideOf(rowOf("Ben"))]).toEqual([["Cid", "Ann", "Ben", "Dan"], [[`translateY(${ROW}px)`, "none"]], [[`translateY(${-ROW}px)`, "none"]], []]);
    expect([rowOf("Ann"), rowOf("Cid")].map((row) => glideOf(row)[0]!.frames.some(({ opacity }) => Number(opacity) < 0.3)), "who gives way is not read over who passes").toEqual([true, false]);
    // The largest has grown, so all the others are shorter beside it.
    expect(glideOf(rowOf("Ben").querySelector(".tmBar > i")!).map(fromTo)).toEqual([[`scaleX(${5 / 9})`, `scaleX(${5 / 18})`]]);
  });

  it("goes on from how it was the last time", async () => {
    await openAs(team(7, 0));
    await become(team(7, 12_000_000, { members: sums(AFTER) }));
    await become(team(7, 14_000_000, { members: sums({ ...AFTER, Ann: 20_000_000 }) }));
    expect(glideOf(footBar()).map(fromTo).at(-1)).toEqual([`scaleX(${12 / 15})`, `scaleX(${14 / 15})`]);
    expect([names(), glideOf(rowOf("Ann")).map(fromTo)]).toEqual([["Ann", "Cid", "Ben", "Dan"], [[`translateY(${-ROW}px)`, "none"], [`translateY(${ROW}px)`, "none"]]]);
  });

  it("is not in a list that tells of no coins: who goes away there is simply further down", async () => {
    const members = (gone: string | null) => sums(BEFORE).map(({ invested: _, ...mate }) => ({ ...mate, presence: mate.player.name === gone ? { online: false as const, seenAt: NOW } : { online: true as const } }));
    await openAs(team(7, 0, { members: members(null) }));
    const before = names();
    await become(team(7, 0, { members: members(before[0]!) }));
    expect(names()).toEqual([...before.slice(1), before[0]]);
    expect(moves).toEqual([]);
  });

  it("does not take a row from under the hand: it goes to its place when the hand has been still", async () => {
    await openAs(team(7, 0));
    act(() => void fireEvent.pointerMove(rowOf("Ben")));
    await become(team(7, 12_000_000, { members: sums(AFTER) }));
    expect([names(), glideOf(rowOf("Cid"))]).toEqual([["Ann", "Cid", "Ben", "Dan"], []]);
    await settle(1_050);
    expect([names()[0], glideOf(rowOf("Cid")).length]).toEqual(["Cid", 1]);
  });

  it("is simply so for a page nobody sees", async () => {
    await openAs(team(7, 0));
    hidePage(true);
    await become(team(7, 12_000_000, { members: sums(AFTER) }));
    expect([moves, footBar().style.transform]).toEqual([[], `scaleX(${12 / 15})`]);
  });
});

describe("the coins of yesterday", () => {
  const PAID: Paid = { day: "20261227", income: 143_500, own: 13_200, isSeen: false };
  const paying = (paid: Partial<Paid> | null = {}, more: Grown = {}): Mine => {
    const mine = team(7, 0, { bank: 1_143_500, ...more });
    return { ...mine, crystal: { ...mine.crystal!, paid: paid === null ? null : { ...PAID, ...paid } } };
  };
  const inBank = (): string => document.querySelector(".tmBankSum")!.textContent!;
  const words = (): readonly string[] => [...document.querySelectorAll(".tmPaid[data-told] > span")].map(({ textContent }) => textContent!);
  const SAID = [t("crystalPaid", { coins: 143_500 }), t("yourGameAdded", { coins: 13_200 })];
  const told = (): readonly unknown[] => server.came.filter(({ path }) => path === "seen").map(({ body }) => body);
  const TOLD = { teamId: grown(7).teamId, day: PAID.day };
  /** So long after it was opened the screen has been looked at. */
  const OPENS = 1_000;
  /** The server hears of it, and says so from then on. */
  const hears = (): void => void (server.mine = paying({ isSeen: true }));

  it("fly out of the crystal into the bank once the screen has opened, and its number rises with them; the server hears of it once", async () => {
    await openAs(paying());
    expect([inBank(), words(), told(), inAir().length]).toEqual(["1,000,000", [], [], 0]);
    server.mine = paying({ isSeen: true });
    await pass(OPENS);
    expect([ways(), words(), told()]).toEqual([["crystal > safe"], SAID, [TOLD]]);
    // The answer that says that it was seen has come, and nothing is taken back.
    expect([inBank(), inAir().length > 3]).toEqual(["1,000,000", true]);
    await pass(1_700);
    expect([inBank(), words(), inAir().length, told().length]).toEqual(["1,143,500", SAID, 0, 1]);
  });

  it("have flown for good: not the next time on this day, nor on another device", async () => {
    await openAs(paying());
    hears();
    await pass(OPENS + 50);
    cleanup();
    moves.length = 0;
    await openAs(paying({ isSeen: true }));
    await pass(OPENS + 50);
    expect([moves, inBank(), words(), document.querySelector(".tmPaid"), told().length]).toEqual([[], "1,143,500", [], null, 1]);
  });

  it("have flown for good for whoever goes to another tab and comes back", async () => {
    await openAs(paying());
    await pass(OPENS + 1_700);
    const flown = moves.length;
    act(() => hidePage(true));
    act(() => hidePage(false));
    await settle(20);
    expect([moves.length, told().length]).toEqual([flown, 1]);
  });

  it("fly in the same tab for another player, and for one who is in another team by now", async () => {
    await openAs(paying());
    await pass(OPENS + 50);
    for (const [mine, who] of [[paying(), "Ann"], [{ ...paying(), teamId: "team-Foxes" }, "Ann"]] as const) {
      cleanup();
      moves.length = 0;
      await openAs(mine, who);
      await pass(OPENS + 50);
      expect([ways(), told().at(-1)], mine.teamId).toEqual([["crystal > safe"], { ...TOLD, teamId: mine.teamId }]);
    }
    expect(told()).toHaveLength(3);
  });

  it("fly once also when the server never hears of it: it is told again the next time, and nothing is shown", async () => {
    await openAs(paying());
    server.fates = ["away", "away"];
    await pass(OPENS + 50);
    expect(ways()).toEqual(["crystal > safe"]);
    await pass(1_200);
    expect(told()).toEqual([TOLD, TOLD]);
    cleanup();
    moves.length = 0;
    await openAs(paying());
    await pass(OPENS + 50);
    expect([moves, inBank(), words(), told().length]).toEqual([[], "1,143,500", [], 3]);
  });

  it("fly the next time when the screen was closed before they began", async () => {
    await openAs(paying());
    cleanup();
    await pass(OPENS);
    expect([told(), moves]).toEqual([[], []]);
    await openAs(paying());
    await pass(OPENS);
    expect([ways(), told()]).toEqual([["crystal > safe"], [TOLD]]);
  });

  it("are gone with the screen when it is closed in the middle, and do not fly again", async () => {
    await openAs(paying());
    await pass(OPENS + 50);
    expect(inAir().length).toBeGreaterThan(3);
    const flying = moves.length;
    cleanup();
    expect([inAir().length, takenBack()]).toEqual([0, flying]);
    moves.length = 0;
    // Its answer was lost with the page.
    await openAs(paying());
    await pass(OPENS + 50);
    expect(moves).toEqual([]);
  });

  it("are of two days when the page is open as the next one is paid", async () => {
    await openAs(paying({ isSeen: true }));
    await pass(OPENS + 50);
    expect(moves).toEqual([]);
    server.mine = paying({ day: "20261228" }, { bank: 1_287_000 });
    tell({ type: "SOCIAL_TEAM_CHANGED", what: "bank", applicant: null });
    await settle(150);
    expect([ways(), words(), inBank(), told()]).toEqual([["crystal > safe"], SAID, "1,143,500", [{ ...TOLD, day: "20261228" }]]);
    await pass(1_700);
    expect(inBank()).toBe("1,287,000");
  });

  it("do not fly when another device has shown them meanwhile", async () => {
    await openAs(paying());
    await settle(300);
    await become(paying({ isSeen: true }));
    await pass(OPENS);
    expect([inAir().length, words(), inBank(), told()]).toEqual([0, [], "1,143,500", []]);
  });

  it("say nothing of a game to who has not played, and never take the bank for emptier than it is", async () => {
    await openAs(paying({ own: 0 }, { bank: 50_000 }));
    expect(inBank()).toBe("0");
    expect(document.querySelector(".tmBank > .tmSafe")!.hasAttribute("data-empty")).toBe(true);
    await pass(OPENS + 20);
    expect(words()).toEqual([SAID[0]]);
    await pass(1_700);
    expect([inBank(), document.querySelector(".tmBank > .tmSafe")!.hasAttribute("data-empty")]).toEqual(["50,000", false]);
  });

  it("without motion are in the bank, and are told of", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const sums = new Set<string>();
    const eye = new MutationObserver(() => void sums.add(document.querySelector(".tmBankSum")?.textContent ?? ""));
    eye.observe(document.body, { childList: true, characterData: true, subtree: true });
    await openAs(paying());
    await pass(100);
    eye.disconnect();
    expect([moves, inBank(), words(), told()]).toEqual([[], "1,143,500", SAID, [TOLD]]);
    expect([...sums].filter(Boolean), "it was never seen to be less").toEqual(["1,143,500"]);
  });

  it("wait until the screen has opened, also for whoever goes away and comes back meanwhile", async () => {
    await openAs(paying());
    act(() => hidePage(true));
    act(() => hidePage(false));
    await settle(20);
    expect([inAir().length, told()]).toEqual([0, []]);
    await pass(OPENS);
    expect(ways()).toEqual(["crystal > safe"]);
  });

  it("wait for whoever has the page in a tab they do not see", async () => {
    hidePage(true);
    await openAs(paying());
    await pass(OPENS + 50);
    expect([inAir().length, told()]).toEqual([0, []]);
    act(() => hidePage(false));
    await settle(20);
    expect([ways(), told()]).toEqual([["crystal > safe"], [TOLD]]);
    // Whoever goes away in the middle finds all of it in the bank.
    act(() => hidePage(true));
    expect(inAir()).toHaveLength(0);
    await pass(1_700);
    expect(inBank()).toBe("1,143,500");
  });

  it("fly beside what the leader gives in the same moment", async () => {
    await openAs(paying());
    await pass(OPENS + 20);
    const line: social.TeamLine = { seq: 1, at: NOW, kind: "gaveEach", by: { u: person("Ann").u, name: "Ann" }, amount: 700 };
    tell({ type: "SOCIAL_TEAM_LINE", line, notice: false });
    expect(ways()).toEqual(["crystal > safe", "safe > a face"]);
  });

  it("are not there for a team that got none, or whose server is older", async () => {
    for (const mine of [paying(null), team(7, 0, { bank: 1_143_500 })]) {
      await openAs(mine);
      await pass(OPENS + 20);
      expect([moves, inBank(), document.querySelector(".tmPaid"), told()]).toEqual([[], "1,143,500", null, []]);
      cleanup();
    }
  });

  it("are told of on a phone where the bank is, without a flight: the crystal is behind another tab", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openAs(paying());
    await pass(OPENS + 50);
    expect(told(), "nobody has looked at the bank").toEqual([]);
    press(screen.getByRole("tab", { name: t("bank") }));
    await pass(OPENS + 50);
    expect([inAir().length, words(), told()]).toEqual([0, SAID, [TOLD]]);
  });
});

describe("a lamp", () => {
  const lit = (): number => document.querySelectorAll(".tmLamps [data-lit]").length;

  it("lights when a member has finished a game at a table while somebody looks", async () => {
    await openAs(team(7, 0));
    expect(lit()).toBe(0);
    server.mine = team(7, 0, { members: sums(BEFORE).map((mate, nth) => ({ ...mate, playedToday: nth === 2 })) });
    const cid = (place: social.Place | null) => ({ type: "SOCIAL_PRESENCE", changes: [{ u: person("Cid").u, friend: false, online: true, place }] });
    tell(cid({ kind: "poker", state: "playing" }));
    await settle(150);
    expect(lit()).toBe(0);
    tell(cid(null));
    await settle(150);
    expect(lit()).toBe(1);
  });
});
