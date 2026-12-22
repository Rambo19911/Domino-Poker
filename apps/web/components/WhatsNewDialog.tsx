"use client";

import { useEffect, useRef } from "react";

import type { AppStrings, Locale } from "../lib/i18n";
import { formatInstant } from "../lib/text/format";
import { boldParts, tellsPlayers, type ListedNote, type NewsList } from "../lib/update/news";
import { updateTexts, type UpdateTexts } from "../lib/update/texts";
import { useNewsList } from "../lib/update/useNewsList";
import type { AudioSettings } from "../lib/useAudioSettings";
import { TitledDialog } from "./TitledDialog";
import { Button } from "./ui/Button";
import { MovingIcon } from "./ui/MovingIcon";

/** What each version brought, newest first, in the player's language. */
export function WhatsNewDialog({
  audio,
  labels,
  locale,
  version,
  onShown,
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** The version that is played now. */
  readonly version: string;
  /** The list is on the screen, from this version down. */
  readonly onShown: (newest: string) => void;
  readonly onClose: () => void;
}) {
  const t = updateTexts(locale);
  // The way in may be gone by the time the dialog closes (the bar's button, the settings):
  // the focus goes to the button that is always there.
  useEffect(() => () => document.querySelector<HTMLElement>(".lobbyNewsButton")?.focus({ preventScroll: true }), []);
  return (
    <TitledDialog
      audio={audio}
      labels={labels}
      titleId="whats-new-title"
      icon={<WhatsNewIcon />}
      title={t("whatsNew")}
      description={t("currentVersion", { version })}
      className="whatsNewDialog"
      onClose={onClose}
    >
      {/* Another language is another list. */}
      <News key={locale} audio={audio} locale={locale} t={t} onShown={onShown} />
    </TitledDialog>
  );
}

function News({ audio, locale, t, onShown }: { readonly audio: AudioSettings; readonly locale: Locale; readonly t: UpdateTexts; readonly onShown: (newest: string) => void }) {
  const { list, ask } = useNewsList(locale);
  const newest = list.notes[0]?.version;
  useEffect(() => {
    if (newest !== undefined) onShown(newest);
  }, [newest, onShown]);

  // The button that was pressed may be gone with the answer: the keyboard stays in the list.
  const room = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (document.activeElement === document.body) room.current?.focus({ preventScroll: true });
  }, [list]);

  return (
    <div ref={room} className="whatsNewList" role="region" aria-label={t("whatsNew")} tabIndex={0}>
      {list.notes.map((note) => (
        <Version key={note.version} note={note} locale={locale} t={t} />
      ))}
      <p className={list.notes.length === 0 ? "whatsNewState" : "srOnly"} role="status">
        {stateText(list, t)}
      </p>
      <More
        list={list}
        t={t}
        onAsk={() => {
          audio.play("uiClick");
          ask();
        }}
      />
    </div>
  );
}

/** What is said of the list itself; nothing when it speaks for itself. */
function stateText(list: NewsList, t: UpdateTexts): string {
  if (list.status === "loading") return t("newsLoading");
  if (list.status === "failed") return t("newsFailed");
  return list.notes.length === 0 ? t("newsEmpty") : "";
}

/** The way to the next page, or to the one that did not come. */
function More({ list, t, onAsk }: { readonly list: NewsList; readonly t: UpdateTexts; readonly onAsk: () => void }) {
  const failed = list.status === "failed";
  if (!failed && !list.hasMore) return null;
  return (
    <div className="whatsNewMore">
      {failed && list.notes.length > 0 ? <p aria-hidden="true">{t("newsFailed")}</p> : null}
      {/* Never disabled: a disabled button would lose the focus. What it says tells that it works. */}
      <Button variant="secondary" size="sm" onClick={onAsk}>
        {moreLabel(list, t)}
      </Button>
    </div>
  );
}

function moreLabel(list: NewsList, t: UpdateTexts): string {
  return t(({ loading: "newsLoading", failed: "retry", ready: "showOlder" } as const)[list.status]);
}

const SECTIONS = [
  { key: "new", title: "sectionNew" },
  { key: "fixes", title: "sectionFixes" },
  { key: "changes", title: "sectionChanges" }
] as const;

function Version({ note, locale, t }: { readonly note: ListedNote; readonly locale: Locale; readonly t: UpdateTexts }) {
  return (
    <article className="whatsNewVersion" aria-labelledby={`whats-new-${note.version}`}>
      <header>
        <h3 id={`whats-new-${note.version}`}>{note.version}</h3>
        <time dateTime={new Date(note.appliedAt).toISOString()}>{formatInstant(locale, note.appliedAt, "date")}</time>
        {note.appliedWith === null ? null : <span className="whatsNewWith">{t("cameWith", { version: note.appliedWith })}</span>}
      </header>
      {tellsPlayers(note.sections) ? null : <p>{t("smallThings")}</p>}
      {SECTIONS.filter(({ key }) => note.sections[key].length > 0).map(({ key, title }) => (
        <section key={key} data-section={key}>
          <h4>{t(title)}</h4>
          <ul lang={note.lang}>
            {note.sections[key].map((entry, index) => (
              <li key={index}>
                <NoteText text={entry} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}

function NoteText({ text }: { readonly text: string }) {
  return boldParts(text).map((part, index) => (part.bold ? <strong key={index}>{part.text}</strong> : part.text));
}

/** Another icon is another pair of files. */
export function WhatsNewIcon() {
  return <MovingIcon name="whatsNewIcon" still="/assets/icons/whats-new.svg" moving="/assets/icons/whats-new_animated.svg" />;
}
