"use client";

import { getStoreItem, type MatchReview } from "@domino-poker/shared";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";

import { isLocale, type AppStrings } from "../../lib/i18n";
import { EXAMPLE_WORST, exampleReview } from "../../lib/review/exampleReview";
import { openReview, type OpenedReview, type ReviewSource, type ReviewViewer } from "../../lib/review/openReview";
import { whenPlayed, type PlayedGame } from "../../lib/review/playedGame";
import { summarize } from "../../lib/review/reviewedMove";
import type { ReviewProgress } from "../../lib/review/reviewRun";
import { useReviewRun, type UseReviewRun } from "../../lib/review/useReviewRun";
import { SITE_NAME } from "../../lib/site";
import { artPath } from "../../lib/store/shopArt";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Mistakes } from "./Mistakes";

const ANALYST = getStoreItem("bot.sage.4")!;
/** How often a screen reader is told how far the analysis is. */
const TELL_EVERY_MS = 5_000;

interface ReviewWindowProps extends ReviewViewer {
  readonly source: ReviewSource;
  readonly played: PlayedGame | undefined;
  readonly labels: AppStrings;
  /** Has to stay the same function while the window is open. */
  readonly onClose: () => void;
}

/**
 * The review of one finished game, over the window it was opened from. That window is a `Dialog` too, and
 * would answer the same keys: it leaves them to a `<dialog>` of the browser's own, which is all this layer
 * is for. What is seen is the `Dialog` in it.
 */
export function ReviewWindow({ source, played, owned, getToken, labels, onClose }: ReviewWindowProps) {
  const layer = useRef<HTMLDialogElement>(null);
  const title = useId();
  const text = shopTexts(isLocale(labels.localeCode) ? labels.localeCode : "en");
  const { opened, again } = useOpened(source, { owned, getToken });

  useLayoutEffect(() => {
    const opened = layer.current!;
    opened.showModal();
    // Closed before it is taken away: only then the focus goes back to where it was.
    return () => opened.close();
  }, []);

  const cancel = (event: SyntheticEvent): void => {
    event.preventDefault();
    onClose();
  };
  return (
    <dialog ref={layer} className="reviewLayer" role="presentation" onCancel={cancel}>
      <Dialog ariaLabelledBy={title} className="alertDialog reviewDialog" onEscape={onClose}>
        <header className="reviewHead">
          <div>
            <h2 id={title}>{text("reviewTitle")}</h2>
            <p className="reviewGame">
              <b>{SITE_NAME}</b>
              {gameFacts({ source, played, opened, labels, text }).map((fact) => (
                <Fragment key={fact}>
                  {" · "}
                  <span>{fact}</span>
                </Fragment>
              ))}
            </p>
          </div>
          <IconButton label={labels.close} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        <Opened opened={opened} onAgain={again} labels={labels} text={text} onClose={onClose} />
      </Dialog>
    </dialog>
  );
}

/** Which of all the player's games it is, as far as it is known. The example is none of them. */
function gameFacts({ source, played, opened, labels, text }: Pick<ReviewWindowProps, "source" | "played" | "labels"> & { readonly opened: OpenedReview | null; readonly text: ShopTexts }): readonly string[] {
  if (opened === null || opened.kind === "example") return [];
  const locale = isLocale(labels.localeCode) ? labels.localeCode : "en";
  return [
    source.from === "server" ? labels.modeMultiplayer : text("reviewAgainst"),
    ...(played?.isLast === true ? [text("reviewLast")] : []),
    ...(played === undefined ? [] : [whenPlayed(played.finishedAt, locale, text)]),
    ...(opened.kind === "game" ? [`${labels.roundCount}: ${opened.review.rounds}`] : []),
    ...(played === undefined ? [] : [text("reviewPlace", { place: played.placement })])
  ];
}

function useOpened(source: ReviewSource, { owned, getToken }: ReviewViewer): { readonly opened: OpenedReview | null; readonly again: () => void } {
  const [opened, setOpened] = useState<OpenedReview | null>(null);
  const [tries, setTries] = useState(0);
  // What it was opened with counts: what its opener draws anew meanwhile does not begin it again.
  const asked = useRef({ source, viewer: { owned, getToken } });
  useEffect(() => {
    let isLeft = false;
    void openReview(asked.current.source, asked.current.viewer).then((answer) => (isLeft ? undefined : setOpened(answer)));
    return () => {
      isLeft = true;
    };
  }, [tries]);
  const again = useCallback(() => {
    setOpened(null);
    setTries((before) => before + 1);
  }, []);
  return { opened, again };
}

