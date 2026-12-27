// @vitest-environment happy-dom
import { DAILY_TASKS, WEEKLY_TASKS, type WeeklyTask } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useCallback, useState, type ComponentProps, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LobbyScreen } from "../../components/LobbyScreen";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { useBossArena } from "../../lib/boss/useBossArena";
import type { UseCup } from "../../lib/cup/useCup";
import { useCupArena } from "../../lib/cup/useCupArena";
import { dailyTexts } from "../../lib/daily/texts";
import { getAppStrings } from "../../lib/i18n";
import { usePlayerStore } from "../../lib/store/usePlayerStore";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { bossTickets } from "../boss/tickets";
import { stubPen } from "../slam/table";

/**
 * The rewards that wait, in the lobby and against a server that keeps its own books: it pays a task once, the
 * day's only one after the other, and nothing of a day that is over. What the player's purse says is compared with them.
 */

const picture = { width: 640, height: 640 } as HTMLCanvasElement;
const parts = { body: picture, lid: picture, top: picture };
/** Classic Domino draws the same lobby, built anew: only that counts here. */
vi.mock("../../components/classic/hub/LazyClassicLobbyFace", () => ({ LazyClassicLobbyFace: ({ poker, children }: { readonly poker: unknown; readonly children: (parts: unknown) => ReactNode }) => children(poker) }));
vi.mock("../../lib/parcels/art", () => ({ loadParcelArt: vi.fn(async () => ({ large: parts, little: parts, coins: picture })), lookOf: () => ({ bright: [94, 255, 216], deep: [12, 90, 73] }) }));

const t = getAppStrings("en");
const DAILY = dailyTexts("en")("dailyTitle");
const HOUR = 3_600_000;
const EVENING = Date.parse("2026-12-26T23:00:00Z");
const MIDNIGHT = EVENING + HOUR;
const DAY_OF = (now: number): string => new Date(now).toISOString().slice(0, 10);

class Server {
  balance = 5_000;
  /** Done today, by the day; paid, with the day or the week. */
  readonly won = new Set<string>();
  readonly paid = new Map<string, number>();
  /** What is asked for next is not answered: "lost", though it was paid; "refused", not even heard. */
  fails: Partial<Record<string, "lost" | "refused">> = {};
  /** An answer takes this long. */
  slow = 0;
  readonly claims: string[] = [];

  readonly fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    if (path === "/daily/tasks") return Response.json(this.day());
    if (path === "/weekly/tasks") return Response.json(this.week());
    if (!path.endsWith("/tasks/claim")) return new Promise<Response>(() => undefined);
    const { taskId } = JSON.parse(String(init!.body)) as { taskId: string };
    this.claims.push(taskId);
    if (this.fails[taskId] === "refused") throw new TypeError("no network");
    const answer = this.claim(taskId, path.startsWith("/daily"));
    if (this.fails[taskId] === "lost") throw new TypeError("cut off");
    if (this.slow > 0) await new Promise((resolve) => setTimeout(resolve, this.slow));
    return answer === null ? Response.json({ error: "not_met" }, { status: 409 }) : Response.json(answer);
  };

  private readonly paidToday = (id: string): boolean => this.paid.has(`${DAY_OF(Date.now())} ${id}`);
  private readonly paidThisWeek = (id: string): boolean => this.paid.has(`week ${id}`);

  private day() {
    let unlocked = true;
    const tasks = DAILY_TASKS.map((task) => {
      const [isDone, claimed, open] = [this.won.has(`${DAY_OF(Date.now())} ${task.id}`), this.paidToday(task.id), unlocked];
      unlocked = claimed;
      return { ...task, progress: isDone ? 1 : 0, claimed, unlocked: open, claimable: open && isDone && !claimed };
    });
    return { serverDay: DAY_OF(Date.now()), secondsUntilReset: Math.ceil((24 * HOUR - (Date.now() % (24 * HOUR))) / 1_000), tasks, anyClaimable: tasks.some(({ claimable }) => claimable) };
  }

  private week() {
    const tasks = (WEEKLY_TASKS as readonly WeeklyTask[]).map((task) => {
      const [isDone, claimed] = [this.won.has(task.id), this.paidThisWeek(task.id)];
      return { ...task, progress: isDone ? task.threshold : 0, claimed, claimable: isDone && !claimed };
    });
    return { serverWeek: "20261221", secondsUntilReset: 100_000, tasks, anyClaimable: tasks.some(({ claimable }) => claimable) };
  }

  /** Null: no such reward now. */
  claim(id: string, isDaily: boolean) {
    const task = (isDaily ? this.day() : this.week()).tasks.find((one) => one.id === id)!;
    if (!task.claimed && !task.claimable) return null;
    const awarded = task.claimed ? 0 : task.rewardCoins;
    if (!task.claimed) this.paid.set(`${isDaily ? DAY_OF(Date.now()) : "week"} ${id}`, awarded);
    this.balance += awarded;
    return { awarded, balance: this.balance, alreadyClaimed: task.claimed, state: isDaily ? this.day() : this.week() };
  }

  /** The day's first so many tasks are done. */
  readonly winToday = (...orders: readonly number[]): void => orders.forEach((order) => this.won.add(`${DAY_OF(Date.now())} ${DAILY_TASKS[order - 1]!.id}`));
}

