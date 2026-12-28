// @vitest-environment happy-dom
import { DAILY_TASKS, parcelKind, WEEKLY_TASKS, type Parcel, type ParcelWhy, type social, type WeeklyTask } from "@domino-poker/shared";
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
import type { SocialLine } from "../../lib/social/SocialLine";
import { SocialLineContext } from "../../lib/social/useSocial";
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
  /** What is laid ready to be opened, and what of it was opened, with what it paid. */
  laid: Parcel[] = [];
  readonly opened = new Map<string, number>();
  isPurseFull = false;
  /** Everything else that was saved: the address and what was sent. */
  readonly saved: unknown[] = [];
  worn: Record<string, string> = {};
  showcase: string[] | null = null;

  readonly fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    if (path === "/daily/tasks") return Response.json(this.day());
    if (path === "/weekly/tasks") return Response.json(this.week());
    if (path === "/parcels") return Response.json({ parcels: this.laid });
    if (path === "/parcels/open") return this.open((JSON.parse(String(init!.body)) as { ref: string }).ref);
    if (path === "/profile/me") return this.profile(init!);
    if (path === "/store/owned") return Response.json({ owned: ["frame.gold-casino", "reward.title.the-host"] });
    if (path === "/store/loadout") return this.loadout(init!);
    if (!path.endsWith("/tasks/claim")) return new Promise<Response>(() => undefined);
    const { taskId } = JSON.parse(String(init!.body)) as { taskId: string };
    this.claims.push(taskId);
    if (this.fails[taskId] === "refused") throw new TypeError("no network");
    const answer = this.claim(taskId, path.startsWith("/daily"));
    if (this.fails[taskId] === "lost") throw new TypeError("cut off");
    if (this.slow > 0) await new Promise((resolve) => setTimeout(resolve, this.slow));
    return answer === null ? Response.json({ error: "not_met" }, { status: 409 }) : Response.json(answer);
  };

  /** Laid ready, and told of by nobody. */
  readonly lay = (ref: string, what: number | string, why: ParcelWhy): void => {
    const parcel = typeof what === "number" ? { coins: what, item: null } : { coins: 0, item: what };
    this.laid = [...this.laid, { ref, ...parcel, kind: parcelKind(parcel), why }];
  };

  private async open(ref: string): Promise<Response> {
    this.claims.push(ref);
    if (this.fails[ref] === "refused") throw new TypeError("no network");
    if (this.isPurseFull) return Response.json({ error: "purse_full" }, { status: 409 });
    const parcel = this.laid.find((one) => one.ref === ref);
    if (parcel === undefined && !this.opened.has(ref)) return Response.json({ error: "gone" }, { status: 409 });
    this.laid = this.laid.filter((one) => one !== parcel);
    this.opened.set(ref, parcel?.coins ?? this.opened.get(ref)!);
    this.balance += parcel?.coins ?? 0;
    // The news is quicker than the answer.
    if (parcel !== undefined) news({ type: "SOCIAL_PARCEL" });
    if (this.fails[ref] === "lost") throw new TypeError("cut off");
    const answer = { awarded: parcel?.coins ?? 0, balance: this.balance };
    if (this.slow > 0) await new Promise((resolve) => setTimeout(resolve, this.slow));
    return Response.json(answer);
  }

  private profile({ method, body }: RequestInit): Response {
    if (method === "PUT") {
      this.saved.push(JSON.parse(String(body)));
      this.showcase = (JSON.parse(String(body)) as { showcase: string[] | null }).showcase;
    }
    return Response.json({ publicStats: true, showcase: this.showcase, earned: ["trophy.win-streak", "trophy.club-host"] });
  }

  private loadout({ method, body }: RequestInit): Response {
    if (method === "PUT") {
      this.worn = (JSON.parse(String(body)) as { loadout: Record<string, string> }).loadout;
      this.saved.push(this.worn);
    }
    return Response.json({ loadout: this.worn, public: this.worn, saved: true });
  }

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

