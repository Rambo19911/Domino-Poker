// @vitest-environment happy-dom
import type { AdvancedStats } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthDialog } from "../../components/auth/AuthDialog";
import type { AuthUser } from "../../lib/auth/authApi";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { usePlayerStore } from "../../lib/store/usePlayerStore";
import { PUBLIC_KEY } from "../publicKey";

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Monday 4 January 2027. */
const THIS_WEEK = Date.UTC(2027, 0, 4);
const user: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "Rihards", avatar: "avatar-01" };
const getToken = (): string => "test-token";
const applyBalance = vi.fn();
const openStore = vi.fn();

/** `[games, wins]` */
type Pair = readonly [number, number];
const tally = ([games, wins]: Pair) => ({ games, wins });
const bids = (...rows: Pair[]) => Array.from({ length: 8 }, (_, bid) => ({ played: rows[bid]?.[0] ?? 0, made: rows[bid]?.[1] ?? 0 }));

/** `weeks`: single player and multiplayer, by how many weeks ago. */
function statsOf(weeks: Readonly<Record<number, readonly [Pair, Pair]>>, rest: Partial<AdvancedStats> = {}): AdvancedStats {
  const none = tally([0, 0]);
  return {
    bids: { sp: bids(), mp: bids() },
    weeks: Array.from({ length: 12 }, (_, i) => {
      const [sp, mp] = weeks[11 - i] ?? [[0, 0], [0, 0]];
      return { start: THIS_WEEK - (11 - i) * WEEK, sp: tally(sp), mp: tally(mp) };
    }),
    bots: { medium: none, hard: none, epic: none, bosses: none },
    ...rest
  };
}

const FREE = {
  bidAccuracy: { met: 0, exceeded: 0, missed: 0 },
  spByDifficulty: { medium: { p1: 0, p2: 0, p3: 0, p4: 0 }, hard: { p1: 0, p2: 0, p3: 0, p4: 0 }, epic: { p1: 0, p2: 0, p3: 0, p4: 0 } },
  mpPlacement: { p1: 0, p2: 0, p3: 0, p4: 0 }
};

/** The server's side of the account. */
let owned: string[];
let advanced: unknown;
let broken: "nothing" | "owned" | "advanced";
let asked: string[];

function Profile({ locale }: { readonly locale: Locale }) {
  const session = { status: "authenticated", user } as const;
  const store = usePlayerStore({ ...session, getToken, applyBalance });
  const unused = vi.fn();
  return (
    <AuthDialog
      labels={getAppStrings(locale)} locale={locale} {...session}
      register={unused} login={unused} logout={unused} updateProfile={unused} uploadAvatar={unused}
      getToken={getToken} store={store} onOpenStore={openStore} onClose={unused}
    />
  );
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function openStatistics(locale: Locale = "en"): Promise<void> {
  render(<Profile locale={locale} />);
  act(() => void fireEvent.click(screen.getByRole("tab", { name: getAppStrings(locale).statistics })));
  await settle();
}

async function press(name: string): Promise<void> {
  act(() => void fireEvent.click(screen.getByRole("button", { name })));
  await settle();
}

/** The dates are written with thin spaces. */
const plain = (text: string | null | undefined): string => (text ?? "").replace(/\s/gu, " ");

/** A table as it is read: each row's cells, without its bars. */
const rows = (name: string): string[] =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => plain(cell.textContent)).filter((text) => text !== "").join(" · "));

const weekButtons = (): HTMLElement[] => within(screen.getByRole("group", { name: "Win rate, last 12 weeks" })).getAllByRole("button");
const drawn = (part: string): number => document.querySelectorAll(`.labChart ${part}`).length;
const readout = (): string => plain(document.querySelector(".labReadout")?.textContent);
const nameOf = (week: HTMLElement): string => plain(week.getAttribute("aria-label"));

