"use client";

import { useState, type ReactNode } from "react";

import { dailyTexts } from "../../lib/daily/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Dialog } from "../Dialog";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { ReliefIcon } from "../ui/ReliefIcon";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { Presence } from "../usePresence";

const TABS_BASE = "daily";

const TAB_LABEL = { tasks: "dailyTabTasks", wheel: "dailyTabWheel", tree: "dailyTabTree", puzzles: "dailyTabPuzzles" } as const;

/** One part of the window. */
export interface DailyTab {
  readonly id: keyof typeof TAB_LABEL;
  /** Something waits there: its tab has a dot while another one is open. */
  readonly waits: boolean;
  readonly body: ReactNode;
  /** The window's last line while this part is open. */
  readonly foot?: ReactNode;
  /** A window over this one. */
  readonly over?: ReactNode;
}

/** What is opened first when several parts wait. The puzzles wait every day: what a game has earned comes before them. */
const OPENING_ORDER: readonly DailyTab["id"][] = ["wheel", "tree", "tasks", "puzzles"];

const firstThatWaits = (tabs: readonly DailyTab[]): DailyTab["id"] | undefined => OPENING_ORDER.find((id) => tabs.some((tab) => tab.id === id && tab.waits));

/** The window of daily rewards: one visit a day, one window. A part that stands alone needs no row of tabs. */
export function DailyWindow({
  audio,
  labels,
  locale,
  tabs,
  startAt = firstThatWaits(tabs) ?? tabs[0].id,
  onClose
}: {
  readonly audio: Pick<AudioSettings, "play">;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly tabs: readonly [DailyTab, ...DailyTab[]];
  /** The part that is open at first; without it the first that waits, or else the first of the row. */
  readonly startAt?: DailyTab["id"];
  readonly onClose: () => void;
}) {
  const [openId, setOpenId] = useState(startAt);
  const open = tabs.find(({ id }) => id === openId) ?? tabs[0];
  const t = dailyTexts(locale);
  const alone = tabs.length === 1;

  const close = (): void => {
    audio.play("uiClick");
    onClose();
  };

  return (
    <>
      <Dialog ariaLabelledBy="daily-title" className="alertDialog dailyWindow" onEscape={close}>
        <div className="dialogScroll">
          <div className="settingsHeader">
            <h2 id="daily-title">
              <DailyTasksIcon /> {t("dailyTitle")}
            </h2>
            {alone ? null : (
              <TabRow
                locale={locale}
                tabs={tabs}
                open={open}
                onSelect={(id) => {
                  audio.play("uiClick");
                  setOpenId(id);
                }}
              />
            )}
            <IconButton className="settingsCloseButton" label={labels.close} onClick={close}>
              <CloseIcon />
            </IconButton>
          </div>

          <div className="dailyPane" {...(alone ? {} : { id: panelId(TABS_BASE, open.id), role: "tabpanel", "aria-labelledby": tabId(TABS_BASE, open.id) })}>
            {open.body}
          </div>
          {open.foot === undefined ? null : <p className="dailyFoot">{open.foot}</p>}
        </div>
      </Dialog>
      <Presence open={Boolean(open.over)}>{open.over}</Presence>
    </>
  );
}

/** The dots of the tabs are drawn by `daily.css`; to a screen reader the row's name tells of them. */
function TabRow({
  locale,
  tabs,
  open,
  onSelect
}: {
  readonly locale: Locale;
  readonly tabs: readonly DailyTab[];
  readonly open: DailyTab;
  readonly onSelect: (id: DailyTab["id"]) => void;
}) {
  const t = dailyTexts(locale);
  const waiting = tabs.filter((tab) => tab.waits && tab.id !== open.id).map(({ id }) => id);
  const told = waiting.map((id) => `${t(TAB_LABEL[id])}: ${t("dailyWaits")}`);
  return (
    <div className="dailyWindowTabs" data-waits={waiting.join(" ")}>
      <Tabs
        base={TABS_BASE}
        label={[t("dailyTabs"), ...told].join(". ")}
        tabs={tabs.map(({ id }) => ({ id, label: t(TAB_LABEL[id]) }))}
        selected={open.id}
        onSelect={onSelect}
      />
    </div>
  );
}

/** The calendar, of the window and of the lobby's button that opens it. */
export function DailyTasksIcon() {
  return <ReliefIcon name="calendar" />;
}
