"use client";

import type { CrystalBonus } from "@domino-poker/shared";
import { useContext, useEffect, useEffectEvent, useId, useRef, useState, type CSSProperties } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { Locale } from "../../lib/i18n";
import { loadChange, loadClip } from "../../lib/live/clips";
import { still } from "../../lib/still";
import { shopTexts } from "../../lib/store/texts";
import { RING, type RingBonus } from "../../lib/teams/bonuses";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { ChatFilmContext } from "../../lib/teams/useChatFilm";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import type { ShownBonus } from "../../lib/teams/useShownBonus";
import { useWearing, type Wearing } from "../../lib/teams/wardrobe";
import { Dialog } from "../Dialog";
import { Film, useFilmsSeen } from "../live/Film";
import { filmsPlay } from "../live/filmsPlay";
import { ItemPanel } from "../shop/ItemPanel";
import type { ItemActions } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";

interface BonusRingProps extends PartProps<InTeam>, ShownBonus {
  /** The level the marble tells of: what it opens is open. */
  readonly level: number;
  /** The crystal grows: nothing in the ring moves beside it. */
  readonly isGrowing: boolean;
  /** An icon turns, and the crystal rests meanwhile. */
  readonly onTurn: (turns: boolean) => void;
}

/** All that the crystal opens, round it from level 1 on; and in its place the film of the one that was pressed, with what can be done with it. */
export function BonusRing({ shown, show, level, isGrowing, onTurn, ...props }: BonusRingProps) {
  const { t, playClick } = props;
  const ring = useRef<HTMLUListElement>(null);
  const chatFilm = useContext(ChatFilmContext);
  const pick = (bonus: RingBonus | null): void => {
    if (isGrowing) return;
    playClick();
    chatFilm.play(null);
    show(bonus);
  };
  const back = (): void => {
    keepKeyboard(ring.current!);
    pick(null);
  };
  // In a window too small for the ring nothing of it is seen, and Escape is the screen's.
  useEscape(shown === null ? null : back, () => ring.current!.getClientRects().length === 0);
  const isCalm = isGrowing || shown !== null || chatFilm.seq !== null;
  return (
    <>
      {shown === null ? null : <div className="tmBesideBonus" onClick={back} />}
      <ul ref={ring} className="tmRing" aria-label={t("rulesBonusesTitle")} data-calm={isCalm || undefined}>
        {RING.map((one, nth) => (
          <Place key={one.bonus.id} one={one} nth={nth} level={level} isPicked={one === shown} isCalm={isCalm} t={t} onPick={() => pick(one === shown ? null : one)} onTurn={onTurn} />
        ))}
      </ul>
      <Picked {...props} shown={shown} level={level} />
    </>
  );
}

/** The buttons beside the film go with it: the keyboard that was on them goes on from its icon. */
function keepKeyboard(ring: HTMLElement): void {
  const at = document.activeElement;
  if (at !== document.body && at?.closest(".tmBonus") == null) return;
  ring.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

/** Escape is for this first, and only then for the screen; a window's is its own. */
function useEscape(onEscape: (() => void) | null, isHidden: () => boolean): void {
  const isHeard = onEscape !== null;
  const now = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || isHidden() || document.querySelector('[aria-modal="true"]') !== null) return;
    event.preventDefault();
    onEscape?.();
  });
  useEffect(() => {
    if (!isHeard) return undefined;
    const hear = (event: KeyboardEvent): void => now(event);
    document.addEventListener("keydown", hear, true);
    return () => document.removeEventListener("keydown", hear, true);
  }, [isHeard]);
}

// ---- the ring ----

/** Up the left side, over to the right, and down again: the crystal's point and its pedestal stay free. */
const UP_THE_SIDE = [-34, -10, 14, 38, 67].map((degrees) => (degrees * Math.PI) / 180);

/** Where it stands round the crystal, and at which side and how far down (from -2 to 2) when a film has the middle. */
function placeOf(nth: number): CSSProperties {
  const isLeft = nth < UP_THE_SIDE.length;
  const up = isLeft ? nth : RING.length - 1 - nth;
  const angle = UP_THE_SIDE[up]!;
  const side = isLeft ? -1 : 1;
  return { "--x": side * Math.cos(angle), "--y": -Math.sin(angle), "--side-of": side, "--row": 2 - up, "--nth": nth } as CSSProperties;
}