/** The social line of the page. */
const hearers = new Set<(message: social.ServerMessage) => void>();
const news = (message: social.ServerMessage): void => hearers.forEach((hear) => hear(message));
const line = {
  get: () => null,
  subscribe: () => () => undefined,
  onNews: (hear: (message: social.ServerMessage) => void) => {
    hearers.add(hear);
    return () => hearers.delete(hear);
  }
} as unknown as SocialLine;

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
    <SocialLineContext value={line}>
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
    </SocialLineContext>
  );
}

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The words of what is laid ready are read when they are needed: that goes by no clock of the test. */
const wordsAreRead = (): Promise<void> => act(async () => void (await vi.dynamicImportSettled()));
/** The boxes that have a place, from the buttons on; one that is on its way has none any more. */
const boxes = (): readonly HTMLElement[] => screen.queryAllByRole("button", { name: /^Open your reward/u, hidden: true }).filter((one) => one.parentElement!.dataset.place !== undefined).reverse();
const box = (): HTMLElement => boxes()[0]!;
const nameOf = (one: HTMLElement | undefined): string | undefined => one?.getAttribute("aria-label")?.replace("Open your reward: ", "");
const named = (): string | undefined => nameOf(box());
const names = (): readonly (string | undefined)[] => boxes().map(nameOf);
const states = (): readonly (string | undefined)[] => boxes().map((one) => one.dataset.state);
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
  await wordsAreRead();
  await pass(100);
  // Eight have dropped into their places.
  await pass(1_400);
  return view;
}

