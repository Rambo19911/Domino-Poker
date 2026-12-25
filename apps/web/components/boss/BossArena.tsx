"use client";

import { useContext, useEffect, useMemo, useRef, type CSSProperties } from "react";

import { ARENA_NAME } from "../../lib/boss/bossArt";
import type { ArenaViewer, BossArenaView, BossChallenge } from "../../lib/boss/bossArena";
import { BOSSES } from "../../lib/boss/bosses";
import { cupTexts } from "../../lib/cup/texts";
import type { BossTickets as Tickets } from "../../lib/boss/useBossTickets";
import type { AppStrings, Locale } from "../../lib/i18n";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { numberFor } from "../../lib/text/numberFor";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { useRewardClaim } from "../../lib/weekly/useRewardClaim";
import type { WeeklyClaimView } from "../../lib/weekly/weeklyApi";
import { CoinBalance } from "../CoinBalance";
import { CoinGif } from "../CoinGif";
import { clockText, Countdown } from "../Countdown";
import type { ArenaOrigin } from "../cup/CupArena";
import { Decor } from "../decor/Decor";
import { Button } from "../ui/Button";
import { PresenceContext } from "../usePresence";
import { WheelDock } from "../WheelDock";
import { ArenaEmblem } from "./ArenaEmblem";
import { BossFigure, useCalls } from "./BossFigure";
import { BossTickets } from "./BossTickets";
import { layerOrigin, useLayerEscape, useTopBarReserve } from "./arenaLayer";

/** A game this long is the long one. */
const LONG_ROUNDS = 50;

/** The clock the end of the week was told by (`useWeeklyTasks`). */
const deviceClock = (): number => Date.now();

interface ArenaProps {
  readonly audio: Pick<AudioSettings, "play">;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly view: BossArenaView;
  readonly viewer: ArenaViewer;
  /** The account's coins; null for a guest. */
  readonly balance: number | null;
  /** When the next challenges come, by the device's clock; null while it is not known. */
  readonly resetAt: number | null;
  readonly tickets: Tickets;
  readonly origin: ArenaOrigin;
  readonly claim: (taskId: string) => Promise<WeeklyClaimView | null>;
  /** Starts a game against the bosses of this many rounds. */
  readonly onPlay: (rounds: number) => void;
  /** Starts the game of the open ticket. */
  readonly onPlayTicket: () => void;
  readonly onBalanceChange: (balance: number) => void;
  readonly onLogin: () => void;
  readonly onClose: () => void;
}

/**
 * The Boss Arena: its own layer over the lobby, as the cup's is (its look is the
 * cup's `.cupArena`). Who the bosses are, and the challenges against them: play,
 * and take the reward; and the tickets, played for points. The lobby's wheel docks into its corner and leads back.
 */
