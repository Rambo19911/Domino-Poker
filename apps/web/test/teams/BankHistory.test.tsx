// @vitest-environment happy-dom
import type { TeamHistory } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings, type Locale } from "../../lib/i18n";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { asMember, HOUR, inDays, NOW, person } from "./answers";
import { openLayer, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** The book of the bank, as the players read it: who put in and took out how much, and when. */

type Movement = TeamHistory["rows"][number];
const t = teamTexts("en");
const [ANN, BEN, CID] = [{ ...person("Ann"), avatar: "avatar-05" }, person("Ben"), person("Cid")];

/** One movement; Ann leads. */
const move = (at: number, delta: number, more: Partial<Movement> = {}): Movement => ({ at, delta, balance: 5_000, reason: delta > 0 ? "deposit" : "grant", member: BEN, by: delta > 0 ? BEN : ANN, ...more });
/** So many, a minute apart, the newest first. */
const many = (count: number, from: number): readonly Movement[] => Array.from({ length: count }, (_, nth) => move(from - nth * 60_000, from - nth));
const page = (rows: readonly Movement[], next: number | null = null): TeamHistory => ({ rows: [...rows], next });

const book = (): HTMLElement => screen.getByRole("dialog", { name: "Bank history" });
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const rows = (): readonly HTMLElement[] => within(book()).queryAllByRole("listitem");
/** What a row says, with what is only read aloud of it. */
const read = (row: HTMLElement): readonly (string | null)[] => [row.querySelector("time")!.textContent, row.querySelector(".tmMove")!.textContent, row.querySelector(":scope > b")!.textContent, row.querySelector(".tmAfter")!.getAttribute("aria-label")];
const showMore = (): HTMLElement | null => within(book()).queryByRole("button", { name: t("showMore") });
const news = (): void => act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "bank", applicant: null }));
/** The first word of the server on a line that has opened again. */
const lineIsBack = (): void => act(() => StubSocket.last.emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 } }));
const alert = (): string | null => within(book()).queryByRole("alert")?.textContent ?? null;
const retry = (): HTMLElement => within(book()).getByRole("button", { name: getAppStrings("en").leaderboardRetry });
const deltas = (): readonly (string | null)[] => rows().map((row) => row.querySelector(":scope > b")!.textContent);
const inBook = (movements: readonly Movement[]): readonly string[] => movements.map(({ delta }) => `+${delta.toLocaleString("en-GB")}`);