interface PlaceProps extends Pick<BonusRingProps, "level" | "t" | "onTurn"> {
  readonly one: RingBonus;
  readonly nth: number;
  readonly isPicked: boolean;
  readonly isCalm: boolean;
  readonly onPick: () => void;
}

function Place({ one: { bonus, icon }, nth, level, isPicked, isCalm, t, onPick, onTurn }: PlaceProps) {
  const isOpen = bonus.level <= level;
  const [isUnderHand, setIsUnderHand] = useState(false);
  const turning = useLoop(icon, isUnderHand && !isCalm);
  const hand = (isThere: boolean) => (): void => {
    setIsUnderHand(isThere);
    onTurn(isThere);
  };
  return (
    <li style={placeOf(nth)}>
      <button
        type="button"
        aria-label={t(isOpen ? "bonusOpen" : "bonusLocked", { bonus: bonus.name, level: bonus.level })}
        aria-pressed={isPicked}
        title={bonus.name}
        data-open={isOpen || undefined}
        onClick={onPick}
        onPointerEnter={hand(true)}
        onPointerLeave={hand(false)}
      >
        <img src={turning ?? icon.still} width={320} height={320} alt="" draggable={false} />
        <small>{bonus.level}</small>
      </button>
    </li>
  );
}

/** The address of the loop while it turns; `null`: the still picture stands there. */
function useLoop({ still: first, loop }: RingBonus["icon"], turns: boolean): string | null {
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    if (!turns) return undefined;
    let own: string | null = null;
    let isOver = false;
    void loadChange(loop, first).then((came) => {
      if (came === null) return;
      if (isOver) return URL.revokeObjectURL(came);
      own = came;
      setAddress(came);
    });
    return () => {
      isOver = true;
      if (own !== null) URL.revokeObjectURL(own);
      setAddress(null);
    };
  }, [turns, loop, first]);
  return address;
}

// ---- the one that was pressed ----

/** Its film, and under it what it is and what can be done with it. The place of the words is always there: only then are they read out when they come. */
function Picked({ shown, level, ...props }: PartProps<InTeam> & Pick<BonusRingProps, "shown" | "level">) {
  return (
    <div className="tmBonus" data-shown={shown !== null || undefined}>
      {shown === null ? null : <FilmOfRing key={`film ${shown.bonus.id}`} {...shown.film} />}
      <div role="status">
        {shown === null ? null : (
          <>
            <h3>{shown.bonus.name}</h3>
            <p>{props.t(shown.about)}</p>
          </>
        )}
      </div>
      {shown === null ? null : <Deeds key={`deeds ${shown.bonus.id}`} {...props} bonus={shown.bonus} isOpen={shown.bonus.level <= level} />}
    </div>
  );
}

/** One round of a film. They go round by themselves. */
const ROUND_MS = 6_000;

/** Where they do not, only their posters are seen. */
export const bonusFilmsPlay = (): boolean => filmsPlay() && !still();

/** It stands while nobody can look, and while one plays in the chat. */
function FilmOfRing(film: RingBonus["film"]) {
  const isLookedAt = useFilmsSeen();
  const isChatStill = useContext(ChatFilmContext).seq === null;
  return <BonusFilm {...film} plays={isLookedAt && isChatStill && bonusFilmsPlay()} />;
}

/** `onEnd`: it has gone round once, or its file does not come. It goes on for as long as it `plays`. */
type BonusFilmProps = RingBonus["film"] & { readonly plays: boolean; readonly onEnd?: () => void };

/** The poster stands until the film is here, and whenever that does not play. One goes over into the other. */
export function BonusFilm({ film, poster, plays, onEnd }: BonusFilmProps) {
  const isHere = useIsHere(film, plays, onEnd);
  /** `nth`: which showing it is; each begins at the first picture, also while the one before is still going. */
  const [{ nth, moves }, setShowing] = useState({ nth: 0, moves: false });
  if (!plays && moves) setShowing({ nth: nth + 1, moves: false });
  return (
    <span className="tmBonusFilm">
      <img loading="lazy" src={poster} width={1280} height={720} alt="" draggable={false} data-under={moves || undefined} />
      <Presence open={plays && isHere}>
        <Film key={nth} src={film} poster={poster} lasts={ROUND_MS} onBegin={(begins) => setShowing({ nth, moves: begins })} onEnd={() => onEnd?.()} />
      </Presence>
    </span>
  );
}