let server: Server;
const audio = { play: vi.fn(), settings: {} } as unknown as AudioSettings;
const sounds: string[] = [];
const refreshed = vi.fn();
const token = () => "token-1";
const noToken = () => undefined;
const cup = { data: { status: "absent" }, pending: null, serverNow: () => Date.now(), refresh: vi.fn(), send: vi.fn(), live: null } as unknown as UseCup;

type Classic = ComponentProps<typeof LobbyScreen>["classic"];

function Lobby({ guest = false, classic = null }: { readonly guest?: boolean; readonly classic?: Classic }) {
  const [balance, setBalance] = useState(server.balance);
  const applyBalance = useCallback((next: number) => setBalance(next), []);
  const auth = {
    status: guest ? "anonymous" : "authenticated",
    user: guest ? null : { id: "u1", publicKey: "0123456789abcdef0123456789abcdef", username: "Tester", avatar: "a1", avatarVersion: 0 },
    stats: null,
    rankBadge: null,
    balance: guest ? null : balance,
    applyBalance,
    refresh: () => {
      refreshed();
      setBalance(server.balance);
    },
    getToken: guest ? noToken : token
  } as unknown as UseAuthUser;
  return (
    <LobbyScreen
      audio={audio}
      labels={t}
      locale="en"
      auth={auth}
      store={usePlayerStore(auth)}
      cup={cup}
      cupArena={useCupArena()}
      cupTable={null}
      bossArena={useBossArena()}
      bossTickets={bossTickets()}
      classic={classic}
      tasksRefreshSignal={0}
      selectedRoundCount={7}
      onRoundCountChange={vi.fn()}
      difficulty="medium"
      onDifficultyChange={vi.fn()}
      onStartSinglePlayer={vi.fn()}
      onStartMultiplayer={vi.fn()}
      onPlayWeeklyBoss={vi.fn()}
      onPlayBossTicket={vi.fn()}
      onLocaleChange={vi.fn()}
    />
  );
}

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const boxes = (): readonly HTMLElement[] => screen.queryAllByRole("button", { name: /^Open your reward/u, hidden: true });
const box = (): HTMLElement => boxes()[0]!;
const named = (): string | undefined => box()?.getAttribute("aria-label")?.replace("Open your reward: ", "");
const state = (): string | undefined => box()?.dataset.state;
const words = (): string => document.querySelector(".parcelWords")?.textContent ?? "";
/** What the purse shows, once it has counted up to it. */
const purse = (): string => document.querySelector(".lobbyProfileBalance")!.getAttribute("aria-label")!.replace(/\D/gu, "");
const calendar = (): HTMLElement => within(document.querySelector<HTMLElement>(".lobbyTopBar")!).getByRole("button", { name: DAILY });
const press = (element: HTMLElement): Promise<void> =>
  act(async () => {
    fireEvent.click(element);
  });

/** Whether it stirs in the next while. */
async function stirs(): Promise<boolean> {
  for (let nth = 0; nth < 60; nth++) {
    await pass(250);
    if (state() === "stirring") return true;
  }
  return false;
}

async function visit(guest = false) {
  const view = render(<Lobby guest={guest} />);
  await pass(800);
  return view;
}

let isPhone = false;
const turns = new Set<() => void>();
/** The phone is turned. */
const turn = (toPortrait: boolean): Promise<void> =>
  act(async () => {
    isPhone = toPortrait;
    turns.forEach((told) => told());
  });
/** Another tab has written this; the answer is how often the server is asked then. */
async function otherTab(key: string): Promise<number> {
  const before = vi.mocked(fetch).mock.calls.length;
  await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key, newValue: "1" })));
  return vi.mocked(fetch).mock.calls.length - before;
}

