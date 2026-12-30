"use client";

import { useContext, useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";

import { forgetClips } from "../../lib/live/clips";
import { loadPicture } from "../../lib/slam/picture";
import { crystalNow, type CrystalNow } from "../../lib/teams/crystal";
import { CRYSTAL_SIZE, heartOf, LAMPS } from "../../lib/teams/crystalPictures";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { ChatFilmContext } from "../../lib/teams/useChatFilm";
import { bringGrowth, type NewLevel } from "../../lib/teams/useNewLevel";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import { useShownBonus } from "../../lib/teams/useShownBonus";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";
import { LivePicture } from "../live/LivePicture";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { BonusRing } from "./BonusRing";
import { InvestDialog } from "./InvestDialog";
import { FallenGifts, GrowthLight, hasTheMarble, LevelWords } from "./NewLevel";
import { Hall } from "./NoTeam";
import { ToNextLevel, type CrystalWords } from "./ToNextLevel";

/**
 * The team's crystal on the marble of the hall: how far it has grown, what the next level takes, who has played today, and
 * the way to put coins into it. `founded`: what the founding has left on the marble, which goes as soon as the crystal can come.
 */
export function Crystal({ founded = null, ...props }: PartProps<InTeam> & { readonly newLevel: NewLevel; readonly founded?: ReactNode }) {
  const [now, told] = [crystalNow(props.state), crystalNow(props.state, props.newLevel.told)];
  return now === null || told === null ? null : <OnMarble {...props} now={now} told={told} founded={founded} />;
}

/** `now`: how the crystal is; `told`: how it was before it has grown, until that is seen. */
function OnMarble({ now, told, newLevel, founded, ...props }: PartProps<InTeam> & { readonly now: CrystalNow; readonly told: CrystalNow; readonly newLevel: NewLevel; readonly founded: ReactNode }) {
  const { t, locale } = props;
  const { pictures, scene, cue, onBegin, onEnd } = newLevel;
  const hasCome = useHasCome(pictures.still, founded !== null);
  const ring = useShownBonus(scene);
  const [turns, setTurns] = useState(false);
  const isChatStill = useContext(ChatFilmContext).seq === null;
  const titleId = useId();
  useEffect(() => forgetClips, []);
  return (
    <Hall
      foot={
        <section className="tmFoot tmToNext" aria-labelledby={titleId} data-grows={hasTheMarble(scene) || undefined}>
          <h3 id={titleId}>{t("level", { level: told.level })}</h3>
          <ToNextLevel now={told} t={t} locale={locale} />
          <Invest {...props} now={now} />
          <PlayedToday now={told} t={t} locale={locale} />
          <LevelWords scene={scene} t={t} locale={locale} />
        </section>
      }
    >
      {founded}
      <GrowthLight scene={scene} />
      <div className="tmCrystal" data-come={hasCome || undefined} data-rests={((turns || !isChatStill) && scene === null) || undefined}>
        <LivePicture clear {...pictures} {...CRYSTAL_SIZE} cue={cue} onBegin={onBegin} onEnd={onEnd} />
        <span className="tmAtRest" style={{ backgroundImage: `url("${pictures.still}")` }} />
        <span className="tmHeart" style={{ "--y": heartOf(now.level) } as CSSProperties} />
        <Lamps now={now} t={t} />
      </div>
      <FallenGifts scene={scene} />
      {hasCome ? <BonusRing {...props} {...ring} level={told.level} isGrowing={scene !== null} onTurn={setTurns} /> : null}
    </Hall>
  );
}

/** Whether the picture is here, or will not come; only where something else can stand in its place until then. */
function useHasCome(picture: string, isAwaited: boolean): boolean {
  const [hasCome, setHasCome] = useState(!isAwaited);
  useEffect(() => {
    if (hasCome) return undefined;
    let isOver = false;
    const come = (): void => {
      if (!isOver) setHasCome(true);
    };
    loadPicture(picture).then(come, come);
    return () => {
      isOver = true;
    };
  }, [hasCome, picture]);
  return hasCome;
}

/** One for each member. They light up from the left, however the members stand in their list. */
function Lamps({ now, t }: Pick<CrystalWords, "now" | "t">) {
  return (
    <ul className="tmLamps">
      {LAMPS.slice(0, now.lamps.length).map(({ x, y, rx }, nth) => {
        const { name, isLit } = now.lamps[nth]!;
        const words = t(isLit ? "lampOn" : "lampOff", { name });
        return (
          <li key={nth} title={words} style={{ "--x": x, "--y": y, "--rx": rx } as CSSProperties}>
            <i data-lit={isLit || undefined} />
            <span className="srOnly">{words}</span>
          </li>
        );
      })}
    </ul>
  );
}

const SHUT = { paused: "investPaused", full: "refusedFinished" } as const;

/** The way to put coins in, or why there is none now. */
function Invest(props: PartProps<InTeam> & { readonly now: CrystalNow }) {
  const { now, t, playClick } = props;
  const { open, nth, openWith, close } = useOneWindow<true>();
  // What is put in now may bring the next level at once.
  const [isOpen, next] = [open !== null, now.next?.level ?? null];
  useEffect(() => {
    if (isOpen && next !== null) void bringGrowth(next);
  }, [isOpen, next]);
  const pressed = (go: () => void) => (): void => {
    playClick();
    go();
  };
  return (
    <>
      {now.door === "open" ? (
        <Button className="cupAction tmInvest" variant="secondary" onClick={pressed(() => openWith(true))}>
          {t("invest")}
        </Button>
      ) : now.next === null ? null : (
        <p className="tmShut">{t(SHUT[now.door])}</p>
      )}
      <OverLayer>
        <Presence open={open !== null}>
          <InvestDialog key={nth} {...props} onDone={close} onClose={pressed(close)} />
        </Presence>
      </OverLayer>
    </>
  );
}

/** Who has played for the crystal today, and what that brings the bank. */
function PlayedToday({ now: { played, lamps, income }, t, locale }: CrystalWords) {
  const count = { played, members: lamps.length };
  return <p className="tmPlayed">{income === 0 ? t("playedTodayOnly", count) : withNodes(t("playedToday", count), { coins: <b>{formatNumber(locale, income)}</b> })}</p>;
}