/** Whether the file has come, which is asked for as soon as it is wanted. */
function useIsHere(file: string, isWanted: boolean, onMissing?: () => void): boolean {
  const [isHere, setIsHere] = useState(false);
  const miss = useEffectEvent(() => onMissing?.());
  useEffect(() => {
    if (!isWanted) return undefined;
    let isOver = false;
    void loadClip(file).then((blob) => {
      if (isOver) return;
      setIsHere(blob !== null);
      if (blob === null) miss();
    });
    return () => {
      isOver = true;
    };
  }, [file, isWanted]);
  return isHere;
}

/** To try it, and to put it on where the player has it. */
function Deeds({ bonus, isOpen, ...props }: PartProps<InTeam> & { readonly bonus: CrystalBonus; readonly isOpen: boolean }) {
  const { t, locale, playClick } = props;
  const shop = shopTexts(locale);
  const wearing = useWearing(bonus, isOpen);
  const { open, nth, openWith, close } = useOneWindow<true>();
  const pressed = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const put = pressed(wearing.wear);
  return (
    <>
      {wearing.hasFailed ? <p role="alert">{shop("saveFailed")}</p> : null}
      <div className="tmBonusDeeds">
        <Button className="cupAction" variant="secondary" onClick={pressed(() => openWith(true))}>
          {t("tryBonus")}
        </Button>
        <WearIt wearing={wearing} locale={locale} onWear={put} />
      </div>
      <OverLayer>
        <Presence open={open !== null}>
          <TryDialog key={nth} {...props} bonus={bonus} wearing={{ ...wearing, wear: put }} onClose={pressed(close)} />
        </Presence>
      </OverLayer>
    </>
  );
}

/** Puts it on where the player has it, and says so when they wear it. Of what is no look, and of what they do not have, nothing. */
export function WearIt({ wearing, locale, onWear }: { readonly wearing: Wearing; readonly locale: Locale; readonly onWear: () => void }) {
  const shop = shopTexts(locale);
  switch (wearing.state.kind) {
    case "ownedToWear":
      return (
        <Button className="cupAction" onClick={onWear}>
          {shop("equip")}
        </Button>
      );
    case "worn":
      // Not the same button as the other: the keyboard would stay on one that can not be pressed.
      return (
        <Button key="worn" className="cupAction" variant="secondary" disabled>
          {shop("equipped")}
        </Button>
      );
    default:
      return null;
  }
}

/** No bonus is a pack of sounds, which is the only thing that is heard here. */
const SILENT = { effectsOn: false, turnEffectsOn: () => undefined };
const NOTHING_SOLD: Omit<ItemActions, "onWear"> = { onBuy: () => undefined, onWearAll: () => undefined, onRequireLogin: () => undefined, onEarnCoins: () => undefined };

/** How it looks on the player, as the store shows it. */
function TryDialog({ bonus, wearing, state, labels, locale, onClose }: PartProps<InTeam> & { readonly bonus: CrystalBonus; readonly wearing: Wearing; readonly onClose: () => void }) {
  const nameId = useId();
  const { player } = state.members.find(({ isMe }) => isMe)!;
  return (
    <Dialog ariaLabelledBy={nameId} className="alertDialog tmTry" onEscape={onClose}>
      <IconButton size="sm" label={labels.close} onClick={onClose}>
        <CloseIcon />
      </IconButton>
      <div className="dialogScroll shopPanel">
        <ItemPanel
          nameId={nameId}
          labels={labels}
          locale={locale}
          kind={bonus.kind}
          item={bonus}
          state={wearing.state}
          player={{ name: player.name, avatarSrc: avatarUrl(player.avatar) }}
          sound={SILENT}
          buying={null}
          bought={false}
          problem={wearing.hasFailed ? shopTexts(locale)("saveFailed") : null}
          first={null}
          actions={{ ...NOTHING_SOLD, onWear: wearing.wear }}
        />
      </div>
    </Dialog>
  );
}