async function openBook(history: TeamHistory | null, setup: Partial<Setup> = {}): Promise<void> {
  server.mine ??= asMember();
  server.others = { history };
  await openLayer({ who: "Ben", isOnLine: true, ...setup });
  press(within(screen.getByRole("region", { name: teamTexts(setup.locale ?? "en")("bank") })).getByRole("button", { name: teamTexts(setup.locale ?? "en")("history") }));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  startServer();
  server.mine = asMember({ bank: 5_000 });
  stubSockets();
  play.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the history of the bank", () => {
  it.each([[0, true], [1, false]])("has a dark safe in its head only while nothing is in the bank (%i)", async (bank, isDark) => {
    server.mine = asMember({ bank });
    await openBook(page([move(NOW, -5, { member: null, by: null, reason: "burned", balance: 0 })]));
    const isEmpty = (safe: Element | null): boolean => safe!.hasAttribute("data-empty");
    expect([isEmpty(book().querySelector("header .tmSafe")), isEmpty(document.querySelector(".tmBank > .tmSafe"))]).toEqual([isDark, isDark]);
    // In a row it stands for the bank, whatever was in it.
    expect(isEmpty(rows()[0]!.querySelector(".tmSafe"))).toBe(false);
  });

  it("tells of each movement who, how much, when, to whom, and what was in the bank then", async () => {
    await openBook(
      page([
        move(NOW, -500, { member: CID, balance: 18_450_000 }),
        move(NOW - HOUR, -200, { member: ANN }),
        move(NOW - 2 * HOUR, 1_400_000),
        move(NOW - 3 * HOUR, -70, { member: CID, reason: "share" }),
        move(NOW - 4 * HOUR, -3, { member: null, by: null, reason: "burned", balance: 0 }),
        move(NOW - 5 * HOUR, 227_500, { member: null, by: null, reason: "income" })
      ])
    );
    expect(rows().map(read)).toEqual([
      ["15:00", "Ann to Cid", "\u2212500", "18,450,000 in the bank"],
      ["14:00", "Ann, own payment", "\u2212200", "5,000 in the bank"],
      ["13:00", "Ben", "+1,400,000", "5,000 in the bank"],
      ["12:00", "Share for Cid", "\u221270", "5,000 in the bank"],
      ["11:00", "Burned", "\u22123", "0 in the bank"],
      ["10:00", "The crystal", "+227,500", "5,000 in the bank"]
    ]);
    // Out of the bank and into it are told apart by more than the sign.
    expect(rows().map((row) => row.querySelector(":scope > b")!.hasAttribute("data-in"))).toEqual([false, false, true, false, false, true]);
    expect(showMore()).toBeNull();
    // Who gave has the face, and what is nobody's has that of the bank.
    expect(rows().map((row) => /avatar-0\d|T54/u.exec(row.querySelector("img")!.src)?.[0])).toEqual(["avatar-05", "avatar-05", "avatar-01", "avatar-01", "T54", "T54"]);
    // The names alone stand out.
    expect([...rows()[0]!.querySelectorAll(".tmMove > b")].map(({ textContent }) => textContent)).toEqual(["Ann", "Cid"]);
    expect(rows()[0]!.querySelector(".tmMove")!.getAttribute("title")).toBe("Ann to Cid");
  });

  it("knows of accounts that are gone, and of what a later release writes", async () => {
    await openBook(
      page([
        move(NOW, 10, { member: null, by: null }),
        move(NOW - 1, -10, { member: null, by: ANN }),
        move(NOW - 2, -10, { member: null, by: null }),
        move(NOW - 3, 10, { member: null, by: null, reason: "luck" }),
        move(NOW - 4, 10, { reason: "luck" })
      ])
    );
    expect(rows().map((row) => row.querySelector(".tmMove")!.textContent)).toEqual(["Former member", "Ann to Former member", "Former member to Former member", "Bank", "Ben"]);
  });

  it("stands under the days, by the player's own calendar", async () => {
    const lastYear = new Date(2025, 11, 31, 23, 59).getTime();
    await openBook(page([move(NOW, 1), move(inDays(0, 0), 2), move(inDays(0, 0) - 1, 3), move(inDays(-1, 0), 4), move(inDays(-2, 9), 5), move(lastYear, 6)]));
    const days = within(book()).getAllByRole("heading", { level: 3 });
    expect(days.map((day) => [day.textContent, day.nextElementSibling!.children.length])).toEqual([
      ["today", 2],
      ["yesterday", 2],
      ["26 December", 1],
      ["31 December 2025", 1]
    ]);
  });

  it("is written in the language of the page", async () => {
    await openBook(page([move(inDays(-2, 9), -1_400_000, { member: CID })]), { locale: "lv" as Locale });
    const lv = screen.getByRole("dialog", { name: teamTexts("lv")("historyTitle") });
    expect(within(lv).getByRole("heading", { level: 3 }).textContent).toBe("26. decembris");
    expect(within(lv).getByRole("listitem").querySelector(":scope > b")!.textContent).toBe("\u22121\u00a0400\u00a0000");
  });

  it("says that nothing has moved yet", async () => {
    await openBook(page([]));
    expect(book().textContent).toContain("Nothing has moved yet");
    expect([rows(), showMore()]).toEqual([[], null]);
  });

  it("is read on page by page, and the keyboard is not lost with the button", async () => {
    const all = many(70, NOW);
    server.others = {};
    await openBook(page(all.slice(0, 30), all[29]!.at));
    server.others = { ...server.others, [`history?before=${all[29]!.at}`]: page(all.slice(30, 60), all[59]!.at), [`history?before=${all[59]!.at}`]: page(all.slice(60)) };
    expect(rows()).toHaveLength(30);
    act(() => showMore()!.focus());
    press(showMore()!);
    // Pressed again meanwhile it is one question.
    expect(showMore()!.getAttribute("aria-busy")).toBe("true");
    press(showMore()!);
    await settle();
    expect(rows()).toHaveLength(60);
    expect(document.activeElement).toBe(showMore());
    press(showMore()!);
    await settle();
    expect(rows().map((row) => row.querySelector(":scope > b")!.textContent)).toEqual(all.map(({ delta }) => `+${delta.toLocaleString("en-GB")}`));
    expect(showMore()).toBeNull();
    expect(document.activeElement).toBe(within(book()).getByRole("group"));
    expect(server.asked.filter((address) => address.startsWith("history"))).toEqual(["history", `history?before=${all[29]!.at}`, `history?before=${all[59]!.at}`]);
  });

  it("that does not come can be asked for again, the first page and an older one", async () => {
    const all = many(31, NOW);
    await openBook(null);
    const retry = () => within(book()).getByRole("button", { name: getAppStrings("en").leaderboardRetry });
    expect(within(book()).getByRole("alert").textContent).toBe(t("noConnection"));
    server.others = { history: page(all.slice(0, 30), all[29]!.at) };
    press(retry());
    await settle();
    expect([rows().length, within(book()).queryByRole("alert")]).toEqual([30, null]);
    press(showMore()!);
    await settle();
    // What was read stays.
    expect([rows().length, within(book()).getByRole("alert").textContent]).toEqual([30, t("noConnection")]);
    server.others = { ...server.others, [`history?before=${all[29]!.at}`]: page(all.slice(30)) };
    press(retry());
    await settle();
    expect([rows().length, within(book()).queryByRole("alert")]).toEqual([31, null]);
  });
});