export function BossArena({ audio, labels: t, locale, view, viewer, balance, resetAt, tickets, origin, claim, onPlay, onPlayTicket, onBalanceChange, onLogin, onClose }: ArenaProps) {
  const presence = useContext(PresenceContext);
  const text = useMemo(() => shopTexts(locale), [locale]);
  const layer = useMemo(() => cupTexts(locale), [locale]);
  const reward = useRewardClaim(audio, onBalanceChange);
  const section = useRef<HTMLElement | null>(null);
  const reserve = useTopBarReserve();
  const calls = useCalls();

  // Focus moves into the layer as it opens, to the way back.
  useEffect(() => section.current?.querySelector<HTMLElement>(".cupDock")?.focus({ preventScroll: true }), []);
  useLayerEscape(onClose);

  const style = { ...layerOrigin(origin), ...(reserve === null ? {} : { "--cup-top-reserve": `${reserve}px` }) } as CSSProperties;
  return (
    <section ref={section} className="cupArena bossArena" data-state={presence} style={style} aria-labelledby="boss-arena-title" inert={presence === "closing"}>
      <WheelDock label={layer("backToLobby")} caption={layer("lobby")} onClick={onClose} />

      <div className="cupStage">
        <div className="cupPanel">
          <header className="cupHead bossHead">
            <ArenaEmblem />
            <h2 id="boss-arena-title">{ARENA_NAME}</h2>
            {balance === null ? null : <CoinBalance className="bossBalance" value={balance} label={t.balanceLabel} localeCode={t.localeCode} />}
          </header>

          <div className="cupBody bossBody">
            <div className="bossPage">
              <div className="bossCards">
                {BOSSES.map((boss) => (
                  <article className="bossCard" key={boss.id}>
                    <BossFigure boss={boss} calls={calls} />
                    <div>
                      <h3>{text(boss.name)}</h3>
                      <p>{text(boss.about)}</p>
                    </div>
                    <Decor place={boss.id} full={false} />
                  </article>
                ))}
                <Decor place="bossLine" full={false} />
              </div>

              <div className="bossChallengesHead">
                <h3 id="boss-challenges-title">{text("arenaChallenges")}</h3>
                <span>{text("arenaFree")}</span>
                {resetAt === null ? null : (
                  <span role="timer">
                    <Countdown until={resetAt} now={deviceClock}>
                      {(parts) => text("arenaNewIn", { time: clockText(parts, (days) => layer("daysShort", { days })) })}
                    </Countdown>
                  </span>
                )}
              </div>
              <ul className="bossChallenges" aria-labelledby="boss-challenges-title">
                {view.challenges.map((challenge) => (
                  <li className="bossChallenge" key={challenge.id} data-status={challenge.status}>
                    <div className="bossChallengeWords">
                      <h4>{text(challenge.rounds >= LONG_ROUNDS ? "arenaLong" : "arenaBeat")}</h4>
                      <p>{text("arenaFinish", { rounds: challenge.rounds })}</p>
                      {challenge.progress === null ? null : <Progress {...challenge.progress} label={text("arenaFinish", { rounds: challenge.rounds })} />}
                    </div>
                    <span className="bossReward">
                      {numberFor(t, challenge.reward)}
                      <CoinGif />
                    </span>
                    <ChallengeAction
                      challenge={challenge}
                      labels={t}
                      text={text}
                      claiming={reward.claiming === challenge.id}
                      waiting={tickets.busy === "start"}
                      onPlay={() => onPlay(challenge.rounds)}
                      onClaim={() => void reward.run(challenge.id, claim)}
                    />
                  </li>
                ))}
              </ul>
              {reward.failed ? <p className="dailyError" role="alert">{t.dailyClaimError}</p> : null}
              {viewer === "guest" ? (
                <Button className="cupAction bossSignIn" variant="text" size="sm" onClick={onLogin}>
                  {text("arenaSignIn")}
                </Button>
              ) : null}
              <BossTickets tickets={tickets} balance={balance} audio={audio} labels={t} locale={locale} onPlay={onPlayTicket} onLogin={onLogin} />
            </div>
          </div>
          <Decor place="bossArena" full={false} />
        </div>
      </div>
    </section>
  );
}

function Progress({ done, of, label }: { readonly done: number; readonly of: number; readonly label: string }) {
  return (
    <div className="bossProgress">
      <div className="dailyProgressTrack" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={of} aria-valuenow={done}>
        <span className="dailyProgressFill" style={{ width: `${Math.min(100, (done / of) * 100)}%` }} />
      </div>
      <span className="dailyProgressText" aria-hidden="true">
        {done}/{of}
      </span>
    </div>
  );
}

/** The one thing to do with a challenge now: play it, take its reward, or nothing more. */
function ChallengeAction({
  challenge,
  labels: t,
  text,
  claiming,
  waiting,
  onPlay,
  onClaim
}: {
  readonly challenge: BossChallenge;
  readonly labels: AppStrings;
  readonly text: ShopTexts;
  readonly claiming: boolean;
  /** The game of a ticket is about to begin: no other may begin in its place. */
  readonly waiting: boolean;
  readonly onPlay: () => void;
  readonly onClaim: () => void;
}) {
  if (challenge.status === "claimed") return <span className="dailyBadge dailyBadgeClaimed bossAction">{t.dailyClaimed}</span>;
  // The two challenges have the same button: what each is for is read out with it.
  const about = { "aria-description": text("arenaFinish", { rounds: challenge.rounds }) };
  if (challenge.status === "claimable") {
    return (
      <Button className="cupAction bossAction bossClaim" loading={claiming} onClick={onClaim} {...about}>
        {t.dailyClaim}
      </Button>
    );
  }
  return (
    <Button className="cupAction bossAction" variant="secondary" disabled={waiting} onClick={onPlay} {...about}>
      {t.weeklyPlay}
    </Button>
  );
}
