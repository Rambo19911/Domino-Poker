// @vitest-environment happy-dom
import { existsSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DailyWindow, type DailyTab } from "../../components/daily/DailyWindow";
import { TasksTab } from "../../components/daily/TasksTab";
import { ARENA_EMBLEM_SRC } from "../../lib/boss/bossArt";
import { bossArenaView } from "../../lib/boss/bossArena";
import type { DailyClaimView, DailyTasksView } from "../../lib/daily/dailyApi";
import type { WeeklyTasksView } from "../../lib/weekly/weeklyApi";
import { getAppStrings } from "../../lib/i18n";
import { en } from "../../lib/locales/en";
import type { AudioSettings } from "../../lib/useAudioSettings";

const audio = { play: vi.fn() } as unknown as AudioSettings;

const STATE: DailyTasksView = {
  serverDay: "20260710",
  secondsUntilReset: 3661, // 01:01:01
  anyClaimable: true,
  tasks: [
    { id: "win10_medium", difficulty: "medium", requiredRounds: 10, rewardCoins: 2000, order: 1, progress: 1, claimed: false, unlocked: true, claimable: true },
    { id: "win20_hard", difficulty: "hard", requiredRounds: 20, rewardCoins: 4000, order: 2, progress: 0, claimed: false, unlocked: false, claimable: false },
    { id: "win30_epic", difficulty: "epic", requiredRounds: 30, rewardCoins: 8000, order: 3, progress: 0, claimed: false, unlocked: false, claimable: false },
    { id: "win50_epic", difficulty: "epic", requiredRounds: 50, rewardCoins: 16000, order: 4, progress: 0, claimed: false, unlocked: false, claimable: false }
  ]
};

const WEEKLY_STATE: WeeklyTasksView = {
  serverWeek: "20260706",
  secondsUntilReset: 3661,
  anyClaimable: true,
  tasks: [
    { id: "mp_finish_20", kind: "mp_finish", threshold: 20, rewardCoins: 40000, hasPlayButton: false, progress: 12, claimed: false, claimable: false },
    { id: "sp_epic50_x2", kind: "sp_win", difficulty: "epic", exactRounds: 50, threshold: 2, rewardCoins: 100000, hasPlayButton: false, progress: 2, claimed: false, claimable: true },
    { id: "boss30", kind: "sp_win", difficulty: "epic", variant: "weekly_bosses", exactRounds: 30, threshold: 1, rewardCoins: 150000, hasPlayButton: true, progress: 0, claimed: false, claimable: false },
    { id: "boss50", kind: "sp_win", difficulty: "epic", variant: "weekly_bosses", exactRounds: 50, threshold: 1, rewardCoins: 400000, hasPlayButton: true, progress: 0, claimed: false, claimable: false }
  ]
};

type Props = ComponentProps<typeof TasksTab>;

const setWidth = (width: number): void => (window as unknown as { happyDOM: { setViewport(size: { width: number }): void } }).happyDOM.setViewport({ width });
const COMPUTER = 1366;
const PHONE = 390;

/** The window as the lobby opens it: with the tasks alone. */
function renderWindow(overrides: Partial<Props> = {}) {
  const props: Props = {
    audio,
    labels: en,
    locale: "en",
    state: STATE,
    claim: vi.fn(),
    weeklyState: WEEKLY_STATE,
    weeklyClaim: vi.fn(),
    resetAt: Date.now() + 3_661_000,
    weeklyResetAt: Date.now() + 3_661_000,
    bosses: bossArenaView("account", WEEKLY_STATE),
    onOpenArena: vi.fn(),
    onBalanceChange: vi.fn(),
    ...overrides
  };
  const onClose = vi.fn();
  const tasks: DailyTab = { id: "tasks", waits: true, body: <TasksTab {...props} /> };
  return { props, onClose, ...render(<DailyWindow audio={audio} labels={en} locale="en" tabs={[tasks]} onClose={onClose} />) };
}