describe("a movement while the book is open", () => {
  const all = many(40, NOW);

  /** Two pages are read, and then the bank has another sum and its book these newest rows. */
  async function readTwoPages(newest: TeamHistory): Promise<void> {
    await openBook(page(all.slice(0, 30), all[29]!.at));
    server.others = { history: newest, [`history?before=${all[29]!.at}`]: page(all.slice(30)) };
    press(showMore()!);
    await settle();
    expect(rows()).toHaveLength(40);
    server.mine = asMember({ bank: 6_000 });
    news();
    await settle(200);
  }

  it("stands on top of it, and what was read stays", async () => {
    const fresh = move(NOW + 1_000, 1_000, { member: CID });
    await readTwoPages(page([fresh, ...all.slice(0, 29)], all[28]!.at));
    expect(rows()).toHaveLength(41);
    expect(read(rows()[0]!).slice(1, 3)).toEqual(["Cid", "+1,000"]);
    expect(showMore()).toBeNull();
  });

  it("with more than a page of others leaves no hole: the book begins anew", async () => {
    const fresh = many(30, NOW + 30 * 60_000 - 1);
    await readTwoPages(page(fresh, fresh[29]!.at));
    expect(rows()).toHaveLength(30);
    expect(showMore()).not.toBeNull();
  });

  it("with more than a page of others does not get what was asked for the last book", async () => {
    await openBook(page(all.slice(0, 30), all[29]!.at));
    const fresh = many(30, NOW + 30 * 60_000 - 1);
    server.others = { history: page(fresh, fresh[29]!.at), [`history?before=${all[29]!.at}`]: page(all.slice(30)) };
    server.waits = [500];
    press(showMore()!);
    server.mine = asMember({ bank: 6_000 });
    news();
    await settle(300);
    expect(rows()).toHaveLength(30);
    await settle(400);
    expect(rows()).toHaveLength(30);
  });

  it("is not lost to an answer that was longer on its way", async () => {
    server.others = { history: page(all.slice(0, 5)) };
    await openLayer({ who: "Ben", isOnLine: true });
    server.waits = [500];
    press(within(screen.getByRole("region", { name: t("bank") })).getByRole("button", { name: t("history") }));
    await settle();
    server.others = { history: page([move(NOW + 1_000, 1_000), ...all.slice(0, 5)]) };
    server.mine = asMember({ bank: 6_000 });
    news();
    await settle(300);
    expect(rows()).toHaveLength(6);
    await settle(400);
    expect(rows()).toHaveLength(6);
  });
});

