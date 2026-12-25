"use client";

import { Fragment, useState, useSyncExternalStore, type ReactNode } from "react";

import { ARENA_EMBLEM_SRC } from "../../lib/boss/bossArt";
import { isBossTask, type BossArenaView } from "../../lib/boss/bossArena";
import { cupTexts } from "../../lib/cup/texts";
import type { DailyClaimView, DailyDifficulty, DailyTasksView } from "../../lib/daily/dailyApi";
import type { PlaceName } from "../../lib/decor/places";
import type { AppStrings, Locale } from "../../lib/i18n";
import { shopTexts } from "../../lib/store/texts";
import { numberFor } from "../../lib/text/numberFor";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { useRewardClaim } from "../../lib/weekly/useRewardClaim";
import type { WeeklyClaimView, WeeklyTasksView, WeeklyTaskView } from "../../lib/weekly/weeklyApi";
import { clockText, Countdown } from "../Countdown";
import { Decor } from "../decor/Decor";
import { Button } from "../ui/Button";

/** The pictures of the tasks, in `public/assets/daily`; the tasks themselves are the server's. */
const TASK_ART: Readonly<Record<string, string>> = {
  win10_medium: "win_medium",
  win20_hard: "win_hard",
  win30_epic: "win_epic_30",
  win50_epic: "win_epic_50",
  mp_finish_20: "Play-and-finish-20-multiplayer-games",
  sp_epic50_x2: "Win-twice-50-round-game-on-Epic"
};

const DIFFICULTY_LABEL = {
  medium: "difficultyMedium",
  hard: "difficultyHard",
  epic: "difficultyEpic"
} as const satisfies Record<DailyDifficulty, keyof AppStrings>;

type ListId = "daily" | "weekly";

/** A task of either list, as its card shows it. */
interface TaskRow {
  readonly id: string;
  readonly art: string;
  readonly goal: string;
  readonly progress: number;
  readonly threshold: number;
  readonly rewardCoins: number;
  readonly status: "claimed" | "claimable" | "open" | "locked";
}

interface TaskList {
  readonly id: ListId;
  readonly name: string;
  readonly note: string;
  readonly help: { readonly label: string; readonly lines: readonly string[] };
  readonly rows: readonly TaskRow[];
  /** When the list begins anew, by the device's clock; null until the tasks have come. */
  readonly endsAt: number | null;
  readonly onClaim: (taskId: string) => void;
}

interface TasksTabProps {
  readonly audio: Pick<AudioSettings, "play">;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly state: DailyTasksView | null;
  readonly claim: (taskId: string) => Promise<DailyClaimView | null>;
  readonly weeklyState: WeeklyTasksView | null;
  /** When each list begins anew, by the device's clock; null until its tasks have come. */
  readonly resetAt: number | null;
  readonly weeklyResetAt: number | null;
  readonly weeklyClaim: (taskId: string) => Promise<WeeklyClaimView | null>;
  /** The boss challenges: played and paid in the Boss Arena, where the last row of the weekly list leads. */
  readonly bosses: BossArenaView;
  readonly onOpenArena: () => void;
  readonly onBalanceChange: (balance: number) => void;
}