/** One of the two lists of a computer's window, by its name. */
const list = (name: string) => within(screen.getByRole("region", { name }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the tasks on a computer", () => {
  beforeEach(() => setWidth(COMPUTER));

  it("has both lists on the screen at once, each with its own words and clock, and no switch between them", () => {
    renderWindow({ weeklyResetAt: Date.now() + (4 * 86_400 + 3661) * 1000 });
    expect(list(en.dailyTab).getByText("Win a game with 10 rounds on Medium")).toBeTruthy();
    expect(list(en.dailyTab).getByText(en.dailyTasksSubtitle)).toBeTruthy();
    expect(list(en.dailyTab).getByText("Resets in 01:01:01")).toBeTruthy();
    expect(list(en.weeklyTab).getByText("Play and finish 20 multiplayer games")).toBeTruthy();
    expect(list(en.weeklyTab).getByText(en.weeklyTasksSubtitle)).toBeTruthy();
    expect(list(en.weeklyTab).getByText("Resets in 4d 01:01:01")).toBeTruthy();
    expect(list(en.weeklyTab).getByText("Boss challenges are in the Boss Arena")).toBeTruthy();
    expect(screen.queryByRole("button", { name: en.weeklyTab })).toBeNull();
  });

  it.each([
    ["uk", "Зіграй і заверши 20 багатокористувацьких партій", "Виграй 2 партії з 50 раундами на рівні Epic"],
    ["be", "Згуляй і завяршы 20 сеткавых партый", "Выйграй 2 партыі з 50 раўндамі на ўзроўні Epic"],
    ["pl", "Rozegraj i ukończ 20 gier wieloosobowych", "Wygraj 2 gry z 50 rundami na poziomie Epic"],
    ["cs", "Odehraj a dokonči 20 her pro více hráčů", "Vyhraj 2 hry s 50 koly na úrovni Epic"],
    ["sk", "Odohraj a dokonči 20 hier pre viac hráčov", "Vyhraj 2 hry s 50 kolami na úrovni Epic"],
    ["lt", "Sužaisk ir užbaik 20 kelių žaidėjų partijų", "Laimėk 2 partijas su 50 raundų (Epic)"],
    ["ro", "Joacă și termină 20 de partide multiplayer", "Câștigă 2 partide cu 50 de runde pe Epic"]
  ] as const)("writes the word for a game as its number needs it: %s", (locale, twenty, two) => {
    const labels = getAppStrings(locale);
    renderWindow({ labels, locale });
    const goals = [...screen.getByRole("region", { name: labels.weeklyTab }).querySelectorAll("h3.dailyCardTitle")].map((goal) => goal.textContent);
    expect(goals.slice(0, 2)).toEqual([twenty, two]);
  });

  it("writes the rounds of a daily task as their number needs it", () => {
    const labels = getAppStrings("ro");
    renderWindow({ labels, locale: "ro" });
    const goals = [...screen.getByRole("region", { name: labels.dailyTab }).querySelectorAll("h3.dailyCardTitle")].map((goal) => goal.textContent);
    expect(goals.map((goal) => /cu (.+) pe/u.exec(goal!)![1])).toEqual(["10 runde", "20 de runde", "30 de runde", "50 de runde"]);
  });

  it("collects a reward of either list where it is", async () => {
    const claim = vi.fn().mockResolvedValue({ awarded: 2000, balance: 7000, alreadyClaimed: false, state: STATE });
    const weeklyClaim = vi.fn().mockResolvedValue({ awarded: 100000, balance: 107000, alreadyClaimed: false, state: WEEKLY_STATE });
    const { props } = renderWindow({ claim, weeklyClaim });
    fireEvent.click(list(en.dailyTab).getByRole("button", { name: en.dailyClaim }));
    await waitFor(() => expect(props.onBalanceChange).toHaveBeenLastCalledWith(7000));
    expect(claim.mock.calls).toEqual([["win10_medium"]]);
    fireEvent.click(list(en.weeklyTab).getByRole("button", { name: en.dailyClaim }));
    await waitFor(() => expect(props.onBalanceChange).toHaveBeenLastCalledWith(107000));
    expect(weeklyClaim.mock.calls).toEqual([["sp_epic50_x2"]]);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("explains each list behind the ? beside its name", () => {
    renderWindow();
    fireEvent.click(list(en.weeklyTab).getByRole("button", { name: en.weeklyInfoLabel }));
    expect(list(en.weeklyTab).getByRole("note").textContent).toContain(en.weeklyInfoReset);
    expect(list(en.dailyTab).queryByRole("note")).toBeNull();
    fireEvent.click(list(en.dailyTab).getByRole("button", { name: en.dailyInfoLabel }));
    expect(list(en.dailyTab).getByRole("note").textContent).toContain(en.dailyInfoConditions);
  });

  it("shows on each card what is asked, how far it is, and a picture that is there, also for a task it does not know", () => {
    const [first, ...others] = STATE.tasks;
    const [games, ...weeklyOthers] = WEEKLY_STATE.tasks;
    renderWindow({
      state: { ...STATE, tasks: [{ ...first!, claimed: true, claimable: false }, { ...others[0]!, unlocked: true }, { ...others[2]!, id: "new_daily" }] },
      weeklyState: { ...WEEKLY_STATE, tasks: [games!, { ...games!, id: "new_weekly" }, ...weeklyOthers] }
    });
    const cards = (name: string) =>
      [...screen.getByRole("region", { name }).querySelectorAll<HTMLElement>(".dailyCard")].map((card) => [
        card.dataset.status,
        card.querySelector("h3")?.textContent,
        card.querySelector<HTMLElement>(".dailyProgressFill")?.style.width,
        card.querySelector(".dailyCardAction")?.textContent,
        card.querySelector("img")?.getAttribute("src")
      ]);
    expect(cards(en.dailyTab)).toEqual([
      ["claimed", "Win a game with 10 rounds on Medium", "100%", en.dailyClaimed, "/assets/daily/win_medium.png"],
      ["open", "Win a game with 20 rounds on Hard", "0%", "0/1", "/assets/daily/win_hard.png"],
      ["locked", "Win a game with 50 rounds on Epic", "0%", en.dailyLocked, "/assets/daily/win_medium.png"]
    ]);
    const weekly = cards(en.weeklyTab);
    expect(weekly).toEqual([
      ["open", "Play and finish 20 multiplayer games", "60%", "12/20", "/assets/daily/Play-and-finish-20-multiplayer-games.png"],
      ["open", "Play and finish 20 multiplayer games", "60%", "12/20", "/assets/daily/win_epic_50.png"],
      ["claimable", "Win 2 games with 50 rounds on Epic", "100%", en.dailyClaim, "/assets/daily/Win-twice-50-round-game-on-Epic.png"],
      ["open", "Boss challenges are in the Boss Arena", undefined, "Open", ARENA_EMBLEM_SRC]
    ]);
    for (const [, , , , src] of [...cards(en.dailyTab), ...weekly]) expect(existsSync(join(import.meta.dirname, "../../public", src!)), src!).toBe(true);
  });

  it("shows on the button that a reward is on its way", async () => {
    let answer: (value: null) => void = () => undefined;
    const { container } = renderWindow({ claim: () => new Promise((resolve) => (answer = resolve)) });
    const busy = () => container.querySelectorAll('.dailyCard [aria-busy="true"]').length;
    expect(busy()).toBe(0);
    fireEvent.click(list(en.dailyTab).getByRole("button", { name: en.dailyClaim }));
    expect(busy()).toBe(1);
    answer(null);
    await waitFor(() => expect(busy()).toBe(0));
  });

  it("says under the card whose claim did not get through, and forgets it at the next claim", async () => {
    const weeklyClaim = vi.fn().mockResolvedValueOnce(null).mockReturnValue(new Promise(() => undefined));
    renderWindow({ claim: vi.fn().mockResolvedValue(null), weeklyClaim });
    const collect = (name: string) => fireEvent.click(list(name).getByRole("button", { name: en.dailyClaim }));
    const cardAbove = () => screen.getByRole("alert").previousElementSibling?.querySelector("h3")?.textContent;
    collect(en.dailyTab);
    await waitFor(() => expect(cardAbove()).toBe("Win a game with 10 rounds on Medium"));
    expect(screen.getByRole("alert").textContent).toBe(en.dailyClaimError);
    collect(en.weeklyTab);
    await waitFor(() => expect(cardAbove()).toBe("Win 2 games with 50 rounds on Epic"));
    collect(en.weeklyTab);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("tells of the claim that was sent, not of a button pressed while it was on its way", async () => {
    let answer: (value: null) => void = () => undefined;
    const weeklyClaim = vi.fn();
    renderWindow({ claim: () => new Promise((resolve) => (answer = resolve)), weeklyClaim });
    fireEvent.click(list(en.dailyTab).getByRole("button", { name: en.dailyClaim }));
    fireEvent.click(list(en.weeklyTab).getByRole("button", { name: en.dailyClaim }));
    answer(null);
    await waitFor(() => expect(list(en.dailyTab).getByRole("alert")).toBeTruthy());
    expect(list(en.weeklyTab).queryByRole("alert")).toBeNull();
    expect(weeklyClaim).not.toHaveBeenCalled();
  });

  it("becomes a phone's window, with one list and the switch, when it is made narrow", async () => {
    renderWindow();
    setWidth(900);
    await waitFor(() => expect(screen.getByRole("button", { name: en.weeklyTab })).toBeTruthy());
    expect(screen.queryByText("Play and finish 20 multiplayer games")).toBeNull();
  });
});

describe("the daily tasks on a phone", () => {
  beforeEach(() => setWidth(PHONE));

  it("renders all four daily tasks with their goal text and reward amounts", () => {
    renderWindow();
    expect(screen.getByText("Win a game with 10 rounds on Medium")).toBeTruthy();
    expect(screen.getByText("Win a game with 50 rounds on Epic")).toBeTruthy();
    expect(screen.getByText(/2[,.\s]?000/u)).toBeTruthy();
    expect(screen.getByText(/16[,.\s]?000/u)).toBeTruthy();
    expect(screen.getByText(/01:01:01/u)).toBeTruthy();
  });

  it("shows a Claim button only for a claimable task; locked tasks show the Locked badge", () => {
    renderWindow();
    expect(screen.getByRole("button", { name: en.dailyClaim })).toBeTruthy();
    expect(screen.getAllByText(en.dailyLocked)).toHaveLength(3);
  });

  it("claims a task, applies the new balance and does not error on success", async () => {
    const claimResult: DailyClaimView = {
      awarded: 2000,
      balance: 7000,
      alreadyClaimed: false,
      state: { ...STATE, tasks: STATE.tasks.map((t) => (t.id === "win10_medium" ? { ...t, claimed: true, claimable: false } : t)) }
    };
    const claim = vi.fn().mockResolvedValue(claimResult);
    const onBalanceChange = vi.fn();
    renderWindow({ claim, onBalanceChange });
    fireEvent.click(screen.getByRole("button", { name: en.dailyClaim }));
    await waitFor(() => expect(claim).toHaveBeenCalledWith("win10_medium"));
    await waitFor(() => expect(onBalanceChange).toHaveBeenCalledWith(7000));
    expect(screen.queryByText(en.dailyClaimError)).toBeNull();
    expect(audio.play).toHaveBeenCalledWith("coinClaim");
  });

  it("opens the info tooltip only on ? click (closed by default, not auto-open)", () => {
    renderWindow();
    const infoBtn = screen.getByRole("button", { name: en.dailyInfoLabel });
    expect(infoBtn.getAttribute("aria-controls")).toBe("daily-info-tip");
    const tip = document.getElementById("daily-info-tip")!;
    expect(tip.getAttribute("data-open")).toBe("false");
    fireEvent.click(infoBtn);
    expect(tip.getAttribute("data-open")).toBe("true");
    expect(tip.textContent).toContain(en.dailyInfoConditions);
    fireEvent.click(infoBtn);
    expect(tip.getAttribute("data-open")).toBe("false");
  });

  it("shows an error when the claim fails", async () => {
    const claim = vi.fn().mockResolvedValue(null);
    renderWindow({ claim });
    fireEvent.click(screen.getByRole("button", { name: en.dailyClaim }));
    await waitFor(() => expect(screen.getByText(en.dailyClaimError)).toBeTruthy());
  });

  it("shows the Claimed badge for an already-claimed task", () => {
    const claimed: DailyTasksView = {
      ...STATE,
      tasks: STATE.tasks.map((t, i) => (i === 0 ? { ...t, claimed: true, claimable: false } : t))
    };
    renderWindow({ state: claimed });
    expect(screen.getByText(en.dailyClaimed)).toBeTruthy();
  });
});

describe("the weekly tasks on a phone", () => {
  beforeEach(() => setWidth(PHONE));

  it("switches to the weekly tab and renders count-based goals + progress", () => {
    renderWindow();
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    expect(screen.getByText("Play and finish 20 multiplayer games")).toBeTruthy();
    // Count-based progress (mp 12/20), nevis binārais (progresa josla + nozīme abi to rāda).
    expect(screen.getAllByText("12/20").length).toBeGreaterThan(0);
  });

  it("shows Claim for a claimable weekly task", () => {
    renderWindow();
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    // sp_epic50_x2 ir claimable → Claim poga.
    expect(screen.getByRole("button", { name: en.dailyClaim })).toBeTruthy();
  });

  it("has one row that leads to the Boss Arena in place of the bosses' tasks", () => {
    const { props } = renderWindow();
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    expect(document.querySelectorAll(".dailyCard")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: en.weeklyPlay })).toBeNull();
    expect(screen.getByText("Boss challenges are in the Boss Arena")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(props.onOpenArena).toHaveBeenCalledTimes(1);
  });

  it("marks the row while a boss's reward waits in the arena, and does not pay it here", () => {
    const row = () => screen.getByText("Boss challenges are in the Boss Arena").closest<HTMLElement>(".dailyCard")!;
    const tasks = WEEKLY_STATE.tasks.map((task) => (task.id === "boss50" ? { ...task, progress: 1, claimable: true } : task));
    renderWindow();
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    expect(row().dataset.status).toBe("open");
    cleanup();
    const weeklyState = { ...WEEKLY_STATE, tasks };
    renderWindow({ weeklyState, bosses: bossArenaView("account", weeklyState) });
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    expect(row().dataset.status).toBe("claimable");
    expect(screen.getAllByRole("button", { name: en.dailyClaim })).toHaveLength(1);
  });

  it("shows no row before the weekly tasks have come", () => {
    renderWindow({ weeklyState: null, bosses: bossArenaView("account", null) });
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    expect(document.querySelectorAll(".dailyCard")).toHaveLength(0);
  });

  it("marks the list that is shown, and leaves the help and the error of the other one behind", async () => {
    renderWindow({ claim: vi.fn().mockResolvedValue(null) });
    const pressed = () => [en.dailyTab, en.weeklyTab].map((name) => screen.getByRole("button", { name }).getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["true", "false"]);
    fireEvent.click(screen.getByRole("button", { name: en.dailyInfoLabel }));
    fireEvent.click(screen.getByRole("button", { name: en.dailyClaim }));
    await waitFor(() => expect(screen.getByText(en.dailyClaimError)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    expect(pressed()).toEqual(["false", "true"]);
    expect(screen.queryByText(en.dailyClaimError)).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("explains no task that is not in the list any more", () => {
    renderWindow();
    fireEvent.click(screen.getByRole("button", { name: en.weeklyTab }));
    fireEvent.click(screen.getByRole("button", { name: en.weeklyInfoLabel }));
    const help = document.getElementById("weekly-info-tip")?.textContent;
    expect(help).toContain(en.weeklyInfoConditions);
    expect(help).not.toContain("3");
  });
});

describe("the window of daily rewards", () => {
  const tab = (id: DailyTab["id"], waits: boolean, foot?: string): DailyTab => ({ id, waits, body: <p>{`the ${id}`}</p>, ...(foot === undefined ? {} : { foot }) });

  it("is called Daily Rewards, and closes by its button and by Escape", () => {
    const { onClose } = renderWindow();
    const dialog = screen.getByRole("dialog", { name: "Daily Rewards" });
    fireEvent.click(within(dialog).getByRole("button", { name: en.close }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(audio.play).toHaveBeenCalledWith("uiClick");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("draws no row of tabs for the tasks alone", () => {
    renderWindow();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tabpanel")).toBeNull();
  });

  it("has a tab for each part, says which of the others wait, and ends with the open part's own line", () => {
    render(<DailyWindow audio={audio} labels={en} locale="en" tabs={[tab("tasks", true), tab("wheel", true, "New spins in 01:00:00"), tab("tree", false)]} startAt="tasks" onClose={vi.fn()} />);
    const row = () => screen.getByRole("tablist");
    expect(within(row()).getAllByRole("tab").map((each) => each.textContent)).toEqual(["Tasks", "Wheel", "Tree"]);
    expect(row().getAttribute("aria-label")).toBe("Parts of the window. Wheel: something waits here");
    expect(row().parentElement?.dataset.waits).toBe("wheel");
    expect(screen.getByRole("tabpanel", { name: "Tasks" }).textContent).toBe("the tasks");
    expect(screen.queryByText("New spins in 01:00:00")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Wheel" }));
    expect(screen.getByRole("tabpanel", { name: "Wheel" }).textContent).toBe("the wheel");
    expect(screen.getByText("New spins in 01:00:00")).toBeTruthy();
    expect(row().parentElement?.dataset.waits).toBe("tasks");
    expect(audio.play).toHaveBeenCalledWith("uiClick");
  });

  it("opens on what waits, first the wheel, then the tree, then the tasks, and marks the tasks that wait too", () => {
    const windowOf = (tasks: boolean, wheel: boolean) => <DailyWindow audio={audio} labels={en} locale="en" tabs={[tab("tasks", tasks), tab("wheel", wheel)]} onClose={vi.fn()} />;
    const open = () => screen.getByRole("tab", { selected: true }).textContent;
    const dots = () => screen.getByRole("tablist").parentElement?.dataset.waits;

    const { rerender } = render(windowOf(true, true));
    expect([open(), dots()]).toEqual(["Wheel", "tasks"]);
    // The spin is used: the wheel stays on the screen.
    rerender(windowOf(true, false));
    expect([open(), dots()]).toEqual(["Wheel", "tasks"]);

    for (const [tasks, wheel, opened] of [[false, true, "Wheel"], [true, false, "Tasks"], [false, false, "Tasks"]] as const) {
      cleanup();
      render(windowOf(tasks, wheel));
      expect([open(), dots()]).toEqual([opened, ""]);
    }

    cleanup();
    render(<DailyWindow audio={audio} labels={en} locale="en" tabs={[tab("tasks", true), tab("wheel", false), tab("tree", true)]} onClose={vi.fn()} />);
    expect([open(), dots()]).toEqual(["Tree", "tasks"]);
  });
});