describe("a movement the line has kept from an open book", () => {
  const all = many(40, NOW);
  const fresh = move(NOW + 1_000, 1_000, { member: CID });
  const older = { [`history?before=${all[29]!.at}`]: page(all.slice(30)) };

  /** The bank has another sum, and the question for its newest rows gets no answer. */
  async function missNewest(): Promise<void> {
    server.others = { ...server.others, history: null };
    server.mine = asMember({ bank: 6_000 });
    news();
    await settle(200);
  }

  it("comes by itself when the line is back, also into a book without older rows", async () => {
    await openBook(page(all.slice(0, 5)));
    await missNewest();
    expect(deltas()).toEqual(inBook(all.slice(0, 5)));
    server.others = { history: page([fresh, ...all.slice(0, 5)]) };
    lineIsBack();
    await settle(200);
    expect([deltas(), alert()]).toEqual([inBook([fresh, ...all.slice(0, 5)]), null]);
    expect(within(book()).queryByRole("button", { name: getAppStrings("en").leaderboardRetry })).toBeNull();
  });

  it("comes by itself also when the bank has the same sum as before", async () => {
    await openBook(page(all.slice(0, 5)));
    const back = move(NOW + 2_000, -1_000);
    server.others = { history: page([back, fresh, ...all.slice(0, 5)]) };
    lineIsBack();
    await settle(200);
    expect(deltas()).toEqual(["\u22121,000", ...inBook([fresh, ...all.slice(0, 5)])]);
  });

  it.each([["with rows", all.slice(0, 5)], ["with none yet", []]])("is said to be missing in a book %s and no older ones, and can be asked for", async (_, known) => {
    await openBook(page(known));
    await missNewest();
    expect([rows().length, alert()]).toEqual([known.length, t("noConnection")]);
    expect(book().textContent).not.toContain("Nothing has moved yet");
    server.others = { history: page([fresh, ...known]) };
    press(retry());
    await settle();
    expect([deltas(), alert(), showMore()]).toEqual([inBook([fresh, ...known]), null, null]);
  });

  it("is what is asked for again, and not the older ones", async () => {
    await openBook(page(all.slice(0, 30), all[29]!.at));
    await missNewest();
    server.others = { ...older, history: page([fresh, ...all.slice(0, 29)], all[28]!.at) };
    press(retry());
    await settle();
    expect([deltas(), alert()]).toEqual([inBook([fresh, ...all.slice(0, 30)]), null]);
    press(showMore()!);
    await settle();
    expect([deltas(), showMore()]).toEqual([inBook([fresh, ...all]), null]);
  });

  it("is still missing when the older ones have come", async () => {
    await openBook(page(all.slice(0, 30), all[29]!.at));
    server.others = { ...server.others, ...older };
    server.waits = [400];
    press(showMore()!);
    await missNewest();
    await settle(400);
    expect([rows().length, alert()]).toEqual([40, t("noConnection")]);
    server.others = { history: page([fresh, ...all.slice(0, 29)], all[28]!.at) };
    press(retry());
    await settle();
    expect([deltas(), alert()]).toEqual([inBook([fresh, ...all]), null]);
  });

  it("does not hide that the older ones have not come either", async () => {
    await openBook(page(all.slice(0, 30), all[29]!.at));
    press(showMore()!);
    await settle();
    expect(alert()).toBe(t("noConnection"));
    server.others = { ...older, history: page([fresh, ...all.slice(0, 29)], all[28]!.at) };
    lineIsBack();
    await settle(200);
    expect([rows().length, alert()]).toEqual([31, t("noConnection")]);
    press(retry());
    await settle();
    expect([deltas(), alert()]).toEqual([inBook([fresh, ...all]), null]);
  });

  it("with more than a page of others begins the book anew, without a hole and without what the last one was missing", async () => {
    await openBook(page(all.slice(0, 30), all[29]!.at));
    press(showMore()!);
    await settle();
    expect(alert()).toBe(t("noConnection"));
    const others = many(45, NOW + 45 * 60_000);
    server.others = { history: page(others.slice(0, 30), others[29]!.at), [`history?before=${others[29]!.at}`]: page([...others.slice(30), ...all.slice(0, 15)], all[14]!.at) };
    lineIsBack();
    await settle(200);
    expect([deltas(), alert()]).toEqual([inBook(others.slice(0, 30)), null]);
    press(showMore()!);
    await settle();
    expect(deltas()).toEqual(inBook([...others, ...all.slice(0, 15)]));
  });
});