beforeEach(() => {
  vi.useFakeTimers({ now: EVENING, toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame", "Date"] });
  stubPen();
  isPhone = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ get matches() { return isPhone && query.includes("portrait"); }, media: query, addEventListener: (_: string, told: () => void) => turns.add(told), removeEventListener: (_: string, told: () => void) => turns.delete(told) }));
  server = new Server();
  vi.stubGlobal("fetch", vi.fn(server.fetch));
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  sounds.length = 0;
  vi.mocked(audio.play).mockReset().mockImplementation((name) => void sounds.push(name));
  vi.spyOn(soundEffects, "play").mockImplementation((name) => void sounds.push(name));
  vi.spyOn(soundEffects, "loadPlace").mockImplementation(() => undefined);
  refreshed.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what waits in the lobby", () => {
  it("is nothing for a guest and for who has done nothing, and then there is no place for it either", async () => {
    server.winToday(1);
    await visit(true);
    expect([boxes().length, document.querySelectorAll(".lobbyParcel").length]).toEqual([0, 0]);
    cleanup();
    server.won.clear();
    await visit();
    expect([boxes().length, document.querySelectorAll(".lobbyParcel").length]).toEqual([0, 0]);
  });

  it("stands first in the top row on a computer, and by the profile on a phone", async () => {
    server.winToday(1);
    await visit();
    expect(document.querySelector(".lobbyTopBar")!.firstElementChild!.contains(box())).toBe(true);
    cleanup();
    isPhone = true;
    await visit();
    expect(boxes()).toHaveLength(1);
    expect(document.querySelector(".lobbyTopBar")!.contains(box())).toBe(false);
    expect(document.querySelector(".lobbyProfile")!.nextElementSibling!.contains(box())).toBe(true);
  });

  it("is one box after another, the dearest last, and says how many come behind it", async () => {
    server.winToday(1, 2);
    ["boss50", "mp_finish_20", "sp_epic50_x2"].forEach((id) => server.won.add(id));
    await visit();
    const seen: unknown[] = [];
    for (let nth = 0; nth < 4; nth++) {
      expect(boxes()).toHaveLength(1);
      seen.push([named(), box().textContent, document.querySelector<HTMLElement>(".parcelLayer")!.dataset.kind]);
      await press(box());
      await pass(8_000);
    }
    expect(seen).toEqual([["2 daily tasks", "+3", "small"], ["Weekly task", "+2", "club"], ["Weekly task", "+1", "casket"], ["Won in the Boss Arena", "", "casket"]]);
    expect(boxes()).toEqual([]);
    expect(server.balance).toBe(5_000 + 6_000 + 40_000 + 100_000 + 400_000);
    expect(purse()).toBe(String(server.balance));
  });

  it("is what the calendar no longer calls for: that calls for the wheel and the tree", async () => {
    server.winToday(1);
    server.won.add("boss30");
    await visit();
    expect(calendar().hasAttribute("data-claimable")).toBe(false);
    expect(calendar().className).not.toContain("dailyPulse");
  });

  it("does not stir under an open window, and is not in the way of a layer", async () => {
    server.winToday(1);
    await visit();
    expect(await stirs()).toBe(true);
    await press(calendar());
    expect(await stirs()).toBe(false);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(await stirs()).toBe(true);
    // The Boss Arena lies over the lobby as a layer.
    await press(document.querySelector<HTMLElement>("[data-boss-branch] button, button[data-boss-branch]")!);
    expect(await stirs()).toBe(false);
  });
});

