"use client";

import { useState, type ReactNode } from "react";

import { dailyTexts } from "../../lib/daily/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Dialog } from "../Dialog";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { panelId, tabId, Tabs } from "../ui/Tabs";

const TABS_BASE = "daily";

const TAB_LABEL = { tasks: "dailyTabTasks", wheel: "dailyTabWheel", tree: "dailyTabTree" } as const;

/** One part of the window. */
export interface DailyTab {
  readonly id: keyof typeof TAB_LABEL;
  /** Something waits there: its tab has a dot while another one is open. */
  readonly waits: boolean;
  readonly body: ReactNode;
  /** The window's last line while this part is open. */
  readonly foot?: ReactNode;
}

/** What is opened first when several parts wait. */
const OPENING_ORDER: readonly DailyTab["id"][] = ["wheel", "tree", "tasks"];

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
  return (
    <svg viewBox="0 0 640 640" aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M224 64C241.7 64 256 78.3 256 96L256 128L384 128L384 96C384 78.3 398.3 64 416 64C433.7 64 448 78.3 448 96L448 128L480 128C515.3 128 544 156.7 544 192L544 480C544 515.3 515.3 544 480 544L160 544C124.7 544 96 515.3 96 480L96 192C96 156.7 124.7 128 160 128L192 128L192 96C192 78.3 206.3 64 224 64zM160 304L160 336C160 344.8 167.2 352 176 352L208 352C216.8 352 224 344.8 224 336L224 304C224 295.2 216.8 288 208 288L176 288C167.2 288 160 295.2 160 304zM288 304L288 336C288 344.8 295.2 352 304 352L336 352C344.8 352 352 344.8 352 336L352 304C352 295.2 344.8 288 336 288L304 288C295.2 288 288 295.2 288 304zM432 288C423.2 288 416 295.2 416 304L416 336C416 344.8 423.2 352 432 352L464 352C472.8 352 480 344.8 480 336L480 304C480 295.2 472.8 288 464 288L432 288zM160 432L160 464C160 472.8 167.2 480 176 480L208 480C216.8 480 224 472.8 224 464L224 432C224 423.2 216.8 416 208 416L176 416C167.2 416 160 423.2 160 432zM304 416C295.2 416 288 423.2 288 432L288 464C288 472.8 295.2 480 304 480L336 480C344.8 480 352 472.8 352 464L352 432C352 423.2 344.8 416 336 416L304 416zM416 432L416 464C416 472.8 423.2 480 432 480L464 480C472.8 480 480 472.8 480 464L480 432C480 423.2 472.8 416 464 416L432 416C423.2 416 416 423.2 416 432z" />
    </svg>
  );
}