interface Shown {
  readonly labels: AppStrings;
  readonly text: ShopTexts;
  readonly onClose: () => void;
}

function Opened({ opened, onAgain, ...shown }: Shown & { readonly opened: OpenedReview | null; readonly onAgain: () => void }) {
  const { labels, text } = shown;
  switch (opened?.kind) {
    case undefined:
      return <Message>…</Message>;
    case "example":
      return <Example {...shown} />;
    case "gone":
      return <Message>{text("reviewGone")}</Message>;
    case "failed":
      return (
        <Message>
          {labels.authErrorNetwork}
          <Button onClick={onAgain}>{text("tryAgain")}</Button>
        </Message>
      );
    case "game":
      return <Analysis review={opened.review} {...shown} />;
  }
}

/** What the window says when it has no mistake to show, under the picture of who looks. */
function Message({ children }: { readonly children: ReactNode }) {
  return (
    <div className="reviewMessage">
      <img src={artPath(ANALYST.id)} alt="" draggable={false} />
      {children}
    </div>
  );
}

function Example({ labels, text }: Shown) {
  const [review] = useState(exampleReview);
  return (
    <>
      <p className="reviewExample">{text("reviewExample", { item: ANALYST.name })}</p>
      <Mistakes review={review} worst={EXAMPLE_WORST} labels={labels} text={text} />
    </>
  );
}

function Analysis({ review, labels, text, onClose }: Shown & { readonly review: MatchReview }) {
  const run = useReviewRun(review);
  const { progress } = run;
  if (progress === null) {
    return (
      <Message>
        <p>{text("reviewLong", { rounds: review.rounds })}</p>
        <Button onClick={run.start}>{text("reviewStart")}</Button>
      </Message>
    );
  }
  const { worst } = summarize(progress.outcomes);
  // A game with nothing in it to look at is known to be clean before the worker says so.
  const isOver = progress.state === "finished" || progress.total === 0;
  const work = isOver ? null : <Work progress={progress} run={run} labels={labels} text={text} onCancel={onClose} />;
  if (worst.length === 0) return <Message>{work ?? <p role="status">{text("reviewClean")}</p>}</Message>;
  return (
    <>
      {work}
      <Mistakes review={review} worst={worst} labels={labels} text={text} />
    </>
  );
}

/** How far the analysis is, and what may be done about it. */
function Work({ progress, run, labels, text, onCancel }: { readonly progress: ReviewProgress; readonly run: UseReviewRun; readonly labels: AppStrings; readonly text: ShopTexts; readonly onCancel: () => void }) {
  const { state, done, total } = progress;
  const words = text("reviewProgress", { move: Math.min(done + 1, total), total });
  const told = useEvery(words, TELL_EVERY_MS);
  const isFailed = state === "failed";
  return (
    <div className="reviewWork">
      <p aria-hidden={isFailed ? undefined : true} role={isFailed ? "alert" : undefined}>
        {isFailed ? labels.authErrorGeneric : words}
      </p>
      <span className="srOnly" role="status">
        {told}
      </span>
      <div className="reviewBar" role="progressbar" aria-label={text("reviewTitle")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <span style={{ transform: `scaleX(${total === 0 ? 0 : done / total})` }} />
      </div>
      <div className="reviewWorkButtons">
        {state === "running" ? (
          <Button size="sm" variant="secondary" onClick={run.pause}>
            {text("reviewPause")}
          </Button>
        ) : (
          <Button size="sm" onClick={run.resume}>
            {text(isFailed ? "tryAgain" : "reviewResume")}
          </Button>
        )}
        <Button size="sm" variant="text" onClick={onCancel}>
          {labels.cancel}
        </Button>
      </div>
    </div>
  );
}

/** `value` as it was at the last of the moments that come every `ms`. */
function useEvery(value: string, ms: number): string {
  const [told, setTold] = useState(value);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  useEffect(() => {
    const timer = window.setInterval(() => setTold(latest.current), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return told;
}
