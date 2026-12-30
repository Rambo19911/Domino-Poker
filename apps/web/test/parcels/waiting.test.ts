import { DAILY_TASKS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { DailyTasksView } from "../../lib/daily/dailyApi";
import { laidReward, waitingRewards } from "../../lib/parcels/waiting";
import { weeklyTasks } from "../boss/weeklyTasks";

/** The day as the server tells it: which tasks are done, and which of them are paid already. A task can be claimed only after the one before it. */
function day(done: readonly number[], claimed: readonly number[] = []): DailyTasksView {
  const tasks = DAILY_TASKS.map((task) => {
    const unlocked = task.order === 1 || claimed.includes(task.order - 1);
    const [isDone, isClaimed] = [done.includes(task.order), claimed.includes(task.order)];
    return { ...task, progress: isDone ? 1 : 0, claimed: isClaimed, unlocked, claimable: unlocked && isDone && !isClaimed };
  });
  return { serverDay: "20261227", secondsUntilReset: 3_600, tasks, anyClaimable: tasks.some(({ claimable }) => claimable) };
}
const NOTHING = weeklyTasks();
const won = { progress: 1, claimable: true };
const idsOf = (waiting: ReturnType<typeof waitingRewards>): readonly string[] => waiting.map(({ id }) => id);

describe("what waits", () => {
  it("is nothing for a guest, before the server has answered, and when nothing is done", () => {
    expect(waitingRewards(null, null, [])).toEqual([]);
    expect(waitingRewards(day([]), NOTHING, [])).toEqual([]);
    expect(waitingRewards(day([1, 2], [1, 2]), weeklyTasks({ boss30: { progress: 1, claimed: true } }), [])).toEqual([]);
  });

  it("is each task of the day by itself, all of them small and in the order they are paid in, also those that can be claimed only after the first", () => {
    expect(waitingRewards(day([1, 2, 3, 4]), null, [])).toEqual([
      { id: "win10_medium", of: "daily", kind: "small", coins: 2_000, turn: 1 },
      { id: "win20_hard", of: "daily", kind: "small", coins: 4_000, turn: 2 },
      { id: "win30_epic", of: "daily", kind: "small", coins: 8_000, turn: 3 },
      { id: "win50_epic", of: "daily", kind: "small", coins: 16_000, turn: 4 }
    ]);
    expect(idsOf(waitingRewards(day([1, 2, 3], [1]), null, []))).toEqual(["win20_hard", "win30_epic"]);
  });

  it("does not mind what is told of a task that is paid already", () => {
    expect(idsOf(waitingRewards(day([2, 3], [1]), null, []))).toEqual(["win20_hard", "win30_epic"]);
  });

  it("is only what the server would pay: a task behind one that is not done stays out", () => {
    expect(idsOf(waitingRewards(day([1, 3, 4]), null, []))).toEqual(["win10_medium"]);
    expect(waitingRewards(day([2, 3, 4]), null, [])).toEqual([]);
  });

  it("is each task of the week and each boss, the dearest last, behind those of the day", () => {
    const week = weeklyTasks({ boss50: won, boss30: won, sp_epic50_x2: won, mp_finish_20: won });
    expect(waitingRewards(day([4, 3, 2, 1]), week, []).map(({ id, of, kind, coins }) => [id, of, kind, coins])).toEqual([
      ["win10_medium", "daily", "small", 2_000],
      ["win20_hard", "daily", "small", 4_000],
      ["win30_epic", "daily", "small", 8_000],
      ["win50_epic", "daily", "small", 16_000],
      ["mp_finish_20", "weekly", "club", 40_000],
      ["sp_epic50_x2", "weekly", "casket", 100_000],
      ["boss30", "boss", "casket", 150_000],
      ["boss50", "boss", "casket", 400_000]
    ]);
  });

  it("is what the server has laid ready too: its coins among the others by their worth, and a thing at the very end", () => {
    const says = () => ({ coins: 1, why: "" });
    const laid = [
      laidReward({ ref: "title", kind: "egg", coins: 0, item: "reward.title.the-host", why: { of: "friendsPlay", count: 3 } }, says),
      laidReward({ ref: "friend", kind: "club", coins: 25_000, item: null, why: { of: "bonusCame", name: "Bob" } }, says),
      laidReward({ ref: "link", kind: "small", coins: 5_000, item: null, why: { of: "invitedBy", name: "Ann" } }, says)
    ];
    const all = waitingRewards(day([1]), weeklyTasks({ boss50: won, mp_finish_20: won }), laid);
    expect(idsOf(all)).toEqual(["win10_medium", "link", "friend", "mp_finish_20", "boss50", "title"]);
    expect(all.at(-1)).toMatchObject({ of: "parcel", kind: "egg", thing: { id: "reward.title.the-host", name: "The Host", kind: "title" } });
    expect(all[1]).toMatchObject({ of: "parcel", kind: "small", coins: 5_000, thing: null });
    // What can not be put on has nothing to press, and goes by itself.
    const bonus = (item: string) => laidReward({ ref: item, kind: "egg", coins: 0, item, why: { of: "crystalBack", team: "Night Owls", level: 30 } }, says).thing;
    expect([bonus("reward.entrance.grand")?.kind, bonus("reward.eye.crystal"), bonus("trophy.win-streak")?.kind]).toEqual(["entrance", null, "trophy"]);
  });
});
