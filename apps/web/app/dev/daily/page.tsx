"use client";

import { DAILY_TASKS, spinCoins, WEEKLY_TASKS, type DailyRewards, type TreeView, type WheelStop, type WheelView } from "@domino-poker/shared";
import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";

import { DailyWindow, type DailyTab } from "../../../components/daily/DailyWindow";
import { TasksTab } from "../../../components/daily/TasksTab";
import { TreeFoot, TreeTab } from "../../../components/daily/TreeTab";
import { WheelFoot, WheelMoment, WheelTab } from "../../../components/daily/WheelTab";
import { bossArenaView } from "../../../lib/boss/bossArena";
import type { SpinReply } from "../../../lib/daily/rewardsApi";
import { isLate, spinsEndAt, type WheelPhase } from "../../../lib/daily/wheelView";
import { getAppStrings, isLocale, type Locale } from "../../../lib/i18n";
import { isThemeId } from "../../../lib/theme";
import type { TileChoice } from "../../../lib/tileLook";
import type { TreePhase } from "../../../lib/tree/treeView";

// The window of daily rewards at a moment of a day: `?tab=wheel`, `tree` or `tasks`. The wheel's `?state=new`, `ready`,
// `late` (yesterday's spins), `golden`, `done`, where the button makes a spin that the page itself invents; and
// `turning`, `respin`, `ring`, `paid`, `paidRing`, `failed`, which stand still. The tree's
// `?state=` is a key of `TREES`; its buttons do nothing. `?material=mat.walnut` and `?vault=` with
// 28 digits are the player's tiles, `?theme=rain` is a theme and `?lang=lv` a language.

type Asked = Partial<Record<"tab" | "state" | "material" | "vault" | "theme" | "lang", string>>;

const TODAY = "20261224";
const YESTERDAY = "20261223";
/** 00:20 UTC in the hour of grace, 11:37 UTC at any other time. */
const LATE_SECONDS = 23 * 3600 + 40 * 60;
const DAY_SECONDS = 12 * 3600 + 23 * 60;

const noop = (): void => undefined;
const silent = { play: noop };
const never = async (): Promise<null> => null;

type Day = Pick<WheelView, "earned" | "used" | "goldenDays"> & { readonly late?: true };

function viewOf({ earned, used, goldenDays, late }: Day): WheelView {
  const day = late ? YESTERDAY : TODAY;
  const goldenReady = goldenDays === 7 ? 1 : 0;
  return { day, earned, used, goldenDays, goldenReady, next: goldenReady ? "wheel:gold:1" : used < earned ? `wheel:${day}:${used + 1}` : null };
}

interface Moment {
  readonly day: Day;
  /** Without it the wheel can be played. */
  readonly phase?: WheelPhase;
}

const paid = (stops: readonly WheelStop[]): WheelPhase => ({ kind: "paid", spin: { ref: `wheel:${TODAY}:1`, stops, coins: spinCoins(stops) } });
const ONE_ONE: readonly WheelStop[] = [{ sector: 6 }];
const TOP_OF_RING: readonly WheelStop[] = [{ sector: 0 }, { ring: 0 }];
const AFTER_ONE: Day = { earned: 2, used: 1, goldenDays: 5 };

const MOMENTS = {
  new: { day: { earned: 0, used: 0, goldenDays: 0 } },
  ready: { day: { earned: 2, used: 0, goldenDays: 4 } },
  late: { day: { earned: 3, used: 1, goldenDays: 5, late: true } },
  golden: { day: { earned: 3, used: 1, goldenDays: 7 } },
  done: { day: { earned: 3, used: 3, goldenDays: 2 } },
  turning: { day: AFTER_ONE, phase: { kind: "turning" } },
  respin: { day: AFTER_ONE, phase: { kind: "respin" } },
  ring: { day: AFTER_ONE, phase: { kind: "ringOpens" } },
  paid: { day: AFTER_ONE, phase: paid(ONE_ONE) },
  paidRing: { day: AFTER_ONE, phase: paid(TOP_OF_RING) },
  failed: { day: { earned: 2, used: 0, goldenDays: 4 }, phase: { kind: "failed" } }
} as const satisfies Record<string, Moment>;

const momentOf = (state: string | undefined): Moment => MOMENTS[state !== undefined && Object.hasOwn(MOMENTS, state) ? (state as keyof typeof MOMENTS) : "ready"];

interface TreeMoment {
  readonly tree: TreeView;
  readonly coins: number;
  readonly phase?: TreePhase;
}

const DAYS = ["20261221", "20261223", TODAY] as const;
/** `waiting`: what each fruit is worth, the last one of today. */
const treeOf = (step: TreeView["step"], playedDays: number, waiting: readonly number[] = [], playedToday = waiting.length > 0): TreeView => ({
  step,
  playedDays,
  waiting: waiting.map((coins, nth) => ({ day: DAYS[DAYS.length - waiting.length + nth]!, coins })),
  playedToday
});