describe("a press on it", () => {
  it("claims both tasks that are done, one after the other, and shows one box with the sum of them", async () => {
    server.winToday(1, 2);
    await visit();
    await press(box());
    await pass(350);
    expect(server.claims).toEqual(["win10_medium", "win20_hard"]);
    await pass(900);
    expect(words()).toBe("+6,0002 daily tasks");
    // They are paid, and still lie round the box.
    expect([server.balance, purse()]).toEqual([11_000, "5000"]);
    await pass(5_000);
    expect([boxes().length, purse()]).toEqual([0, "11000"]);
    expect(server.paid.size).toBe(2);
    expect(sounds).toEqual(["parcelSmall", "coinClaim"]);
  });

  it("lets the purse grow with the coins that come in, never beyond what the server said", async () => {
    server.won.add("boss50");
    await visit();
    await press(box());
    const seen = new Set<number>();
    for (let ms = 0; ms < 9_000; ms += 16) {
      await pass(16);
      seen.add(Number(purse()));
    }
    const sums = [...seen];
    expect(sums.length).toBeGreaterThan(20);
    expect(sums).toEqual([...sums].sort((a, b) => a - b));
    expect([sums[0], sums.at(-1)]).toEqual([5_000, 405_000]);
  });

  it("pays once, however often it is pressed", async () => {
    server.slow = 2_000;
    server.won.add("mp_finish_20");
    await visit();
    for (let nth = 0; nth < 5; nth++) {
      fireEvent.click(box());
      await pass(150);
    }
    await pass(12_000);
    expect([server.claims, server.balance, purse(), boxes().length]).toEqual([["mp_finish_20"], 45_000, "45000", 0]);
  });

  it("that does not get through leaves the box and the purse as they were, and the next one pays", async () => {
    server.winToday(1);
    server.fails = { win10_medium: "refused" };
    await visit();
    await press(box());
    await pass(3_000);
    expect([named(), purse(), server.balance, words()]).toEqual(["Daily task", "5000", 5_000, ""]);
    expect(["waiting", "stirring"]).toContain(state());
    server.fails = {};
    await press(box());
    await pass(5_000);
    expect([server.balance, purse(), boxes().length]).toEqual([7_000, "7000", 0]);
  });

  it("whose answer is lost although it was paid: the box goes, and the purse has what the server says", async () => {
    server.winToday(1);
    server.fails = { win10_medium: "lost" };
    await visit();
    await press(box());
    await pass(3_000);
    expect([boxes().length, server.balance, purse(), refreshed.mock.calls.length]).toEqual([0, 7_000, "7000", 1]);
  });

  it("of which one task gets through shows what was paid, and the other waits on", async () => {
    server.winToday(1, 2, 3);
    server.fails = { win20_hard: "refused" };
    await visit();
    await press(box());
    await pass(1_200);
    expect(words()).toBe("+2,000Daily task");
    // The third can not be had before the second.
    expect(server.claims).toEqual(["win10_medium", "win20_hard"]);
    await pass(5_000);
    expect([named(), purse()]).toEqual(["2 daily tasks", "7000"]);
    server.fails = {};
    await press(box());
    await pass(5_000);
    expect([server.balance, purse(), boxes().length]).toEqual([19_000, "19000", 0]);
  });

  it("on a connection that hangs is given up, and the box settles again", async () => {
    server.winToday(1);
    await visit();
    const given: AbortSignal[] = [];
    vi.mocked(fetch).mockImplementation(
      (_, init) =>
        new Promise<Response>((_, reject) => {
          // happy-dom's own clock is not the test's: whether a time is set at all is what counts here.
          given.push(init!.signal!);
          setTimeout(() => reject(new DOMException("signal timed out", "TimeoutError")), 10_000);
        })
    );
    await press(box());
    await pass(9_000);
    expect(state()).toBe("opening");
    await pass(13_000);
    expect([named(), purse()]).toEqual(["Daily task", "5000"]);
    expect(["waiting", "stirring"]).toContain(state());
    expect(given.length).toBeGreaterThanOrEqual(2);
    expect(given.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });

  it("in a lobby that is left pays all the same, and nothing fails", async () => {
    server.slow = 500;
    server.winToday(1, 2);
    const view = await visit();
    await press(box());
    view.unmount();
    await pass(5_000);
    expect(server.balance).toBe(11_000);
    await visit();
    expect([boxes().length, purse()]).toEqual([0, "11000"]);
  });

  it("in a lobby that is built anew meanwhile keeps all the coins", async () => {
    server.won.add("mp_finish_20");
    const view = await visit();
    await press(box());
    await pass(1_500);
    expect(purse()).toBe("5000");
    view.rerender(<Lobby classic={{} as NonNullable<Classic>} />);
    await pass(3_000);
    expect([boxes().length, purse()]).toEqual([0, "45000"]);
  });

  it("goes on where it was when the phone is turned, and the next box stands at its new place", async () => {
    server.won.add("mp_finish_20").add("boss30");
    await visit();
    await press(box());
    await pass(1_500);
    await turn(true);
    expect([state(), box().closest(".lobbyTopBar")]).toEqual(["open", expect.anything()]);
    await pass(6_000);
    expect([named(), box().closest(".lobbyTopBar"), purse()]).toEqual(["Won in the Boss Arena", null, "45000"]);
  });

  it("shows no purse below nothing when all is spent elsewhere while the coins fly", async () => {
    server.won.add("mp_finish_20");
    await visit();
    await press(box());
    await pass(1_500);
    server.balance = 10_000;
    await otherTab("domino-poker-reward-taken");
    await pass(700);
    expect([state(), purse()]).toEqual(["open", "0"]);
    await pass(6_000);
    expect(purse()).toBe("10000");
  });

  it("shows a box to nobody who has logged out, not even one that is open", async () => {
    server.won.add("mp_finish_20");
    const view = await visit();
    await press(box());
    await pass(1_500);
    expect(state()).toBe("open");
    view.rerender(<Lobby guest />);
    await pass(100);
    expect([boxes().length, words()]).toEqual([0, ""]);
  });

  it("while the box is open in a window over it keeps all the coins", async () => {
    server.won.add("mp_finish_20");
    await visit();
    await press(box());
    await pass(600);
    await press(calendar());
    await pass(20_000);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await pass(10_000);
    expect([boxes().length, purse()]).toEqual([0, "45000"]);
  });
});

describe("the end of the day and other places that pay", () => {
  it("over midnight the day's box is gone without a word, and the week's stays", async () => {
    server.winToday(1, 2);
    server.won.add("mp_finish_20");
    await visit();
    expect([named(), box().textContent]).toEqual(["2 daily tasks", "+1"]);
    await pass(HOUR + 1_000);
    expect([named(), box().textContent]).toEqual(["Weekly task", ""]);
    expect([words(), server.balance, purse(), server.claims.length]).toEqual(["", 5_000, "5000", 0]);
    expect(sounds).toEqual([]);
  });

  it("a press a moment before midnight pays what still belongs to the day, and never twice", async () => {
    server.winToday(1, 2);
    await visit();
    await pass(MIDNIGHT - Date.now() - 100);
    server.slow = 150;
    await press(box());
    await pass(10_000);
    // The first was heard before midnight, the second after it.
    expect(server.claims).toEqual(["win10_medium", "win20_hard"]);
    expect([server.balance, purse(), server.paid.size, boxes().length]).toEqual([7_000, "7000", 1, 0]);
  });

  it("a press that comes too late gets nothing, and the box goes", async () => {
    server.winToday(1);
    await visit();
    // The page's clock is behind: it still shows what the server has let go.
    server.won.clear();
    await press(box());
    await pass(5_000);
    expect([server.balance, purse(), boxes().length, words()]).toEqual([5_000, "5000", 0, ""]);
  });

  it("what is claimed in the window is gone here", async () => {
    server.winToday(1);
    await visit();
    await press(calendar());
    await press(screen.getByRole("button", { name: t.dailyClaim }));
    await pass(1_000);
    expect([boxes().length, purse()]).toEqual([0, "7000"]);
  });

  it("what is claimed in another tab is gone here, and its coins are in the purse; a press before that pays nothing twice", async () => {
    server.winToday(1);
    server.won.add("mp_finish_20");
    await visit();
    server.claim("win10_medium", true);
    await otherTab("domino-poker-reward-taken");
    await pass(1_000);
    expect([named(), purse()]).toEqual(["Weekly task", "7000"]);
    // This time the other tab says nothing.
    server.claim("mp_finish_20", false);
    await press(box());
    // Nothing is paid, so nothing opens: no "+0".
    for (let nth = 0; nth < 10; nth++) {
      await pass(500);
      expect(words()).toBe("");
    }
    expect([server.balance, purse(), boxes().length, words()]).toEqual([47_000, "47000", 0, ""]);
  });

  it("asks the server only when it was a reward that the other tab has taken, and not once the lobby is left", async () => {
    const view = await visit();
    expect([await otherTab("domino-poker-theme"), refreshed.mock.calls.length]).toEqual([0, 0]);
    // The day's tasks and the week's; the purse is asked for by the account.
    expect([await otherTab("domino-poker-reward-taken"), refreshed.mock.calls.length]).toEqual([2, 1]);
    view.unmount();
    expect([await otherTab("domino-poker-reward-taken"), refreshed.mock.calls.length]).toEqual([0, 1]);
  });

  it("tells the other tabs of each reward that is taken here", async () => {
    // A tab hears only what changes.
    const heard = () => window.localStorage.getItem("domino-poker-reward-taken");
    server.won.add("mp_finish_20").add("boss30");
    await visit();
    const said = [heard()];
    for (let nth = 0; nth < 2; nth++) {
      await press(box());
      await pass(8_000);
      said.push(heard());
    }
    expect([boxes().length, new Set(said).size]).toEqual([0, 3]);
  });
});
