"use client";

import { GOLDEN_EVERY, WHEEL_SPINS_A_DAY, type WheelView } from "@domino-poker/shared";
import { useState } from "react";

import type { SpinReply } from "../../lib/daily/rewardsApi";
import { dailyTexts } from "../../lib/daily/texts";
import {
  goldenWords,
  marksWords,
  oddsWords,
  RING_PRIZES,
  spinMarks,
  WHEEL_PRIZES,
  wheelButton,
  wheelHead,
  wheelPlace,
  type WheelButton,
  type WheelPhase
} from "../../lib/daily/wheelView";
import type { Locale } from "../../lib/i18n";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { countdownClock, formatNumber } from "../../lib/text/format";
import type { TileChoice } from "../../lib/tileLook";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Countdown } from "../Countdown";
import { Button } from "../ui/Button";
import { FieldPicture, fieldWords, WheelScene } from "./WheelScene";

/** The Daily Wheel in the window of daily rewards. */
export function WheelTab({
  audio,
  locale,
  wheel,
  look,
  spin,
  onPlay,
  onBalanceChange
}: {
  readonly audio: Pick<AudioSettings, "play">;
  readonly locale: Locale;
  readonly wheel: WheelView;
  /** What the account chose for its tiles. */
  readonly look?: TileChoice | undefined;
  /** Asks the server for the spin with this ref. */
  readonly spin: (ref: string) => Promise<SpinReply>;
  /** Leads to the games. */
  readonly onPlay: () => void;
  readonly onBalanceChange: (balance: number) => void;
}) {
  const [phase, setPhase] = useState<WheelPhase>({ kind: "still" });
  const [asking, setAsking] = useState(false);

  const ask = async (ref: string): Promise<void> => {
    setAsking(true);
    const reply = await spin(ref);
    setAsking(false);
    setPhase(phaseAfter(reply));
    if (reply.kind === "spun") onBalanceChange(reply.answer.balance);
  };

  const press = (does: WheelButton["does"]): void => {
    audio.play("uiClick");
    if (does === "play") onPlay();
    if (does === "spin" && wheel.next !== null) void ask(wheel.next);
  };

  return <WheelMoment locale={locale} wheel={wheel} look={look} phase={phase} asking={asking} onPress={press} />;
}

function phaseAfter(reply: SpinReply): WheelPhase {
  switch (reply.kind) {
    case "spun":
      return { kind: "paid", spin: reply.answer.spin };
    case "gone":
      return { kind: "still" };
    case "failed":
      return { kind: "failed" };
  }
}

/** The wheel and its words at one moment. */
export function WheelMoment({
  locale,
  wheel,
  look,
  phase,
  asking,
  onPress
}: {
  readonly locale: Locale;
  readonly wheel: WheelView;
  readonly look?: TileChoice | undefined;
  readonly phase: WheelPhase;
  /** The server is asked for a spin. */
  readonly asking: boolean;
  readonly onPress: (does: WheelButton["does"]) => void;
}) {
  const place = wheelPlace(wheel, phase);
  const { label, does } = wheelButton(wheel, phase, locale);
  return (
    <div className="scenePane">
      <WheelScene place={place} locale={locale} look={look} />
      <div className="dailySide">
        <Head wheel={wheel} phase={phase} locale={locale} />
        <Marks wheel={wheel} locale={locale} />
        <Button className="dailyMainButton" variant={does === "spin" || does === "play" ? "primary" : "secondary"} disabled={does === null} loading={asking} onClick={() => onPress(does)}>
          {label}
        </Button>
        <p>{dailyTexts(locale)("wheelRule", { spins: WHEEL_SPINS_A_DAY })}</p>
        <div className="goldenLine">
          <span className="goldenDots" aria-hidden="true">
            {Array.from({ length: GOLDEN_EVERY }, (_, nth) => (
              <i key={nth} data-on={nth < wheel.goldenDays || undefined} />
            ))}
          </span>
          <span>{goldenWords(wheel, locale)}</span>
        </div>
        {place.ring ? <RingPrizes locale={locale} /> : <WheelPrizes locale={locale} look={look} />}
        <div className="wheelOdds">
          {oddsWords(place.ring, locale).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>
    </div>
  );
}

function Head({ wheel, phase, locale }: { readonly wheel: WheelView; readonly phase: WheelPhase; readonly locale: Locale }) {
  const { words, isPrize } = wheelHead(wheel, phase, locale);
  return (
    <div className="sideResult" data-prize={isPrize || undefined} role="status">
      {isPrize ? <img src="/assets/coins/spinRight-32.gif" alt="" /> : null}
      {/* Another spin that pays the same is told again. */}
      <span key={phase.kind === "paid" ? phase.spin.ref : phase.kind}>{words}</span>
    </div>
  );
}

function Marks({ wheel, locale }: { readonly wheel: WheelView; readonly locale: Locale }) {
  return (
    <div className="spinMarks" role="img" aria-label={marksWords(wheel, locale)}>
      {spinMarks(wheel).map((state, nth) => (
        <span key={nth} data-state={state}>
          {state === "used" ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5 12 5 5 9-10" />
            </svg>
          ) : null}
        </span>
      ))}
    </div>
  );
}

function WheelPrizes({ locale, look }: { readonly locale: Locale; readonly look: TileChoice | undefined }) {
  return (
    <ul className="prizeList">
      {WHEEL_PRIZES.map((field) => (
        <li key={field.id}>
          <span className="prizePicture" aria-hidden="true">
            <FieldPicture field={field} look={look} />
          </span>
          {fieldWords(field, locale)}
        </li>
      ))}
    </ul>
  );
}

function RingPrizes({ locale }: { readonly locale: Locale }) {
  return (
    <ul className="prizeList" data-ring="">
      {RING_PRIZES.map(({ coins, fields }) => (
        <li key={coins}>
          <span className="prizePicture" aria-hidden="true">
            <img src={COIN_PICTURE} alt="" />
          </span>
          <span>
            {fields > 1 ? <small>{fields} × </small> : null}
            {formatNumber(locale, coins)}
          </span>
        </li>
      ))}
    </ul>
  );
}

const deviceClock = (): number => Date.now();

/** The window's last line: when new spins come, or how long yesterday's can still be used. */
export function WheelFoot({ locale, late, endsAt }: { readonly locale: Locale; readonly late: boolean; readonly endsAt: number }) {
  const t = dailyTexts(locale);
  return (
    <Countdown until={endsAt} now={deviceClock}>
      {(parts) => t(late ? "wheelLate" : "wheelReset", { time: countdownClock(parts) })}
    </Countdown>
  );
}