/** The daily and the weekly tasks: side by side, or one of them and a switch where there is no room for both. */
export function TasksTab({ audio, labels: t, locale, state, claim, weeklyState, weeklyClaim, resetAt, weeklyResetAt, bosses, onOpenArena, onBalanceChange }: TasksTabProps) {
  const [shown, setShown] = useState<ListId>("daily");
  const narrow = useNarrow();
  const { claiming, failed, forget, run } = useRewardClaim(audio, onBalanceChange);
  const [lastSent, setLastSent] = useState<string | null>(null);
  /** `run` drops a press while another claim is on its way, so the task is noted only when its claim is sent. */
  const collect = (id: string, send: TasksTabProps["claim"] | TasksTabProps["weeklyClaim"]): void =>
    void run(id, (taskId) => {
      setLastSent(taskId);
      return send(taskId);
    });

  const daily: TaskList = {
    id: "daily",
    name: t.dailyTab,
    note: t.dailyTasksSubtitle,
    help: { label: t.dailyInfoLabel, lines: [t.dailyInfoConditions, t.dailyInfoDifficulty, t.dailyInfoSpOnly] },
    rows: dailyRows(t, state),
    endsAt: resetAt,
    onClaim: (id) => collect(id, claim)
  };
  const weekly: TaskList = {
    id: "weekly",
    name: t.weeklyTab,
    note: t.weeklyTasksSubtitle,
    help: { label: t.weeklyInfoLabel, lines: [t.weeklyInfoConditions, t.weeklyInfoReset] },
    rows: weeklyRows(t, weeklyState),
    endsAt: weeklyResetAt,
    onClaim: (id) => collect(id, weeklyClaim)
  };

  const select = (next: ListId): void => {
    if (next === shown) return;
    audio.play("uiClick");
    forget();
    setShown(next);
  };

  const isKnown = state !== null && weeklyState !== null;
  const draw = (list: TaskList, head: ReactNode): ReactNode => (
    <section className="dailyTasks" aria-label={list.name}>
      <div>
        <div className="dailyTasksHead">
          {head}
          <Help key={list.id} id={`${list.id}-info-tip`} {...list.help} onPress={() => audio.play("uiClick")} />
        </div>
        <p className="dailyTasksNote">{list.note}</p>
        <div className="dailyList">
          {list.rows.map((row) => (
            <Fragment key={row.id}>
              <TaskCard labels={t} row={row} loading={claiming === row.id} onClaim={() => list.onClaim(row.id)} />
              {failed && lastSent === row.id ? <ClaimError text={t.dailyClaimError} /> : null}
            </Fragment>
          ))}
          {list.id === "weekly" && weeklyState !== null ? <ArenaRow locale={locale} waits={bosses.claimable} onOpen={onOpenArena} /> : null}
        </div>
        {list.endsAt === null ? null : <ResetLine key={list.id} text={t.dailyResetIn} locale={locale} endsAt={list.endsAt} />}
      </div>
      {list.id === "weekly" && isKnown ? <Coins place="dailyCoinsAside" /> : null}
    </section>
  );

  return (
    <div className="tasksPane">
      {narrow
        ? draw(shown === "daily" ? daily : weekly, <ListSwitch label={t.tasks} lists={[daily, weekly]} shown={shown} onSelect={select} />)
        : [daily, weekly].map((list) => <Fragment key={list.id}>{draw(list, <h3>{list.name}</h3>)}</Fragment>)}
      {isKnown ? (
        <>
          <Coins place="dailyCoins" />
          <Decor place="dailyTasks" full={false} />
        </>
      ) : null}
    </div>
  );
}

/** In what the lists leave empty. `lib/decor/places.ts` knows which of its places a window has. */
function Coins({ place }: { readonly place: PlaceName }) {
  return (
    <div className="tasksRest">
      <Decor place={place} full={false} />
    </div>
  );
}

function dailyRows(t: AppStrings, state: DailyTasksView | null): readonly TaskRow[] {
  return (state?.tasks ?? []).map((task) => ({
    id: task.id,
    art: TASK_ART[task.id] ?? "win_medium",
    goal: t.dailyGoal.replace("{count}", String(task.requiredRounds)).replace("{difficulty}", t[DIFFICULTY_LABEL[task.difficulty]]),
    progress: task.progress,
    threshold: 1,
    rewardCoins: task.rewardCoins,
    status: statusOf(task, task.unlocked)
  }));
}

function weeklyRows(t: AppStrings, state: WeeklyTasksView | null): readonly TaskRow[] {
  return (state?.tasks ?? [])
    .filter((task) => !isBossTask(task))
    .map((task) => ({
      id: task.id,
      art: TASK_ART[task.id] ?? "win_epic_50",
      goal: weeklyGoal(t, task),
      progress: task.progress,
      threshold: task.threshold,
      rewardCoins: task.rewardCoins,
      status: statusOf(task, true)
    }));
}

function weeklyGoal(t: AppStrings, task: WeeklyTaskView): string {
  if (task.kind === "mp_finish") return t.weeklyGoalMp.replace("{count}", String(task.threshold));
  return t.weeklyGoalWinEpic.replace("{count}", String(task.threshold)).replace("{rounds}", String(task.exactRounds ?? 0));
}

function statusOf(task: { readonly claimed: boolean; readonly claimable: boolean }, unlocked: boolean): TaskRow["status"] {
  if (task.claimed) return "claimed";
  if (task.claimable) return "claimable";
  return unlocked ? "open" : "locked";
}

