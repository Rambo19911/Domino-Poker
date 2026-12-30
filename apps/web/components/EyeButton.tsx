"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import { crystalMoves, forever, once } from "../lib/crystal/motion";
import { pieceStyle } from "../lib/crystal/sheet";
import { useMotion } from "../lib/crystal/useMotion";
import { backPlaces, lightTo, middleOf, type BackPlace, type EyePlace } from "../lib/eye/buttonPlace";
import { COMET_MS, cometGoes } from "../lib/eye/comet";
import type { EyeHand } from "../lib/eye/hands";
import { eyeJewel, type Jewel, type JewelState } from "../lib/eye/jewel";
import { eyeCut, type Point } from "../lib/eye/pieces";
import { sizeOf } from "../lib/eye/place";
import type { EyeUse } from "../lib/eye/useEyeUse";
import { useMoments } from "../lib/eye/useMoments";
import type { TableEye } from "../lib/eye/useTableEye";
import { stageOf } from "../lib/slam/tableTiles";
import type { TeamNewsTexts } from "../lib/teams/newsTexts";
import { useWornCrest } from "../lib/teams/useWornCrest";
import { HiddenTile } from "./DominoTileView";
import type { PlayerOpener } from "./profile/OpenPlayer";

/**
 * How a player opens a tile with Crystal Eye, alike at every table: a press on the jewel, and then on a back. On a computer
 * the backs are where they lie; on a phone, which draws none, the avatars answer first, and the backs of the one pressed are
 * laid out over the table. A press anywhere else, Escape and the end of the turn put it away. It is drawn on the table's
 * stage, over all that lies there. Who has no Eye has nothing of this on the page.
 */
export function EyeControls({ eye: { use, hands, shown }, place }: { readonly eye: TableEye; readonly place: EyePlace }) {
  return use === undefined ? null : <Controls use={use} hands={hands} say={shown.say} place={place} />;
}

function Controls({ use, hands, say, place }: { readonly use: EyeUse; readonly hands: readonly EyeHand[]; readonly say: TeamNewsTexts | null; readonly place: EyePlace }) {
  const { at, isPhone, sample } = place;
  const button = useRef<HTMLButtonElement>(null);
  const [looksAt, setLooksAt] = useState<Point>([0, 0]);
  const plays = useMoments();
  const { state } = use;
  const isArmed = state === "armed";
  const laid = isArmed ? hands.filter(({ seat }) => !isPhone || seat === use.chosen) : [];
  useAway(isArmed, use.putAway, sample === undefined);
  useKeyboardsWay(button, isArmed, use.chosen);
  useAskedBreathe(button, isArmed && isPhone && use.chosen === null);

  const touch = (hand: EyeHand, back: BackPlace, nth: number): void => {
    let lightMs = 0;
    plays(() => {
      lightMs = COMET_MS;
      return [cometGoes(stageOf(button.current!)!, at, lightTo(hand, back, isPhone))];
    });
    use.touch({ seat: hand.seat, back: nth }, lightMs);
  };
  return (
    <>
      <JewelButton ref={button} place={place} state={state} say={say} onPress={use.press}>
        <EyeJewel state={state} looksAt={looksAt} />
      </JewelButton>
      {laid.map((hand) => (
        <LaidHand key={hand.seat} hand={hand} place={place} say={say} onPoint={setLooksAt} onTouch={(back, nth) => touch(hand, back, nth)} />
      ))}
      <div className="srOnly" role="status">{isArmed ? say?.("eyePick") : null}</div>
    </>
  );
}

