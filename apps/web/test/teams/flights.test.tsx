// @vitest-environment happy-dom
import type { KeptChat, MyTeam, social } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { endFlights } from "../../lib/effects/coinFlight";
import { teamTexts } from "../../lib/teams/texts";
import { forgetMoves, hidePage, inAir, moves, movesInAir, stubMoves, wantMotion, wayOf } from "../effects/flights";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { layOut, scrollTo } from "../social/fakeLayout";
import { asLeader, asMember, NOW, person, wants } from "./answers";
import { onClose, openLayer as open, settle } from "./openLayer";
import { server, startServer } from "./server";

vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

/** What flies in the screen of a team: whose coins go where, who sees the crown go over, and when nothing moves at all. */

type Line = social.TeamLine;
const t = teamTexts("en");
const who = (name: string) => ({ u: person(name).u, name });
const [SAFE, PURSE] = [[80, 160], [800, 500]] as const;
const MATES = ["Ann", "Ben", "Cid"];
/** Beside whom a row of the members stands, by the server's order: those who are here first. */
const mateAt = (name: string): number => 400 + 40 * MATES.indexOf(name);
const ROWS_OF_CHAT = 1100;

/** Where everything is, on a computer. */
function placeOf(part: Element): readonly [number, number] | undefined {
  const mate = part.closest<HTMLElement>("[data-u]");
  if (mate !== null) {
    const y = mateAt(MATES.find((name) => who(name).u === mate.dataset.u)!);
    if (part.matches(".cupAvatar")) return [50, y];
    if (part.matches(".tmMate > span")) return [150, y];
    if (part.matches(".tmMate > img")) return [220, y];
  }
  if (part.matches(".tmBank > .tmSafe")) return SAFE;
  if (part.matches(".tmSums dd")) return part.closest(".tmSums")!.querySelector("dd") === part ? PURSE : [800, 540];
  if (part.matches(".tmRequests .cupAvatar")) return [50, 280];
  const line = part.closest<HTMLElement>("[data-seq]");
  if (line === null) return undefined;
  if (part === line.firstElementChild) return [1000, 600];
  return part === line && !unseen.has(Number(line.dataset.seq)) ? [ROWS_OF_CHAT, 600] : undefined;
}
/** The lines that are out of view. */
const unseen = new Set<number>();

/** Every team is one of its own. */
let teams = 0;
type Name = "Ann" | "Ben" | "Cid";
/** The team as `reader` is told of it while `leader` leads. */
function ledBy(leader: Name, reader: Name): Extract<MyTeam, { readonly role: "leader" | "member" }> {
  const crowned = <Mate extends { readonly player: social.Person }>(mates: readonly Mate[]) => mates.map((mate) => ({ ...mate, isLeader: mate.player.name === leader }));
  const teamId = `team-${teams}`;
  return reader === leader ? asLeader({ teamId, applicants: [], members: crowned(asLeader().members) }) : asMember({ teamId, members: crowned(asMember().members) });
}
interface Opened {
  readonly leader?: Name;
  readonly mine?: Partial<MyTeam>;
  readonly chat?: Partial<KeptChat>;
  readonly balance?: number;
}
const openAs = async (reader: Name, { leader = "Ann", mine = {}, chat = {}, balance = 50_000 }: Opened = {}) => {
  server.mine = { ...ledBy(leader, reader), ...mine } as MyTeam;
  server.chat = { lines: [], requests: [], readSeq: chat.lines?.at(-1)?.seq ?? 0, ...chat };
  const page = await open({ who: reader, isOnLine: true, balance });
  act(() => void StubSocket.last.up());
  await settle(20);
  return page;
};
const HAND = { detail: 1 };
/** The keyboard's press counts no clicks. */
const KEY = { detail: 0 };
type With = typeof HAND | typeof KEY;
const press = (button: HTMLElement, by: With = HAND): void => act(() => void fireEvent.click(button, by));
const tell = (message: object): void => act(() => StubSocket.last.emit(message));
const hear = (line: Line): void => tell({ type: "SOCIAL_TEAM_LINE", line, notice: false });
const bank = (): HTMLElement => screen.getByRole("region", { name: t("bank") });
const dialog = (): HTMLElement => screen.getByRole("dialog");
const isOpen = (): boolean => screen.queryAllByRole("dialog").some((window) => !window.hasAttribute("inert"));
const inDialog = (name: string): HTMLElement => within(dialog()).getByRole("button", { name });

