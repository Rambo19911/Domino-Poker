"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import { setFrameTop } from "../lib/appFrame";
import type { Locale } from "../lib/i18n";
import { countdownClock, type CountdownParts } from "../lib/text/format";
import { updateTexts, type UpdateTexts } from "../lib/update/texts";
import { announcedMinutes, type Stage } from "../lib/update/watch";
import { Countdown } from "./cup/Countdown";

type Shown = Exclude<Stage, { readonly kind: "none" }>;

/**
 * The server's update, told over every screen: the time left, the update
 * itself, and the version after it. The bar takes its own room at the top of
 * the window (`appFrame`), so it lies on no hand, button or dialog.
 */
export function UpdateBar({ stage, locale }: { readonly stage: Stage; readonly locale: Locale }) {
  const t = updateTexts(locale);
  return (
    <>
      {stage.kind === "none" ? null : <Bar stage={stage} t={t} />}
      {/* Always on the page: a screen reader tells only what changes in a region it already knows. */}
      <p className="srOnly" role="status" aria-live="polite">
        {stage.kind === "countdown" ? <SpokenCountdown key={stage.version} deadline={stage.deadline} t={t} /> : spoken(stage, t)}
      </p>
    </>
  );
}

function Bar({ stage, t }: { readonly stage: Shown; readonly t: UpdateTexts }) {
  const bar = useRef<HTMLDivElement | null>(null);
  useRoomAtTop(bar);
  return (
    <div ref={bar} className="updateBar glass" data-stage={stage.kind} aria-hidden="true">
      {stage.kind === "countdown" ? <CountdownLine deadline={stage.deadline} t={t} /> : <Line>{spoken(stage, t)}</Line>}
    </div>
  );
}

function Line({ children }: { readonly children: ReactNode }) {
  return (
    <p className="updateBarText">
      <span className="updateBarMark" />
      <span>{children}</span>
    </p>
  );
}

const TIME = "\u0000";

function CountdownLine({ deadline, t }: { readonly deadline: number; readonly t: UpdateTexts }) {
  const [before, after] = t("countdown", { time: TIME }).split(TIME);
  // The line under the text runs out from where it was when the bar came.
  const [whole] = useState(() => Math.max(1, deadline - Date.now()));
  return (
    <Countdown until={deadline} now={Date.now}>
      {(parts) => (
        <>
          <Line>
            {before}
            <strong className="updateBarTime">{countdownClock(parts)}</strong>
            {after} <span className="updateBarMore">{t("newGames")}</span>
          </Line>
          <span className="updateBarLeft" data-last={secondsOf(parts) <= 60 || undefined} style={{ "--left": Math.min(1, (secondsOf(parts) * 1000) / whole) } as CSSProperties} />
        </>
      )}
    </Countdown>
  );
}

function secondsOf(parts: CountdownParts): number {
  return ((parts.days * 24 + parts.hours) * 60 + parts.minutes) * 60 + parts.seconds;
}

/** The countdown for a screen reader: as it appears, and at 10, 5 and 1 minutes, never by the second. */
function SpokenCountdown({ deadline, t }: { readonly deadline: number; readonly t: UpdateTexts }) {
  const first = useRef(deadline - Date.now());
  const [minutes, setMinutes] = useState(() => announcedMinutes(first.current, first.current));
  useEffect(() => {
    const timer = setInterval(() => setMinutes(announcedMinutes(first.current, deadline - Date.now())), 1_000);
    return () => clearInterval(timer);
  }, [deadline]);
  return `${t("minutesLeft", { count: minutes })} ${t("newGames")}`;
}

function spoken(stage: Exclude<Stage, { readonly kind: "countdown" }>, t: UpdateTexts): string {
  if (stage.kind === "none") return "";
  return stage.kind === "updating" ? t("updating") : t("updated", { version: stage.version });
}

/** Keeps the top of the window free for the bar, as tall as it is drawn. */
function useRoomAtTop(bar: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = bar.current;
    if (element === null) return;
    const measure = (): void => setFrameTop(Math.round(element.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      setFrameTop(0);
    };
  }, [bar]);
}
