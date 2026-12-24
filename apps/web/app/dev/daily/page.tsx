"use client";

import { DAILY_TASKS, spinCoins, WEEKLY_TASKS, type DailyRewards, type WheelStop, type WheelView } from "@domino-poker/shared";
import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";

import { DailyWindow, type DailyTab } from "../../../components/daily/DailyWindow";
import { TasksTab } from "../../../components/daily/TasksTab";
import { WheelFoot, WheelMoment, WheelTab } from "../../../components/daily/WheelTab";
import { bossArenaView } from "../../../lib/boss/bossArena";
import type { SpinReply } from "../../../lib/daily/rewardsApi";
import { isLate, spinsEndAt, type WheelPhase } from "../../../lib/daily/wheelView";
import { getAppStrings, isLocale, type Locale } from "../../../lib/i18n";
import { isThemeId } from "../../../lib/theme";
import type { TileChoice } from "../../../lib/tileLook";

// The window of daily rewards with the wheel, at a moment of a day: `?tab=wheel` (or tasks) and `?state=new`, `ready`,
// `late` (yesterday's spins), `golden`, `done`, where the button makes a spin that the page itself invents; and
// `turning`, `respin`, `ring`, `paid`, `paidRing`, `failed`, which stand still. `?material=mat.walnut` and `?vault=` with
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

function Window({ moment, tab, look, locale }: { readonly moment: Moment; readonly tab: DailyTab["id"]; readonly look: TileChoice; readonly locale: Locale }) {
  const [day, setDay] = useState(moment.day);
  const [resetAt] = useState(() => Date.now() + (moment.day.late ? LATE_SECONDS : DAY_SECONDS) * 1000);
  const wheel = viewOf(day);
  const rewards: DailyRewards = { serverDay: TODAY, secondsUntilReset: 0, wheel };

  const spin = async (ref: string): Promise<SpinReply> => {
    const stops: readonly WheelStop[] = wheel.goldenReady ? [{ ring: 4 }] : ONE_ONE;
    const next = afterSpin(day);
    setDay(next);
    return { kind: "spun", answer: { spin: { ref, stops, coins: spinCoins(stops) }, balance: 0, wheel: viewOf(next) } };
  };

  const shown = { locale, wheel, look };
  const body = moment.phase ? <WheelMoment {...shown} phase={moment.phase} asking={false} onPress={noop} /> : <WheelTab {...shown} audio={silent} spin={spin} onPlay={noop} onBalanceChange={noop} />;
  return (
    <DailyWindow
      audio={silent}
      labels={getAppStrings(locale)}
      locale={locale}
      tabs={[
        { id: "tasks", waits: true, body: <Tasks locale={locale} /> },
        { id: "wheel", waits: wheel.next !== null, body, foot: <WheelFoot locale={locale} late={isLate(rewards)} endsAt={spinsEndAt(rewards, resetAt)} /> }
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
        {open ? <Window key={state} moment={momentOf(state)} tab={tab === "tasks" ? "tasks" : "wheel"} look={{ material, vault }} locale={isLocale(lang) ? lang : "en"} /> : null}
      </main>
    </div>
  );
}

export default function DailyPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  return <Rewards asked={use(searchParams)} />;
}
