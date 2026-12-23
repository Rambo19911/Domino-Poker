"use client";

import type { update } from "@domino-poker/shared";
import { useEffect, useRef, useState } from "react";

import type { AppStrings, Locale } from "../lib/i18n";
import { formatInstant } from "../lib/text/format";
import { boldParts, tellsPlayers, type NewsList, type ShownNote } from "../lib/update/news";
import { updateTexts, type UpdateTexts } from "../lib/update/texts";
import { useNewsList, useVersionNote } from "../lib/update/useNewsList";
import type { AudioSettings } from "../lib/useAudioSettings";
import { TitledDialog } from "./TitledDialog";
import { Button } from "./ui/Button";
import { MovingIcon } from "./ui/MovingIcon";

/** What each version brought, newest first, in the player's language: a row for each, which opens to its notes. */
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
  const { list, ask } = useNewsList();
  const newest = list.releases[0]?.version;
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
      {list.releases.map((release) => (
        <Version key={release.version} release={release} startsOpen={release.version === newest} audio={audio} locale={locale} t={t} />
      ))}
      <p className={list.releases.length === 0 ? "whatsNewState" : "srOnly"} role="status">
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
  return list.releases.length === 0 ? t("newsEmpty") : "";
}

/** The way to the next page, or to the one that did not come. */
function More({ list, t, onAsk }: { readonly list: NewsList; readonly t: UpdateTexts; readonly onAsk: () => void }) {
  const failed = list.status === "failed";
  if (!failed && !list.hasMore) return null;
  return (
    <div className="whatsNewMore">
      {failed && list.releases.length > 0 ? <p aria-hidden="true">{t("newsFailed")}</p> : null}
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

/** A version's row, and under it, while it is open, its notes. They are asked for as it is first opened. */
function Version({ release: { version, appliedAt, hourKnown }, startsOpen, audio, locale, t }: {
  readonly release: update.ListedRelease;
  readonly startsOpen: boolean;
  readonly audio: Pick<AudioSettings, "play">;
  readonly locale: Locale;
  readonly t: UpdateTexts;
}) {
  const [open, setOpen] = useState(startsOpen);
  const { note, retry } = useVersionNote(locale, version, open);
  const row = useRef<HTMLButtonElement>(null);
  const id = `whats-new-${version}`;
  return (
    <article className="whatsNewVersion" aria-labelledby={id}>
      <h3>
        <button
          ref={row}
          id={id}
          type="button"
          className="whatsNewRow"
          aria-expanded={open}
          onClick={() => {
            audio.play("uiClick");
            setOpen(!open);
          }}
        >
          <strong>{version}</strong>
          <time dateTime={new Date(appliedAt).toISOString()}>{formatInstant(locale, appliedAt, hourKnown ? "dateTime" : "date")}</time>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </h3>
      {open ? <div className="whatsNewNotes">{content()}</div> : null}
    </article>
  );

  function content() {
    if (note === null) return <p role="status">{t("newsLoading")}</p>;
    if (note !== "failed") return <Notes note={note} t={t} />;
    return (
      <>
        <p role="alert">{t("newsFailed")}</p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            audio.play("uiClick");
            // The button goes as the notes are asked for again.
            row.current?.focus({ preventScroll: true });
            retry();
          }}
        >
          {t("retry")}
        </Button>
      </>
    );
  }
}

function Notes({ note, t }: { readonly note: ShownNote; readonly t: UpdateTexts }) {
  return (
    <>
      {note.appliedWith === null ? null : <p className="whatsNewWith">{t("cameWith", { version: note.appliedWith })}</p>}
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
    </>
  );
}

function NoteText({ text }: { readonly text: string }) {
  return boldParts(text).map((part, index) => (part.bold ? <strong key={index}>{part.text}</strong> : part.text));
}

/** Another icon is another pair of files. */
export function WhatsNewIcon() {
  return <MovingIcon name="whatsNewIcon" still="/assets/icons/whats-new.svg" moving="/assets/icons/whats-new_animated.svg" />;
}