function TaskCard({ labels: t, row, loading, onClaim }: { readonly labels: AppStrings; readonly row: TaskRow; readonly loading: boolean; readonly onClaim: () => void }) {
  const done = `${row.progress}/${row.threshold}`;
  const percent = Math.min(100, (row.progress / row.threshold) * 100);
  return (
    <div className="dailyCard" data-status={row.status}>
      <img className="dailyCardArt" src={`/assets/daily/${row.art}.png`} alt="" aria-hidden="true" />
      <div className="dailyCardBody">
        <h3 className="dailyCardTitle">{row.goal}</h3>
        <div className="dailyProgress" aria-label={done}>
          <div className="dailyProgressTrack">
            <span className="dailyProgressFill" style={{ width: `${percent}%` }} />
          </div>
          <span className="dailyProgressText">{done}</span>
        </div>
        <div className="dailyReward">
          <img className="dailyCoin" src="/assets/coins/spinRight-32.gif" alt="" aria-hidden="true" />
          <span>{numberFor(t, row.rewardCoins)}</span>
        </div>
      </div>
      <div className="dailyCardAction">
        {row.status === "claimable" ? (
          <Button variant="primary" size="sm" loading={loading} onClick={onClaim}>
            {t.dailyClaim}
          </Button>
        ) : (
          <Badge labels={t} status={row.status} done={done} />
        )}
      </div>
    </div>
  );
}

const intoView = (line: HTMLElement | null): void => line?.scrollIntoView({ block: "nearest" });

/** Under the card whose reward did not come. In a low window that can be below its edge, and no scrollbar would tell. */
function ClaimError({ text }: { readonly text: string }) {
  return (
    <p ref={intoView} className="dailyError" role="alert">
      {text}
    </p>
  );
}

function Badge({ labels: t, status, done }: { readonly labels: AppStrings; readonly status: TaskRow["status"]; readonly done: string }) {
  if (status === "claimed") return <span className="dailyBadge dailyBadgeClaimed">{t.dailyClaimed}</span>;
  if (status === "locked") return <span className="dailyBadge dailyBadgeLocked">{t.dailyLocked}</span>;
  return <span className="dailyBadge">{done}</span>;
}

/** Where the boss challenges are: the last row of the weekly list, marked while a reward waits in the arena. */
function ArenaRow({ locale, waits, onOpen }: { readonly locale: Locale; readonly waits: boolean; readonly onOpen: () => void }) {
  const text = shopTexts(locale);
  return (
    <div className="dailyCard" data-status={waits ? "claimable" : "open"}>
      <img className="dailyCardArt" src={ARENA_EMBLEM_SRC} alt="" aria-hidden="true" />
      <div className="dailyCardBody">
        <h3 className="dailyCardTitle dailyCardLine">{text("arenaMoved")}</h3>
      </div>
      <div className="dailyCardAction">
        <Button variant="secondary" size="sm" onClick={onOpen}>
          {text("arenaOpen")}
        </Button>
      </div>
    </div>
  );
}

function ListSwitch({
  label,
  lists,
  shown,
  onSelect
}: {
  readonly label: string;
  readonly lists: readonly TaskList[];
  readonly shown: ListId;
  readonly onSelect: (id: ListId) => void;
}) {
  return (
    <div className="settingsTabs dailyTabs" role="group" aria-label={label}>
      {lists.map(({ id, name }) => (
        <button key={id} className="settingsTab" type="button" aria-pressed={id === shown} onClick={() => onSelect(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** The "?" beside a list's name. What it says opens only by a press: a window gives its first button the focus. */
function Help({ id, label, lines, onPress }: { readonly id: string; readonly label: string; readonly lines: readonly string[]; readonly onPress: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="dailyInfoButton"
        type="button"
        aria-label={label}
        aria-controls={id}
        aria-expanded={open}
        onClick={() => {
          onPress();
          setOpen(!open);
        }}
      >
        ?
      </button>
      <span className="dailyTooltip glass" role="note" id={id} data-open={open} aria-hidden={!open}>
        {lines.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </span>
    </>
  );
}

const deviceClock = (): number => Date.now();

function ResetLine({ text, locale, endsAt }: { readonly text: string; readonly locale: Locale; readonly endsAt: number }) {
  const days = cupTexts(locale);
  return (
    <p className="dailyReset">
      <Countdown until={endsAt} now={deviceClock}>
        {(parts) => text.replace("{time}", clockText(parts, (count) => days("daysShort", { days: count })))}
      </Countdown>
    </p>
  );
}

/** Up to this width `daily.css` draws the window for a phone. */
const NARROW = "(max-width: 900px)";

function subscribe(changed: () => void): () => void {
  const media = window.matchMedia(NARROW);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches, () => false);
}
