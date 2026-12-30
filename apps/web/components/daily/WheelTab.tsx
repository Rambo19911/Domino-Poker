"use client";

import { GOLDEN_EVERY, WHEEL_SPINS_A_DAY, type WheelView } from "@domino-poker/shared";

import type { TellPurse } from "../../lib/auth/usePurse";
import type { SpinReply } from "../../lib/daily/rewardsApi";
import { dailyTexts } from "../../lib/daily/texts";
import { useSpin } from "../../lib/daily/useSpin";
import { degreesOfField, type WheelAngles, type WheelTurn } from "../../lib/daily/wheelMotion";
import {
  goldenWords,
  isGolden,
  marksWords,
  oddsWords,
  RING_PRIZES,
  spinMarks,
  WHEEL_PRIZES,
  wheelButton,
  wheelHead,
  wheelPlace,
  type WheelButton,
  type WheelPhase,
  type WheelPlace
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
  readonly onBalanceChange: TellPurse;
}) {
  const { now, asking, start, skip } = useSpin({ spin, onBalanceChange });

  const press = (does: WheelButton["does"]): void => {
    audio.play("uiClick");
    if (does === "play") onPlay();
    if (does === "skip") skip();
    if (does === "spin" && wheel.next !== null) void start(wheel.next);
  };

  return <WheelMoment locale={locale} wheel={wheel} look={look} {...now} asking={asking} onPress={press} />;
}

/** The field that is lit stands with its middle under the pointer. */
function anglesOf({ ring, field }: WheelPlace): WheelAngles {
  const angle = -(field ?? 0) * degreesOfField(ring);
  return ring ? { wheel: 0, ring: angle } : { wheel: angle, ring: 0 };
}

/** The wheel and its words at one moment. */
export function WheelMoment({
  locale,
  wheel,
  look,
  phase,
  angles,
  turn,
  asking,
  onPress
}: {
  readonly locale: Locale;
  readonly wheel: WheelView;
  readonly look?: TileChoice | undefined;
  readonly phase: WheelPhase;
  /** Where a spin has brought the wheel; without it the middle of a field is under the pointer. */
  readonly angles?: WheelAngles;
  readonly turn?: WheelTurn | undefined;
  /** The server is asked for a spin. */
  readonly asking: boolean;
  readonly onPress: (does: WheelButton["does"]) => void;
}) {
  const place = wheelPlace(wheel, phase);
  const golden = isGolden(wheel, phase);
  const { label, does } = wheelButton(wheel, phase, locale);
  return (
    <div className="scenePane">
      <WheelScene place={place} angles={angles ?? anglesOf(place)} turn={turn} opens={phase.kind === "ringOpens"} locale={locale} look={look} />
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
        {golden ? <RingPrizes locale={locale} /> : <WheelPrizes locale={locale} look={look} />}
        <div className="wheelOdds">
          {oddsWords(golden, locale).map((line) => (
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