/** From where to where the coins in the air fly: each way once. */
function ways(): readonly string[] {
  const about = ([x, y]: readonly [number, number]): string => {
    const known: Readonly<Record<string, readonly [number, number]>> = { safe: SAFE, purse: PURSE, list: [50, 280], chat: [1000, 600], ...Object.fromEntries(MATES.map((name) => [name, [50, mateAt(name)]])) };
    return Object.entries(known).find(([, [left, top]]) => Math.hypot(left - x, top - y) < 32)?.[0] ?? `${x},${y}`;
  };
  return [...new Set(movesInAir().map((move) => ((way) => `${about([way[0]!.x, way[0]!.y])} > ${about([way.at(-1)!.x, way.at(-1)!.y])}`)(wayOf(move))))].sort();
}

beforeEach(() => {
  teams += 1;
  unseen.clear();
  startServer();
  stubSockets();
  layOut();
  stubMoves(placeOf);
  wantMotion(true);
  Object.assign(window, { innerWidth: 1366, innerHeight: 768 });
  onClose.mockReset();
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

describe("own coins for the bank", () => {
  async function deposit(by: With = HAND): Promise<void> {
    press(within(bank()).getByRole("button", { name: t("deposit") }));
    press(inDialog("10,000"));
    if (server.fates.length === 0) server.mine = { ...server.mine!, bank: 11_000 } as MyTeam;
    press(inDialog(t("doDeposit", { coins: 10_000 })), by);
    await settle(20);
  }

  it("fly from what one has into the safe once the server has them, and the sum beats once, as the last one lands", async () => {
    await openAs("Ben");
    await deposit();
    expect(ways()).toEqual(["purse > safe"]);
    const lands = Math.max(...movesInAir().map(({ delay, duration }) => delay + duration));
    const beats = moves.filter(({ element }) => element === bank().querySelector(".tmBankSum"));
    expect(beats).toHaveLength(1);
    expect(beats[0]!.delay).toBeGreaterThan(lands - 100);
    expect(beats[0]!.delay).toBeLessThanOrEqual(lands);
    // What it says does not wait for them.
    expect(bank().querySelector("[aria-label^='In the bank']")!.getAttribute("aria-label")).toMatch(/: 11000$/u);
    await settle(900);
    expect(inAir()).toHaveLength(0);
  });

  it("do not fly when they stay with the player, after a key, or where less motion is wanted: the bank has them all the same", async () => {
    await openAs("Ben");
    server.fates = ["switched_off"];
    await deposit();
    expect(inAir()).toHaveLength(0);
    cleanup();
    for (const calm of ["key", "less motion"] as const) {
      startServer();
      if (calm === "less motion") document.documentElement.dataset.themeMotion = "static";
      await openAs("Ben");
      await deposit(calm === "key" ? KEY : HAND);
      expect([calm, inAir().length, isOpen(), server.bank]).toEqual([calm, 0, false, 10_000]);
      cleanup();
    }
  });
});

describe("coins out of the bank", () => {
  const benAsks = wants("Ben", 300);
  const card: Line = { seq: 1, at: NOW, kind: "request", player: who("Ben"), requestId: benAsks.requestId, amount: 300, reason: "The cup" };
  const waits = { mine: { bank: 5_000, requests: [benAsks] }, chat: { lines: [card], requests: [{ requestId: benAsks.requestId, state: "open" as const, granted: null, answer: null }] } };
  const tick = (part: string): HTMLElement => within(document.querySelector<HTMLElement>(part)!).getByTitle(t("approve"));
  /** A press does nothing until the rows have stood still for so long. */
  const rest = (): Promise<void> => settle(620);

  it.each([
    [".tmRequests", "safe > list"],
    [".tmChat", "safe > chat"]
  ])("fly to whoever has asked, where the leader has said yes (%s)", async (part, way) => {
    await openAs("Ann", waits);
    await rest();
    press(tick(part));
    await settle(20);
    expect(ways()).toEqual([way]);
  });

  it("stay where they are after a key", async () => {
    await openAs("Ann", waits);
    await rest();
    press(tick(".tmRequests"), KEY);
    await settle(20);
    expect([server.came.length, inAir().length]).toEqual([1, 0]);
  });

  it("given unasked fly to one, to each, or to the leader themself", async () => {
    await openAs("Ann", { mine: { bank: 5_000 }, balance: 0 });
    const give = async (toEach: boolean): Promise<void> => {
      press(screen.getByRole("button", { name: t("memberMore", { name: "Ben" }) }));
      press(screen.getByRole("menuitem", { name: t("giveCoins") }));
      if (toEach) press(inDialog(t("toEach")));
      press(inDialog("1,000"));
      press(inDialog(t("doGive", { coins: 1_000 })));
      await settle(20);
    };
    await give(false);
    expect(ways()).toEqual(["safe > Ben"]);
    act(endFlights);
    await settle(250);
    await give(true);
    expect(ways()).toEqual(["safe > Ann", "safe > Ben", "safe > Cid"]);
    act(endFlights);
    await settle(250);
    press(within(bank()).getByRole("button", { name: t("take") }));
    press(inDialog("1,000"));
    press(inDialog(t("doTake", { coins: 1_000 })));
    await settle(20);
    expect(ways()).toEqual(["safe > Ann"]);
  });

  it("fly to a member who looks when they are theirs, and to nobody when they are somebody else's or their own press", async () => {
    await openAs("Ben");
    const [granted, each] = [
      (seq: number, name: string, by: string | null): Line => ({ seq, at: NOW, kind: "granted", player: who(name), by: by === null ? null : who(by), amount: 700 }),
      (seq: number, by: string): Line => ({ seq, at: NOW, kind: "gaveEach", by: who(by), amount: 700 })
    ];
    for (const line of [granted(1, "Cid", "Ann"), granted(2, "Ann", null), granted(3, "Ben", null), each(4, "Ben"), { seq: 5, at: NOW, kind: "deposit", player: who("Ben"), amount: 5 } as Line]) hear(line);
    expect(inAir()).toHaveLength(0);
    hear(granted(6, "Ben", "Ann"));
    expect(ways()).toEqual(["safe > Ben"]);
    act(endFlights);
    hear(each(7, "Ann"));
    expect(ways()).toEqual(["safe > Ben"]);
  });
});

describe("the crown", () => {
  const says = (seq: number): Line => ({ seq, at: NOW, kind: "text", author: person("Ann"), text: `words ${seq}` });
  const leads = (seq: number, name: string, by: string | null): Line => ({ seq, at: NOW, kind: "leader", player: who(name), by: by === null ? null : who(by) });
  /** Beside the names of whom it goes. */
  const crownWay = (): string | null => {
    const [move] = movesInAir();
    if (move === undefined) return null;
    const nameAt = (y: number): string => MATES.find((name) => Math.abs(mateAt(name) - y) < 1) ?? String(y);
    const way = wayOf(move);
    return `${nameAt(way[0]!.y)} > ${nameAt(way.at(-1)!.y)}`;
  };
  const read = (): readonly unknown[] => server.came.filter(({ path }) => path === "chat/read").map(({ body }) => body.seq);
  /** The server says who leads now. */
  async function becomes(leader: Name, reader: Name, line: Line): Promise<void> {
    server.mine = ledBy(leader, reader);
    server.chat = { ...server.chat!, lines: [...server.chat!.lines, line] };
    hear(line);
    expect(inAir(), "the list still shows who led").toHaveLength(0);
    await settle(150);
  }

  it("flies to the new leader before the eyes of who looks, once", async () => {
    await openAs("Cid", { chat: { lines: [says(1)] } });
    await settle(1_000);
    await becomes("Ben", "Cid", leads(2, "Ben", "Ann"));
    expect(crownWay()).toBe("Ann > Ben");
    expect(movesInAir()[0]!.delay).toBe(0);
    await settle(900);
    expect(inAir()).toHaveLength(0);
    hear(says(3));
    await settle(150);
    expect(inAir()).toHaveLength(0);
  });

  it("flies from whoever led last when the team is handed on again, and from the first one when that went too fast to be seen", async () => {
    await openAs("Cid");
    await settle(1_000);
    await becomes("Ben", "Cid", leads(1, "Ben", "Ann"));
    act(endFlights);
    await becomes("Cid", "Cid", leads(2, "Cid", "Ben"));
    expect(crownWay()).toBe("Ben > Cid");
    act(endFlights);
    server.mine = ledBy("Ben", "Cid");
    hear(leads(3, "Ann", "Cid"));
    hear(leads(4, "Ben", "Ann"));
    await settle(150);
    expect(crownWay()).toBe("Cid > Ben");
  });

  it("flies for who comes later as soon as the screen has opened, and not the next time", async () => {
    const chat = { lines: [says(1), leads(2, "Ben", "Ann"), leads(3, "Cid", "Ben"), says(4)], readSeq: 1 };
    await openAs("Ben", { leader: "Cid", chat });
    expect(crownWay()).toBe("Ann > Cid");
    expect(movesInAir()[0]!.delay).toBeGreaterThan(800);
    expect(read()).toEqual([4]);
    cleanup();
    expect(inAir()).toHaveLength(0);
    await openAs("Ben", { leader: "Cid", chat: { ...chat, readSeq: 4 } });
    expect(inAir()).toHaveLength(0);
  });

  it("waits until the line that tells of it is seen", async () => {
    unseen.add(30);
    const lines = [...Array.from({ length: 29 }, (_, nth) => says(nth + 1)), leads(30, "Ben", "Ann"), ...Array.from({ length: 20 }, (_, nth) => says(nth + 31))];
    await openAs("Cid", { leader: "Ben", chat: { lines, readSeq: 1 } });
    expect(inAir()).toHaveLength(0);
    scrollTo(1_200);
    await settle(2_050);
    expect(crownWay()).toBe("Ann > Ben");
  });

  it("flies for the two it is about, wherever they read, and the server hears that they know", async () => {
    unseen.add(2);
    for (const reader of ["Ben", "Ann"] as const) {
      startServer();
      await openAs(reader, { leader: "Ben", chat: { lines: [says(1), leads(2, "Ben", "Ann")], readSeq: 1 } });
      expect([reader, crownWay(), read()]).toEqual([reader, "Ann > Ben", [2]]);
      cleanup();
    }
  });

  it.each([
    [HAND, "Ann > Ben"],
    [KEY, null]
  ])("does not fly for who has handed the team over by the keyboard (%o)", async (by, way) => {
    await openAs("Ann");
    press(screen.getByRole("button", { name: t("memberMore", { name: "Ben" }) }), by);
    press(screen.getByRole("menuitem", { name: t("makeLeader") }), by);
    press(inDialog(t("makeLeader")), by);
    await settle(20);
    await becomes("Ben", "Ann", leads(1, "Ben", "Ann"));
    expect(crownWay()).toBe(way);
  });

  it("is simply there when whoever led has gone, and when it is where it was", async () => {
    await openAs("Cid", { mine: { members: ledBy("Ben", "Cid").members.slice(1) }, chat: { lines: [leads(2, "Ben", "Ann")], readSeq: 1 } });
    expect(inAir()).toHaveLength(0);
    cleanup();
    await openAs("Cid", { chat: { lines: [leads(2, "Ben", "Ann"), leads(3, "Ann", "Ben")], readSeq: 1 } });
    expect(inAir()).toHaveLength(0);
  });

  it("waits for whoever has the page in a tab they do not see, and goes with the screen when that is closed", async () => {
    hidePage(true);
    await openAs("Cid", { leader: "Ben", chat: { lines: [leads(2, "Ben", "Ann")], readSeq: 1 } });
    expect([inAir().length, read()]).toEqual([0, []]);
    act(() => hidePage(false));
    await settle(20);
    expect(crownWay()).toBe("Ann > Ben");
    act(() => hidePage(true));
    expect(inAir()).toHaveLength(0);
  });

  it("never flies on a phone, where the chat and the members are not seen together", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openAs("Cid", { leader: "Ben", chat: { lines: [leads(2, "Ben", "Ann")], readSeq: 1 } });
    press(screen.getByRole("tab", { name: t("members") }));
    await settle(20);
    expect(inAir()).toHaveLength(0);
  });
});

describe("nothing moves", () => {
  it("in the history of the bank, and when a request comes or is declined", async () => {
    await openAs("Ann", { mine: { bank: 5_000, requests: [wants("Ben", 300)] } });
    press(within(bank()).getByRole("button", { name: t("history") }));
    await settle(20);
    act(() => void fireEvent.keyDown(document, { key: "Escape" }));
    await settle(650);
    press(within(document.querySelector<HTMLElement>(".tmRequests")!).getByTitle(t("decline")));
    press(inDialog(t("decline")));
    await settle(20);
    expect([server.came.map(({ path }) => path), moves.length]).toEqual([["decline"], 0]);
  });
});