const TREES = {
  new: { tree: treeOf(0, 0), coins: 5_000 },
  plant: { tree: treeOf(0, 3), coins: 120_000 },
  askedPlant: { tree: treeOf(0, 3), coins: 120_000, phase: "asked" },
  seedling: { tree: treeOf(1, 9, [1_000, 1_000, 1_000]), coins: 312_000 },
  fruit: { tree: treeOf(2, 23, [3_000, 3_000, 3_000]), coins: 812_450 },
  asked: { tree: treeOf(2, 23, [3_000, 3_000, 3_000]), coins: 812_450, phase: "asked" },
  failed: { tree: treeOf(2, 23, [3_000, 3_000, 3_000]), coins: 812_450, phase: "failed" },
  none: { tree: treeOf(2, 23), coins: 812_450 },
  collected: { tree: treeOf(2, 23, [], true), coins: 821_450 },
  days: { tree: treeOf(3, 23, [3_000, 6_000]), coins: 112_450 },
  coins: { tree: treeOf(3, 61, [6_000]), coins: 812_450 },
  crown: { tree: treeOf(4, 61, [10_000, 10_000, 10_000]), coins: 1_204_000 },
  full: { tree: treeOf(5, 214, [15_000, 15_000, 15_000]), coins: 3_480_900 },
  fullCollected: { tree: treeOf(5, 214, [], true), coins: 3_480_900 }
} as const satisfies Record<string, TreeMoment>;

const treeMomentOf = (state: string | undefined): TreeMoment => TREES[state !== undefined && Object.hasOwn(TREES, state) ? (state as keyof typeof TREES) : "fruit"];

/** The day after a spin: a golden one is none of the day's three. */
const afterSpin = (day: Day): Day => (day.goldenDays === 7 ? { ...day, goldenDays: 0 } : { ...day, used: (day.used + 1) as Day["used"] });

function Tasks({ locale }: { readonly locale: Locale }) {
  const weekly = {
    serverWeek: "20261221",
    secondsUntilReset: 0,
    anyClaimable: false,
    tasks: WEEKLY_TASKS.map((task) => ({ ...task, hasPlayButton: false, progress: 1, claimed: false, claimable: false }))
  };
  const daily = {
    serverDay: TODAY,
    secondsUntilReset: 0,
    anyClaimable: true,
    tasks: DAILY_TASKS.map((task) => ({ ...task, progress: task.order === 1 ? 1 : 0, claimed: false, unlocked: task.order <= 2, claimable: task.order === 1 }))
  };
  return (
    <TasksTab
      audio={silent}
      labels={getAppStrings(locale)}
      locale={locale}
      state={daily}
      claim={never}
      weeklyState={weekly}
      weeklyClaim={never}
      resetAt={null}
      weeklyResetAt={null}
      bosses={bossArenaView("account", weekly)}
      onOpenArena={noop}
      onBalanceChange={noop}
    />
  );
}

function Window({ moment, treeMoment, tab, look, locale }: { readonly moment: Moment; readonly treeMoment: TreeMoment; readonly tab: DailyTab["id"]; readonly look: TileChoice; readonly locale: Locale }) {
  const [day, setDay] = useState(moment.day);
  const [resetAt] = useState(() => Date.now() + (moment.day.late ? LATE_SECONDS : DAY_SECONDS) * 1000);
  const { tree, coins, phase } = treeMoment;
  const wheel = viewOf(day);
  const rewards: DailyRewards = { serverDay: TODAY, secondsUntilReset: 0, wheel };

  const spin = async (ref: string): Promise<SpinReply> => {
    const stops: readonly WheelStop[] = wheel.goldenReady ? [{ ring: 4 }] : ONE_ONE;
    const next = afterSpin(day);
    setDay(next);
    return { kind: "spun", answer: { spin: { ref, stops, coins: spinCoins(stops) }, balance: 0, wheel: viewOf(next) } };
  };

  const shown = { locale, wheel, look };
  const body = moment.phase ? <WheelMoment {...shown} phase={moment.phase} asking={false} onPress={noop} /> : <WheelTab {...shown} audio={silent} spin={spin} onPlay={noop} onBalanceChange={() => noop} />;
  return (
    <DailyWindow
      audio={silent}
      labels={getAppStrings(locale)}
      locale={locale}
      tabs={[
        { id: "tasks", waits: true, body: <Tasks locale={locale} /> },
        { id: "wheel", waits: wheel.next !== null, body, foot: <WheelFoot locale={locale} late={isLate(rewards)} endsAt={spinsEndAt(rewards, resetAt)} /> },
        {
          id: "tree",
          waits: tree.waiting.length > 0,
          body: <TreeTab locale={locale} tree={tree} balance={coins} phase={phase} onPress={noop} />,
          foot: <TreeFoot locale={locale} resetAt={resetAt} />
        }
      ]}
      startAt={tab}
      onClose={noop}
    />
  );
}

function Rewards({ asked: { tab, state, material, vault, theme, lang = "en" } }: { readonly asked: Asked }) {
  // The clock counts from now, so the window comes once there is a browser.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  return (
    <div data-theme={isThemeId(theme) ? theme : undefined}>
      <main className="lobbyShell">
        {open ? <Window key={state} moment={momentOf(state)} treeMoment={treeMomentOf(state)} tab={tab === "tasks" || tab === "tree" ? tab : "wheel"} look={{ material, vault }} locale={isLocale(lang) ? lang : "en"} /> : null}
      </main>
    </div>
  );
}

export default function DailyPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  return <Rewards asked={use(searchParams)} />;
}