function JewelButton({ ref, place: { at, isPhone }, state, say, onPress, children }: {
  readonly ref: RefObject<HTMLButtonElement | null>;
  readonly place: EyePlace;
  readonly state: JewelState;
  readonly say: TeamNewsTexts | null;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="eyeButton"
      data-phone={isPhone || undefined}
      style={{ left: at[0], top: at[1] }}
      aria-label={say?.("eyeButton")}
      aria-pressed={state === "armed"}
      // Not `disabled`: whoever has pressed with the keyboard would be nowhere on the page.
      aria-disabled={state === "wait" || state === "spent"}
      title={say?.(state === "spent" ? "eyeUsed" : "eyeButton")}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

/** On a phone, the avatars of whom one may be pressed. */
function useAskedBreathe(button: RefObject<HTMLButtonElement | null>, areAsked: boolean): void {
  useMotion(button, areAsked && crystalMoves(), (root) => {
    const asked = stageOf(root)!.querySelectorAll(".eyeAsks > .openPlayer");
    return [...asked].map((one) => breathes(one, { pseudoElement: "::before" }));
  });
}

/** The backs of one hand, each to be pressed. `onPoint` is told the way there from the button. */
function LaidHand({ hand, place, say, onPoint, onTouch }: {
  readonly hand: EyeHand;
  readonly place: EyePlace;
  readonly say: TeamNewsTexts | null;
  readonly onPoint: (way: Point) => void;
  readonly onTouch: (back: BackPlace, nth: number) => void;
}) {
  const { at, isPhone } = place;
  return backPlaces(hand, place).map((back, nth) => {
    const [x, y] = middleOf(back);
    return (
      <EyeTouch
        key={nth}
        hand={hand}
        back={back}
        isDrawn={isPhone}
        piece={nth}
        label={say?.("eyeBack", { nth: nth + 1, name: hand.name })}
        late={40 * nth + (isPhone ? 0 : 60 * (hand.side - 1))}
        onPoint={() => onPoint([x - at[0], y - at[1]])}
        onTouch={() => onTouch(back, nth)}
      />
    );
  });
}

function EyeJewel({ state, looksAt }: { readonly state: JewelState; readonly looksAt: Point }) {
  const root = useRef<HTMLSpanElement>(null);
  const jewel = useRef<Jewel | null>(null);
  useLayoutEffect(() => {
    const one = eyeJewel();
    jewel.current = one;
    root.current!.append(one.node);
    return () => {
      one.end();
      one.node.remove();
    };
  }, []);
  useLayoutEffect(() => jewel.current!.go(state), [state]);
  useLayoutEffect(() => jewel.current!.lookAt(looksAt), [looksAt]);
  return <span ref={root} className="eyeSocket" aria-hidden="true" />;
}

/** What waits to be pressed. */
const breathes = (light: Element, more: KeyframeAnimationOptions): Animation | undefined =>
  forever(light, [{ opacity: 1 }, { opacity: 0.55 }], 900, { direction: "alternate", easing: "ease-in-out", ...more });

const EDGE: CSSProperties = (() => {
  const { sheet, piece } = eyeCut("edge");
  return pieceStyle(sheet, piece);
})();

/** A back that may be opened: it answers with a light in its edges, `late` ms after the first of them. */
function EyeTouch({ hand, back, isDrawn, piece, label, late, onPoint, onTouch }: {
  readonly hand: EyeHand;
  readonly back: BackPlace;
  /** The table draws no backs of its own. */
  readonly isDrawn: boolean;
  readonly piece: number;
  readonly label: string | undefined;
  readonly late: number;
  readonly onPoint: () => void;
  readonly onTouch: () => void;
}) {
  const answer = useRef<HTMLSpanElement>(null);
  const { left, top, isLying, scale } = back;
  const [width, height] = sizeOf(isLying);
  useMotion(answer, crystalMoves(), (root) => {
    const [gleam, breath] = [root.querySelector(".answerGleam")!, root.querySelector(".answerBreath")!];
    return [
      once(root, [{ opacity: 0 }, { opacity: 1 }], 160, { delay: late, fill: "backwards" }),
      once(gleam, [{ transform: "translateX(-100%)" }, { transform: "translateX(100%)" }], 420, { delay: late, fill: "both", easing: "ease-out" }),
      breathes(breath, { delay: late + 420 })
    ];
  });
  return (
    <button type="button" className="eyeTouch" data-lying={isLying || undefined} style={{ left, top, width, height, scale }} aria-label={label} onPointerEnter={onPoint} onFocus={onPoint} onClick={onTouch}>
      {isDrawn ? <OfferedBack hand={hand} piece={piece} /> : null}
      <span ref={answer} className="eyeAnswer">
        <span className="answerWindow">
          <span className="answerGleam" />
        </span>
        <span className="answerBreath">
          <i style={EDGE} />
        </span>
      </span>
    </button>
  );
}

function OfferedBack({ hand: { look }, piece }: { readonly hand: EyeHand; readonly piece: number }) {
  return <HiddenTile orientation="vertical" back={look?.back} crest={useWornCrest(look)?.code} piece={piece} />;
}

/** On a phone, what a press on a player's avatar does while the Eye is in use: undefined where it opens their card, as ever. */
export function eyeAsks({ use, hands }: TableEye, seat: number): PlayerOpener | undefined {
  const hand = use?.state === "armed" && use.chosen === null ? hands.find((one) => one.seat === seat) : undefined;
  return hand && { onOpen: () => use!.choose(hand.seat), openLabel: hand.name };
}

const OWN = ".eyeButton, .eyeTouch, .eyeAsks > .openPlayer";

/** A press anywhere else, or Escape, only puts the Eye away: no tile is played by it, no bid is made and no window opens. `isTable`: the press may be meant for the game. */
function useAway(isArmed: boolean, putAway: () => void, isTable: boolean): void {
  const away = useRef(putAway);
  away.current = putAway;
  useEffect(() => {
    if (!isArmed) return undefined;
    const goes = (event: Event, isMeant: boolean): void => {
      if (isMeant) {
        event.preventDefault();
        event.stopPropagation();
      }
      away.current();
    };
    const pressed = (event: MouseEvent): void => {
      if (!(event.target instanceof Element && event.target.closest(OWN))) goes(event, isTable);
    };
    const keyed = (event: KeyboardEvent): void => {
      if (event.key === "Escape") goes(event, true);
    };
    // Before a window hears of them, which listens on the document.
    window.addEventListener("click", pressed, true);
    window.addEventListener("keydown", keyed, true);
    return () => {
      window.removeEventListener("click", pressed, true);
      window.removeEventListener("keydown", keyed, true);
    };
  }, [isArmed, isTable]);
}

/** The keyboard goes on to what is to be pressed next, and back to the button once that is gone. */
function useKeyboardsWay(button: RefObject<HTMLButtonElement | null>, isArmed: boolean, chosen: number | null): void {
  const wasArmed = useRef(false);
  useEffect(() => {
    const isOver = wasArmed.current && !isArmed;
    wasArmed.current = isArmed;
    const { activeElement } = document;
    const isNowhere = activeElement === null || activeElement === document.body;
    if (isArmed) stageOf(button.current!)?.querySelector<HTMLElement>(".eyeTouch, .eyeAsks > .openPlayer")?.focus({ preventScroll: true });
    else if (isOver && isNowhere) button.current?.focus({ preventScroll: true });
  }, [button, isArmed, chosen]);
}
