"use client";

import { getStoreItem, type MatchReview } from "@domino-poker/shared";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from "react";

import { isLocale, type AppStrings, type Locale } from "../../lib/i18n";
import { EXAMPLE_FINDINGS } from "../../lib/review/exampleFindings";
import { exampleReview } from "../../lib/review/exampleReview";
import { openReview, type OpenedReview, type ReviewSource, type ReviewViewer } from "../../lib/review/openReview";
import { whenPlayed, type PlayedGame } from "../../lib/review/playedGame";
import type { Findings } from "../../lib/review/gameAnalysis";
import type { ReviewProgress } from "../../lib/review/reviewRun";
import { useEarlierFindings } from "../../lib/review/useEarlierFindings";
import { useReviewRun, type UseReviewRun } from "../../lib/review/useReviewRun";
import { SITE_NAME } from "../../lib/site";
import { artPath } from "../../lib/store/shopArt";
import { shopTexts } from "../../lib/store/texts";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { GameReview } from "./GameReview";
import type { Texts } from "./parts";

const ANALYST = getStoreItem("bot.sage.match-analyst")!;
/** How often a screen reader is told how far the analysis is. */
const TELL_EVERY_MS = 5_000;
/** How often the numbers move while the analysis goes on: not with each of the many things it finds. */
const SHOW_EVERY_MS = 2_500;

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
  const locale: Locale = isLocale(labels.localeCode) ? labels.localeCode : "en";
  const text = useMemo(() => shopTexts(locale), [locale]);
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
              {gameFacts({ source, played, opened, labels, text, locale }).map((fact) => (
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
        <Opened opened={opened} onAgain={again} getToken={getToken} labels={labels} text={text} locale={locale} />
      </Dialog>
    </dialog>
  );
}

/** Which of all the player's games it is, as far as it is known. The example is none of them. */
function gameFacts({ source, played, opened, labels, text, locale }: Pick<ReviewWindowProps, "source" | "played"> & Texts & { readonly opened: OpenedReview | null }): readonly string[] {
  if (opened === null || opened.kind === "example") return [];
  const name = source.from === "server" ? labels.modeMultiplayer : text("reviewAgainst");
  const rounds = opened.kind === "game" ? [`${labels.roundCount}: ${opened.review.rounds}`] : [];
  if (played === undefined) return [name, ...rounds];
  const known = [...(played.isLast ? [text("reviewLast")] : []), whenPlayed(played.finishedAt, locale, text), ...rounds];
  return "ofLeague" in played ? [played.ofLeague.name, ...known, played.ofLeague.points] : [name, ...known, text("reviewPlace", { place: played.placement })];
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

function Opened({ opened, onAgain, getToken, ...texts }: Texts & Pick<ReviewViewer, "getToken"> & { readonly opened: OpenedReview | null; readonly onAgain: () => void }) {
  const { labels, text } = texts;
  switch (opened?.kind) {
    case undefined:
      return <Message>…</Message>;
    case "example":
      return <Example {...texts} />;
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
      return <Analysis review={opened.review} getToken={getToken} {...texts} />;
  }
}

/** What the window says when it has nothing of a game to show, under the picture of who looks. */
function Message({ children }: { readonly children: ReactNode }) {
  return (
    <div className="reviewMessage">
      <img src={artPath(ANALYST.id)} alt="" draggable={false} />
      {children}
    </div>
  );
}

const NO_EARLIER: readonly Findings[] = [];

function Example(texts: Texts) {
  const [review] = useState(exampleReview);
  return (
    <>
      <p className="reviewExample">{texts.text("reviewExample", { item: ANALYST.name })}</p>
      <GameReview review={review} findings={EXAMPLE_FINDINGS} isOver earlier={NO_EARLIER} analyst={ANALYST.id} {...texts} />
    </>
  );
}

function Analysis({ review, getToken, ...texts }: Texts & Pick<ReviewViewer, "getToken"> & { readonly review: MatchReview }) {
  const { text } = texts;
  const run = useReviewRun(review);
  const earlier = useEarlierFindings(review.matchId, getToken);
  const { progress } = run;
  const now = useEvery(progress, SHOW_EVERY_MS);
  if (review.decisions.length === 0) return <Message>{text("reviewNothing")}</Message>;
  if (progress === null) {
    return (
      <Message>
        <p>{text("reviewLong", { rounds: review.rounds })}</p>
        <Button onClick={run.start}>{text("reviewStart")}</Button>
      </Message>
    );
  }
  if (!progress.isUsable) {
    return (
      <Message>
        <Work progress={progress} run={run} {...texts} />
      </Message>
    );
  }
  const isOver = progress.state === "finished";
  const shown = progress.state === "running" && now?.isUsable === true ? now : progress;
  return (
    <>
      <GameReview review={review} findings={shown.findings} isOver={isOver} earlier={earlier} analyst={ANALYST.id} {...texts} />
      {/* In the same place, so that nothing moves as the one gives way to the other. */}
      <footer className="reviewFoot">{isOver ? <p>{text("reviewNote")}</p> : <Work progress={progress} run={run} {...texts} />}</footer>
    </>
  );
}

/** How far the analysis is, and what may be done about it. */
function Work({ progress, run, labels, text }: Texts & { readonly progress: ReviewProgress; readonly run: UseReviewRun }) {
  const { state, isUsable, found, done, total } = progress;
  const words = text(isUsable ? "reviewCloser" : "reviewLooking");
  const at = isUsable ? done : found;
  const told = useEvery(`${words} ${at}/${total}`, TELL_EVERY_MS);
  const isFailed = state === "failed";
  return (
    <div className="reviewWork">
      <p aria-hidden={isFailed ? undefined : true} role={isFailed ? "alert" : undefined}>
        {isFailed ? labels.authErrorGeneric : words}
      </p>
      <span className="srOnly" role="status">
        {told}
      </span>
      <div className="reviewBar" role="progressbar" aria-label={text("reviewTitle")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={at}>
        <span style={{ transform: `scaleX(${total === 0 ? 0 : at / total})` }} />
      </div>
      {state === "running" ? (
        <Button size="sm" variant="text" onClick={run.pause}>
          {text("reviewPause")}
        </Button>
      ) : (
        <Button size="sm" onClick={run.resume}>
          {text(isFailed ? "tryAgain" : "reviewResume")}
        </Button>
      )}
    </div>
  );
}

/** `value` as it was at the last of the moments that come every `ms`. */
function useEvery<T>(value: T, ms: number): T {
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