let isPhone = false;
let isCalm = false;
/** How wide the part of the row is that the buttons leave free. */
let room = 1_000;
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
  isPhone = isCalm = false;
  room = 1_000;
  // happy-dom lays nothing out.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.className === "lobbyParcels" ? room : this.className === "parcelPlace" ? 66 : 0;
  });
  vi.stubGlobal("matchMedia", (query: string) => ({ get matches() { return (isPhone && query.includes("portrait")) || (isCalm && query.includes("reduced-motion: reduce")); }, media: query, addEventListener: (_: string, told: () => void) => turns.add(told), removeEventListener: (_: string, told: () => void) => turns.delete(told) }));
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
    expect([boxes().length, document.querySelectorAll(".lobbyParcels").length]).toEqual([0, 0]);
    cleanup();
    server.won.clear();
    await visit();
    expect([boxes().length, document.querySelectorAll(".lobbyParcels").length]).toEqual([0, 0]);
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
    // Between them only the crest on the picture's rim, which a phone does not show.
    expect(document.querySelector(".lobbyProfile ~ :not(.lobbyCrestRim)")!.contains(box())).toBe(true);
  });

  it("is a box for each reward: the second of the day pressed first pays the first task and is gone itself, the other stays and pays the second", async () => {
    server.winToday(1, 2);
    server.won.add("mp_finish_20");
    await visit();
    expect(names()).toEqual(["Daily task", "Daily task", "Weekly task"]);
    const [first, second, weekly] = boxes();
    await press(second!);
    await pass(5_000);
    expect(server.claims).toEqual(["win10_medium"]);
    expect([purse(), boxes()]).toEqual(["7000", [first, weekly]]);
    await press(first!);
    await pass(5_000);
    expect(server.claims).toEqual(["win10_medium", "win20_hard"]);
    expect([purse(), boxes()]).toEqual(["11000", [weekly]]);
  });

  it("is a row with the dearest at its end, and any of them can be opened, in any order", async () => {
    server.winToday(1, 2);
    ["boss50", "mp_finish_20", "sp_epic50_x2"].forEach((id) => server.won.add(id));
    await visit();
    expect(names()).toEqual(["Daily task", "Daily task", "Weekly task", "Weekly task", "Won in the Boss Arena"]);
    const seen: unknown[] = [];
    for (const nth of [3, 0, 2, 1, 0]) {
      await press(boxes()[nth]!);
      seen.push(document.querySelector<HTMLElement>(".parcelLayer")!.dataset.kind);
      await pass(8_400);
      seen.push(purse());
    }
    expect(seen).toEqual(["casket", "105000", "small", "107000", "casket", "507000", "club", "547000", "small", "551000"]);
    expect([boxes(), server.balance]).toEqual([[], 551_000]);
  });

  it("has as many boxes as there are places, says how many more wait, and the next one comes in at the end", async () => {
    room = 3 * 66 + 20;
    server.winToday(1, 2);
    ["boss50", "mp_finish_20", "sp_epic50_x2"].forEach((id) => server.won.add(id));
    await visit();
    expect(boxes().map((one) => [nameOf(one), one.textContent])).toEqual([["Daily task", ""], ["Daily task", ""], ["Weekly task", "+2"]]);
    const [first, , last] = boxes();
    await press(first!);
    await pass(2_000);
    // It is on its way, and its place is free already.
    expect(boxes().map((one) => [nameOf(one), one.textContent])).toEqual([["Daily task", ""], ["Weekly task", ""], ["Weekly task", "+1"]]);
    expect(boxes()[1]).toBe(last);
    await pass(2_000);
    expect(boxes().map((one) => one.parentElement!.style.getPropertyValue("--place"))).toEqual(["0", "1", "2"]);
    expect(states()).toEqual(["waiting", "waiting", "waiting"]);
  });

  it("has another number of places in a window of another size, and keeps them while a layer hides the lobby", async () => {
    const resized: (() => void)[] = [];
    vi.stubGlobal("ResizeObserver", class {
      constructor(told: () => void) {
        resized.push(told);
      }
      observe(): void {}
      disconnect(): void {}
    });
    const isNow = async (wide: number): Promise<number> => {
      room = wide;
      await act(async () => resized.forEach((told) => told()));
      return boxes().length;
    };
    server.winToday(1, 2, 3, 4);
    await visit();
    // Hidden it has no size at all, and coming back it must not begin with a single box.
    expect([boxes().length, await isNow(140), await isNow(0), await isNow(1_000)]).toEqual([4, 2, 2, 4]);
  });

  it("is two boxes on a phone, however wide it is", async () => {
    isPhone = true;
    server.winToday(1, 2, 3);
    await visit();
    expect(boxes().map(({ textContent }) => textContent)).toEqual(["", "+1"]);
  });

  it("stirs by turns, and eight together no more often than one", async () => {
    server.winToday(1, 2, 3, 4);
    WEEKLY_TASKS.forEach(({ id }) => server.won.add(id));
    await visit();
    expect(states()).toEqual(Array.from({ length: 8 }, () => "waiting"));
    const stirred: number[] = [];
    let before = -1;
    for (let ms = 0; ms < 60_000; ms += 50) {
      await pass(50);
      const now = states().flatMap((is, nth) => (is === "stirring" ? [nth] : []));
      expect(now.length).toBeLessThanOrEqual(1);
      if (now.length === 1 && before === -1) stirred.push(now[0]!);
      before = now[0] ?? -1;
    }
    // One alone: after 2.2, 3.4, 5, 8, 14 and 14 seconds.
    expect(stirred).toHaveLength(6);
    expect(new Set(stirred).size).toBe(6);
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
  it("claims one task, says what it was, and lets its coins into the purse when they come in", async () => {
    server.winToday(1);
    await visit();
    await press(box());
    await pass(1_250);
    expect(words()).toBe("+2,000Daily task");
    // They are paid, and still lie round the box.
    expect([server.balance, purse()]).toEqual([7_000, "5000"]);
    await pass(5_000);
    expect([boxes().length, purse()]).toEqual([0, "7000"]);
    expect(sounds).toEqual(["parcelSmall", "coinClaim"]);
  });

  it("while another one opens is not lost: two quick presses on two boxes of the day pay two tasks, and one opens after the other", async () => {
    server.winToday(1, 2, 3);
    await visit();
    const [first, second, third] = boxes();
    await press(third!);
    await press(first!);
    expect(states()).toEqual(["called", "waiting", "opening"]);
    const seen: (readonly [string, string])[] = [];
    for (let ms = 0; ms < 6_000; ms += 20) {
      await pass(20);
      expect(document.querySelectorAll(".parcelLayer").length).toBeLessThanOrEqual(1);
      const now = [words().replace(/^\+[\d,]+/u, (sum) => (["+2,000", "+4,000"].includes(sum) ? sum : "")), purse()] as const;
      if (seen.at(-1)?.join() !== now.join()) seen.push(now);
    }
    expect(server.claims).toEqual(["win10_medium", "win20_hard"]);
    expect([boxes(), server.balance, purse()]).toEqual([[second], 11_000, "11000"]);
    // Both are paid within the first moment, and the purse knows of neither before its own coins come in.
    const purses = (why: string): readonly number[] => seen.filter(([what]) => what.startsWith(why)).map(([, coins]) => Number(coins));
    expect([Math.min(...purses("+2,000")), Math.max(...purses("+2,000"))]).toEqual([5_000, 7_000]);
    expect([Math.min(...purses("+4,000")), Math.max(...purses("+4,000"))]).toEqual([7_000, 11_000]);
    const sums = seen.map(([, coins]) => Number(coins));
    expect(sums).toEqual([...sums].sort((a, b) => a - b));
  });

  it("on all of them at once opens them all, one after another, and each pays its own", async () => {
    server.winToday(1, 2, 3, 4);
    server.won.add("mp_finish_20").add("boss30");
    server.slow = 120;
    await visit();
    for (const one of [...boxes()].reverse()) await press(one);
    await pass(25_000);
    expect(server.claims).toEqual(["boss30", "mp_finish_20", "win10_medium", "win20_hard", "win30_epic", "win50_epic"]);
    expect([boxes().length, server.balance, purse()]).toEqual([0, 225_000, "225000"]);
  });

  it("goes on when the one before it gets no answer: that one stands in its place again, and the first task is paid to the next", async () => {
    server.winToday(1, 2);
    server.fails = { win10_medium: "refused" };
    await visit();
    const [first, second] = boxes();
    await press(first!);
    await pass(100);
    server.fails = {};
    await press(second!);
    await pass(6_000);
    expect(server.claims).toEqual(["win10_medium", "win10_medium"]);
    expect([boxes(), purse()]).toEqual([[first], "7000"]);
    await press(first!);
    await pass(6_000);
    expect([boxes().length, server.balance, purse()]).toEqual([0, 11_000, "11000"]);
  });

  it("by the keyboard lets it go on at the next box once this one is on its way, and by the mouse does not", async () => {
    server.winToday(1, 2, 3);
    await visit();
    const [first, second, third] = boxes();
    // They are read from the left, and the first stands at the right end.
    expect(third!.compareDocumentPosition(first!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    third!.focus();
    await press(third!);
    // As a browser does when what has the focus is hidden.
    third!.blur();
    await pass(1_000);
    expect(document.activeElement).toBe(document.body);
    await pass(900);
    expect(document.activeElement).toBe(second);
    await press(second!);
    second!.blur();
    await pass(3_000);
    expect(document.activeElement).toBe(first);
    first!.blur();
    await act(async () => void fireEvent.click(first!, { detail: 1 }));
    await pass(3_000);
    expect([boxes().length, document.activeElement]).toEqual([0, document.body]);
  });

  it("by the keyboard on the one beside the buttons goes on at the one that takes its place, and leaves the focus where the player has put it", async () => {
    server.winToday(1, 2, 3);
    await visit();
    const [first, second, third] = boxes();
    await press(first!);
    await pass(3_000);
    expect(document.activeElement).toBe(second);
    await press(second!);
    calendar().focus();
    await pass(3_000);
    expect([boxes(), document.activeElement]).toEqual([[third], calendar()]);
  });

  it("with less motion opens it at once, and the next one the moment it goes", async () => {
    isCalm = true;
    server.winToday(1, 2);
    await visit();
    await press(boxes()[0]!);
    await press(boxes()[1]!);
    await pass(10);
    expect([states(), words()]).toEqual([["open", "called"], "+2,000Daily task"]);
    await pass(500);
    expect([states(), words(), purse()]).toEqual([["open"], "+4,000Daily task", "7000"]);
    await pass(1_600);
    expect([boxes().length, purse()]).toEqual([0, "11000"]);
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
    await press(boxes()[0]!);
    await press(boxes()[1]!);
    view.unmount();
    await pass(5_000);
    // The second one had not been asked for yet, and was pressed all the same.
    expect(server.balance).toBe(11_000);
    await visit();
    expect([boxes().length, purse()]).toEqual([0, "11000"]);
  });

  it("in a lobby that is built anew meanwhile keeps all the coins, also of one that had not opened yet", async () => {
    server.won.add("mp_finish_20").add("boss30");
    const view = await visit();
    await press(boxes()[0]!);
    await press(boxes()[1]!);
    await pass(1_200);
    expect(purse()).toBe("5000");
    view.rerender(<Lobby classic={{} as NonNullable<Classic>} />);
    await pass(3_000);
    expect([boxes().length, purse()]).toEqual([0, "195000"]);
  });

  it("goes on where it was when the phone is turned, and the others move to their new place when it is over", async () => {
    server.won.add("mp_finish_20").add("boss30").add("boss50");
    await visit();
    const inBar = (): readonly boolean[] => boxes().map((one) => one.closest(".lobbyTopBar") !== null);
    await press(boxes()[1]!);
    await pass(1_500);
    room = 140;
    await turn(true);
    expect([states()[1], inBar()]).toEqual(["open", [true, true, true]]);
    await pass(6_000);
    expect([names(), inBar(), purse()]).toEqual([["Weekly task", "Won in the Boss Arena"], [false, false], "155000"]);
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

  it("shows a box to nobody who has logged out, not even one that is open, and claims nothing for them any more", async () => {
    server.won.add("mp_finish_20").add("boss30").add("boss50");
    server.slow = 1_000;
    const view = await visit();
    for (const nth of [0, 1]) await press(boxes()[nth]!);
    await pass(500);
    expect(states()).toEqual(["opening", "called", "waiting"]);
    view.rerender(<Lobby guest />);
    await pass(5_000);
    expect([boxes().length, words(), document.querySelectorAll(".parcelLayer, .lobbyParcels").length]).toEqual([0, "", 0]);
    expect(server.claims).toEqual(["mp_finish_20"]);
    // Whoever comes next begins with a purse of their own.
    view.rerender(<Lobby />);
    await pass(1_000);
    expect([names().length, purse()]).toEqual([2, String(server.balance)]);
  });

  it("a press of someone who has logged out opens no box of whoever comes next", async () => {
    server.won.add("mp_finish_20").add("boss30").add("boss50");
    const view = await visit();
    server.slow = 3_000;
    for (const nth of [0, 1]) await press(boxes()[nth]!);
    await pass(100);
    server.slow = 10;
    view.rerender(<Lobby guest />);
    await pass(100);
    view.rerender(<Lobby />);
    for (let second = 0; second < 8; second++) await pass(1_000);
    // The second one had not been asked for yet.
    expect(server.claims).toEqual(["mp_finish_20"]);
    expect([names().length, states()]).toEqual([2, ["waiting", "waiting"]]);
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
  it("over midnight the boxes of the day are gone without a word, and the week's close up", async () => {
    server.winToday(1, 2);
    server.won.add("mp_finish_20").add("boss30");
    await visit();
    expect(names()).toEqual(["Daily task", "Daily task", "Weekly task", "Won in the Boss Arena"]);
    const [, , ...ofWeek] = boxes();
    await pass(HOUR + 1_000);
    expect(boxes()).toEqual(ofWeek);
    expect(ofWeek.map((one) => one.parentElement!.style.getPropertyValue("--place"))).toEqual(["0", "1"]);
    expect([words(), server.balance, purse(), server.claims.length]).toEqual(["", 5_000, "5000", 0]);
    expect(sounds).toEqual([]);
  });

  it("one that is open over midnight is paid and seen to its end, and the others of the day are gone", async () => {
    server.winToday(1, 2, 3);
    await visit();
    await pass(MIDNIGHT - Date.now() - 1_000);
    await press(boxes()[1]!);
    await pass(1_200);
    expect([states(), words()]).toEqual([["open"], "+2,000Daily task"]);
    await pass(5_000);
    expect([boxes().length, server.balance, purse()]).toEqual([0, 7_000, "7000"]);
  });

  it("presses a moment before midnight pay what still belongs to the day, and never twice", async () => {
    server.winToday(1, 2);
    await visit();
    await pass(MIDNIGHT - Date.now() - 100);
    server.slow = 150;
    await press(boxes()[0]!);
    await press(boxes()[1]!);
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

  it("what another tab takes out of the middle of the row is gone from there, also while a box is open and another waits for its turn", async () => {
    server.winToday(1);
    server.won.add("mp_finish_20").add("sp_epic50_x2").add("boss30");
    await visit();
    const [daily, club, casket, boss] = boxes();
    server.claim("mp_finish_20", false);
    await otherTab("domino-poker-reward-taken");
    await pass(500);
    expect([boxes(), purse()]).toEqual([[daily, casket, boss], "45000"]);
    expect(club!.isConnected).toBe(false);

    await press(boss!);
    await press(daily!);
    await pass(600);
    server.claim("sp_epic50_x2", false);
    await otherTab("domino-poker-reward-taken");
    await pass(100);
    // The coins of the other tab are in the purse, and those of the two boxes are not.
    expect([states(), purse()]).toEqual([["called", "opening"], "145000"]);
    expect(boxes()).toEqual([daily, boss]);
    await pass(8_000);
    expect([boxes().length, server.balance, purse()]).toEqual([0, 297_000, "297000"]);
  });

  it("asks the server only when it was a reward that the other tab has taken, and not once the lobby is left", async () => {
    const view = await visit();
    expect([await otherTab("domino-poker-theme"), refreshed.mock.calls.length]).toEqual([0, 0]);
    // The tasks of the day and of the week, and what is laid ready; the purse is asked for by the account.
    expect([await otherTab("domino-poker-reward-taken"), refreshed.mock.calls.length]).toEqual([3, 1]);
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

describe("what the server has laid ready", () => {
  const LONGEST = "Wwwwwwwwwwwwwwwwwwww";
  const layThree = (): void => {
    server.lay("came", 5_000, { of: "invitedBy", name: "Ann" });
    server.lay("played", 10_000, { of: "fiveGames" });
    server.lay("friend", 25_000, { of: "bonusCame", name: LONGEST });
  };
  const choice = (name: string): HTMLElement => screen.getByRole("button", { name, hidden: true });
  const say = async (message: social.ServerMessage): Promise<void> => {
    await act(async () => news(message));
    await wordsAreRead();
  };

  it("is a box for each, and each pays its own as it opens and says what for; before that nothing of it is in the purse", async () => {
    layThree();
    await visit();
    expect(names()).toEqual(["Ann invited you", "You have played your first five games", `${LONGEST} plays thanks to you`]);
    expect([purse(), server.balance]).toEqual(["5000", 5_000]);
    const seen: unknown[] = [];
    for (let nth = 0; nth < 3; nth++) {
      await press(box());
      await pass(nth === 0 ? 1_250 : 3_000);
      seen.push([document.querySelector<HTMLElement>(".parcelLayer")?.dataset.kind, words(), purse()]);
      await pass(6_000);
      seen.push(purse());
    }
    expect(seen).toEqual([
      ["small", "+5,000Ann invited you", "5000"],
      "10000",
      ["club", "+10,000You have played your first five games", "10000"],
      "20000",
      ["club", `+25,000${LONGEST} plays thanks to you`, "20000"],
      "45000"
    ]);
    expect([boxes().length, server.balance, server.claims]).toEqual([0, 45_000, ["came", "played", "friend"]]);
  });

  it("the purse never shows the coins before they fly in, though the news of the opening comes before its answer", async () => {
    server.slow = 400;
    layThree();
    await visit();
    await press(boxes()[2]!);
    const sums: number[] = [];
    for (let ms = 0; ms < 9_000; ms += 20) {
      await pass(20);
      if (sums.at(-1) !== Number(purse())) sums.push(Number(purse()));
    }
    expect([sums[0], sums.at(-1)]).toEqual([5_000, 30_000]);
    expect(sums).toEqual([...sums].sort((a, b) => a - b));
  });

  it("stands beside the tasks, and all of them pressed at once open one after another, each once", async () => {
    layThree();
    server.winToday(1);
    server.won.add("mp_finish_20");
    await visit();
    expect(names()).toEqual(["Daily task", "Ann invited you", "You have played your first five games", `${LONGEST} plays thanks to you`, "Weekly task"]);
    for (const one of [...boxes()]) {
      await press(one);
      await press(one);
    }
    await pass(30_000);
    expect([boxes().length, server.balance, purse()]).toEqual([0, 87_000, "87000"]);
    expect(server.claims).toEqual(["win10_medium", "came", "played", "friend", "mp_finish_20"]);
  });

  it("comes into an open lobby as soon as it is told of, and what was missed comes with the next connection", async () => {
    await visit();
    server.lay("friend", 25_000, { of: "bonusCame", name: "Bob" });
    await say({ type: "SOCIAL_PARCEL" });
    await pass(1_000);
    expect(names()).toEqual(["Bob plays thanks to you"]);
    server.lay("played", 10_000, { of: "fiveGames" });
    await say({ type: "SOCIAL_STATE" } as social.ServerMessage);
    await pass(1_000);
    expect(names()).toEqual(["You have played your first five games", "Bob plays thanks to you"]);
    const asked = vi.mocked(fetch).mock.calls.length;
    await say({ type: "SOCIAL_FRIEND" } as social.ServerMessage);
    expect(vi.mocked(fetch).mock.calls.length).toBe(asked);
  });

  it("opened on another device it is gone here, and its coins are in the purse", async () => {
    layThree();
    await visit();
    server.laid = server.laid.filter(({ ref }) => ref !== "friend");
    server.opened.set("friend", 25_000);
    server.balance += 25_000;
    await say({ type: "SOCIAL_PARCEL" });
    await pass(1_000);
    expect([names().length, purse()]).toEqual([2, "30000"]);
  });

  it("opened on another device a moment before the press it pays nothing twice: the box goes without a word", async () => {
    layThree();
    await visit();
    server.laid = server.laid.filter(({ ref }) => ref !== "friend");
    server.opened.set("friend", 25_000);
    server.balance += 25_000;
    await press(boxes()[2]!);
    await pass(5_000);
    expect([names().length, purse(), words()]).toEqual([2, "30000", ""]);
  });

  it("whose answer is lost although it was paid: the box goes, and the purse has what the server says", async () => {
    layThree();
    server.fails = { friend: "lost" };
    await visit();
    await press(boxes()[2]!);
    await pass(5_000);
    expect([names().length, purse()]).toEqual([2, "30000"]);
  });

  it("beside a full purse it shuts again, says why and waits; the words go with the next press, and later it opens", async () => {
    layThree();
    await visit();
    server.isPurseFull = true;
    await press(box());
    await pass(3_000);
    expect(screen.getByRole("alert", { hidden: true }).textContent).toBe("Your purse is full. This waits for you.");
    expect([names().length, words(), purse(), server.opened.size]).toEqual([3, "", "5000", 0]);
    await press(document.body);
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();
    server.isPurseFull = false;
    await press(box());
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();
    await pass(6_000);
    expect([names().length, purse()]).toEqual([2, "10000"]);
  });

  describe("a thing that stays", () => {
    /** It has opened, and its buttons have come a while after that. */
    const itIsOpen = async (): Promise<void> => {
      await pass(4_000);
      await pass(2_000);
    };

    it("lies in an egg with its picture, stays open whatever is pressed beside it, and is put on by the way of the store", async () => {
      server.lay("host", "reward.title.the-host", { of: "friendsPlay", count: 3 });
      server.worn = { frame: "frame.gold-casino" };
      await visit();
      expect(nameOf(box())).toBe("3 friends play thanks to you");
      await press(box());
      await itIsOpen();
      expect([document.querySelector<HTMLElement>(".parcelLayer")!.dataset.kind, words()]).toEqual(["egg", "The Host3 friends play thanks to youNew title"]);
      expect(document.querySelector(".parcelWords img")!.getAttribute("src")).toBe("/assets/shop/title/the-host.webp");
      await press(document.querySelector<HTMLElement>(".parcelLayer")!);
      await pass(5_000);
      expect(state()).toBe("open");
      await press(choice("Equip"));
      await pass(3_000);
      expect(server.saved).toEqual([{ frame: "frame.gold-casino", title: "reward.title.the-host" }]);
      expect([boxes().length, purse(), server.claims]).toEqual([0, "5000", ["host"]]);
    });

    it("left for later is gone as well, and nothing is put on", async () => {
      server.lay("lord", "reward.title.lord-of-doubles", { of: "newThing" });
      await visit();
      await press(box());
      await itIsOpen();
      expect([words(), document.querySelector(".parcelWords img")]).toEqual(["Lord of DoublesNew titleDoubles in Gold", null]);
      await press(choice("Later"));
      await pass(3_000);
      expect([boxes().length, server.saved, server.claims]).toEqual([0, [], ["lord"]]);
    });

    it("a trophy goes on the card, beside those the player has chosen; without a choice it is there by itself", async () => {
      const equip = async (): Promise<void> => {
        server.lay("streak", "trophy.win-streak", { of: "newThing" });
        await visit();
        await press(box());
        await itIsOpen();
        await press(choice("Equip"));
        await pass(3_000);
        cleanup();
      };
      await equip();
      expect(server.saved).toEqual([]);
      server.showcase = ["trophy.club-host"];
      await equip();
      expect(server.saved).toEqual([{ publicStats: true, showcase: ["trophy.club-host", "trophy.win-streak"] }]);
      await equip();
      expect(server.saved).toHaveLength(1);
    });

    it("waits its turn beside coins: pressed after them it opens when they are on their way", async () => {
      server.lay("host", "reward.title.the-host", { of: "friendsPlay", count: 3 });
      server.lay("friend", 25_000, { of: "bonusCame", name: "Bob" });
      await visit();
      const [coins, egg] = boxes();
      await press(egg!);
      await press(coins!);
      await itIsOpen();
      // It stays open until something is chosen, and nothing else opens meanwhile.
      expect(states()).toEqual(["called", "open"]);
      await press(choice("Later"));
      await pass(8_000);
      expect([boxes().length, purse()]).toEqual([0, "30000"]);
    });
  });

  it("of a reason or a thing this page does not know is no box, and hides no other", async () => {
    server.lay("next year", 7_000, { of: "crystal" } as unknown as ParcelWhy);
    server.lay("unknown", "reward.title.of-next-year", { of: "newThing" });
    server.lay("friend", 25_000, { of: "bonusCame", name: "Bob" });
    await visit();
    expect(names()).toEqual(["Bob plays thanks to you"]);
  });

  it("is not asked for by a guest, and goes with whoever logs out", async () => {
    layThree();
    const askedFor = (): number => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/parcels")).length;
    const view = await visit(true);
    await say({ type: "SOCIAL_PARCEL" });
    expect([boxes().length, askedFor()]).toEqual([0, 0]);
    view.rerender(<Lobby />);
    await wordsAreRead();
    await pass(2_000);
    expect([boxes().length, askedFor()]).toEqual([3, 1]);
    view.rerender(<Lobby guest />);
    await pass(100);
    expect(boxes().length).toBe(0);
  });
});