beforeEach(() => {
  owned = ["bot.sage.grandmaster-lab"];
  advanced = statsOf({});
  broken = "nothing";
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    asked.push(path);
    if (path === "/store/owned") return broken === "owned" ? Response.json({}, { status: 500 }) : Response.json({ owned });
    if (path === "/store/loadout") return Response.json({ loadout: {}, public: {}, saved: true });
    if (path === "/stats") return Response.json(FREE);
    if (path === "/review/recent") return Response.json({ games: [] });
    if (path === "/stats/advanced") return broken === "advanced" ? Response.json({}, { status: 500 }) : Response.json(advanced);
    return Response.json({}, { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  openStore.mockReset();
});

describe("the advanced statistics in the profile", () => {
  it("are one row that leads to the Advisor for who does not own them, and are not asked for", async () => {
    owned = ["bot.sage.match-analyst"];
    await openStatistics();
    expect(asked).not.toContain("/stats/advanced");
    expect(screen.queryByRole("table")).toBeNull();
    act(() => void fireEvent.click(screen.getByRole("button", { name: /Grandmaster Lab/u })));
    expect(openStore).toHaveBeenCalledWith("advisor");
  });

  it("stand under the free ones, which say the same as before", async () => {
    await openStatistics();
    expect(screen.getByText("No games played yet — play to see your stats.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Grandmaster Lab" })).toBeTruthy();
  });

  it("tell how often each bid was made, but not from fewer than 20 rounds", async () => {
    advanced = statsOf({}, { bids: { sp: bids([20, 15], [19, 19], [1, 1], [1200, 804]), mp: bids([4, 1], [1, 0]) } });
    await openStatistics();
    expect(rows("Your bids")).toEqual([
      "Bid · Played · Made", "0 · 24 · 67%", "1 · 20 · 95%", "2 · 1 · Still collecting", "3 · 1,200 · 67%",
      "4 · 0 · Still collecting", "5 · 0 · Still collecting", "6 · 0 · Still collecting", "7 · 0 · Still collecting"
    ]);
    await press("Single Player");
    expect(rows("Your bids").slice(1, 3)).toEqual(["0 · 20 · 75%", "1 · 19 · Still collecting"]);
    await press("Multiplayer");
    expect(rows("Your bids").slice(1, 3)).toEqual(["0 · 4 · Still collecting", "1 · 1 · Still collecting"]);
  });

  it("tell the result against each kind of bot with its number of games, whichever games are chosen", async () => {
    advanced = statsOf({}, { bots: { medium: tally([50, 31]), hard: tally([0, 0]), epic: tally([1, 1]), bosses: tally([11, 2]) } });
    await openStatistics();
    const table = ["Games · Win rate", "Medium · 50 · 62%", "Hard · 0 · No games", "Epic · 1 · 100%", "Bosses · 11 · 18%"];
    expect(rows("Against the bots")).toEqual(table);
    await press("Multiplayer");
    expect(rows("Against the bots")).toEqual(table);
  });

  it("say what counts as won and where the boss games are, with the difficulty named as its row is", async () => {
    await openStatistics();
    expect(screen.getByText("1st or 2nd place is a win. Boss games are counted apart from Epic.")).toBeTruthy();
    cleanup();
    await openStatistics("de");
    expect(screen.getByText("Platz 1 oder 2 gilt als Sieg. Boss-Partien werden getrennt von „Episch“ gezählt.")).toBeTruthy();
  });

  it("draw a line only between weeks that follow each other, and nothing for a week without games", async () => {
    advanced = statsOf({ 11: [[4, 1], [0, 0]], 10: [[4, 2], [0, 0]], 9: [[4, 0], [0, 0]], 5: [[10, 7], [0, 0]], 1: [[3, 3], [0, 0]], 0: [[2, 1], [0, 0]] });
    await openStatistics();
    expect(drawn(".labLine")).toBe(3); // 11-10, 10-9, 1-0
    expect(drawn(".labDot")).toBe(6);
    expect(drawn(".labDot[data-few]"), "two games or fewer are marked").toBe(1);
    expect(drawn(".labDot[data-latest]")).toBe(1);
    // A lost week is a point at 0 %, a week without games is none.
    const table = rows("Win rate, last 12 weeks");
    expect(table[0]).toBe("Week · Win rate · Games");
    expect(table[3]).toBe("2 – 8 Nov · 0% · 4");
    expect(table[4]).toBe("9 – 15 Nov · No games");
    expect(table).toHaveLength(13);
  });

  it("add single player and multiplayer up, and tell them apart when asked", async () => {
    advanced = statsOf({ 1: [[8, 2], [2, 2]], 0: [[5, 5], [5, 0]] });
    await openStatistics();
    expect(rows("Win rate, last 12 weeks").slice(-2)).toEqual(["28 Dec – 3 Jan · 40% · 10", "4 – 10 Jan · 50% · 10"]);
    await press("Multiplayer");
    expect(rows("Win rate, last 12 weeks").slice(-2)).toEqual(["28 Dec – 3 Jan · 100% · 2", "4 – 10 Jan · 0% · 5"]);
  });

  it("show no line before there are games in two weeks", async () => {
    advanced = statsOf({ 3: [[30, 12], [0, 0]] });
    await openStatistics();
    expect(screen.getByText("Play in two different weeks to see a line here.")).toBeTruthy();
    expect(drawn("*")).toBe(0);
  });

  it("read out the latest week that was played, and any other by pointer or keyboard", async () => {
    advanced = statsOf({ 4: [[10, 3], [0, 0]], 2: [[12, 6], [0, 0]] });
    await openStatistics();
    expect(readout()).toContain("50%21 – 27 DecGames: 12");
    const weeks = weekButtons();
    expect(weeks.map((week) => week.tabIndex).filter((at) => at === 0), "one stop for the Tab key").toHaveLength(1);
    expect(weeks[9]!.tabIndex).toBe(0);

    act(() => weeks[9]!.focus());
    act(() => void fireEvent.keyDown(weeks[9]!, { key: "ArrowLeft" }));
    expect(document.activeElement).toBe(weeks[8]);
    expect(nameOf(weeks[8]!)).toBe("14 – 20 Dec, No games");
    expect(readout()).toContain("14 – 20 DecNo games");

    act(() => void fireEvent.pointerEnter(weeks[7]!));
    expect(readout()).toContain("30%7 – 13 DecGames: 10");
    expect(nameOf(weeks[7]!)).toBe("7 – 13 Dec, 30%, Games: 10");
  });

  it.each(["owned", "advanced"] as const)("say so when they do not load (%s), and load again when asked", async (part) => {
    broken = part;
    await openStatistics();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load statistics.");
    broken = "nothing";
    await press("Try again");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(rows("Your bids")).toHaveLength(9);
  });

  it("do not trust an answer of another shape", async () => {
    advanced = { ...statsOf({}), weeks: [] };
    await openStatistics();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("are written in the player's language", async () => {
    advanced = statsOf({ 1: [[8, 2], [2, 2]], 0: [[5, 5], [5, 0]] });
    await openStatistics("lv");
    expect(rows("Tavi solījumi")[1]).toBe("0 · 0 · Vēl krājas");
    expect(rows("Uzvaru % pēdējās 12 nedēļās")[11]).toContain("28. dec.");
  });
});
