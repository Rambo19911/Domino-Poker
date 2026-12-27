"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

import { effectsAllowed } from "../../lib/effects/motion";
import { isInAir } from "../../lib/parcels/course";
import type { ParcelKind } from "../../lib/parcels/parcelKind";
import { useParcel, type ParcelRow } from "../../lib/parcels/useParcel";
import { numberFor } from "../../lib/text/numberFor";
import { Button } from "../ui/Button";
import { ParcelWords, type ParcelReward } from "./ParcelWords";

export type { ParcelItem, ParcelReward } from "./ParcelWords";

/** A button under a thing that came out. Whichever is pressed, the parcel then goes. */
export interface ParcelChoice {
  readonly label: string;
  readonly onChoose?: () => void;
}

export interface ParcelProps {
  readonly kind: ParcelKind;
  readonly reward: ParcelReward;
  /** What the button is called: "Open your reward: Daily task". */
  readonly label: string;
  /** The game's language: it says how the sum is written. */
  readonly localeCode: string;
  /** Where the coins fly to: the sum in the purse. It gives a little as they come in. */
  readonly purse: RefObject<HTMLElement | null>;
  /** The row it stands in with others: one of them opens at a time, and they stir by turns. */
  readonly row?: ParcelRow;
  /** How many more wait behind this one. */
  readonly more?: number;
  /** A window or a layer lies over it: nothing moves, and an opening ends at once. */
  readonly covered?: boolean;
  /** The first is the one most players want. With them it stays open until one is pressed. */
  readonly choices?: readonly ParcelChoice[];
  /**
   * Asks for what is in it, once for each time it is opened. It knocks until the answer is there and opens with that
   * instead of `reward`; with null it settles again and can be pressed anew. Without it, it holds what `reward` says.
   */
  readonly onPress?: () => Promise<ParcelReward | null>;
  /** Nothing came, and it stands in its place again. */
  readonly onSettled?: () => void;
  /** Its lid has jumped. Once. */
  readonly onOpened?: () => void;
  /** It has been seen and goes: its place is free. */
  readonly onLeaves?: () => void;
  /** So many of its coins are in the purse by now; the last time it is all of them. */
  readonly onArrived?: (coins: number) => void;
  /** All is over, and its place is free. A next one has a `key` of its own. */
  readonly onGone?: () => void;
}

const NO_CHOICES: readonly ParcelChoice[] = [];
/** The buttons come this long after the lid has jumped. */
const CHOICES_MS = 1_500;

const writtenIn = (localeCode: string, coins: number): string => `+${numberFor({ localeCode }, coins)}`;

/**
 * A reward that waits: a wrapped box that stirs now and then and opens at a press. It takes the place
 * it is put in (`.parcel`, as tall as `--parcel-tall`); what comes out of it is drawn over the window,
 * on a stage that is there only for the one that is open.
 */
export function Parcel({ kind, reward, label, localeCode, purse, row, more = 0, covered = false, choices = NO_CHOICES, onPress, onSettled, onOpened, onLeaves, onArrived, onGone }: ParcelProps) {
  const place = useRef<HTMLButtonElement | null>(null);
  const small = useRef<HTMLCanvasElement | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const air = useRef<HTMLCanvasElement | null>(null);
  const sum = useRef<HTMLSpanElement | null>(null);
  const counted = useRef(0);
  const { inside, ask } = useInside(reward, onPress);
  const ground = useGround(place);
  const { state, player } = useParcel(kind, { place, small, layer, air }, row, ground !== null, covered, {
    purse: () => purse.current,
    coins: () => inside().coins ?? 0,
    stays: () => choices.length > 0,
    onPress: ask,
    onSum: (coins) => {
      counted.current = coins;
      if (sum.current !== null) sum.current.textContent = writtenIn(localeCode, coins);
    },
    onSettled,
    onOpened,
    onLeaves,
    onArrived,
    onGone
  });
  useGoingByPress(state === "open", player);
  useFocusAsItSettles(state, place);

  return (
    <>
      <ParcelButton place={place} small={small} label={label} state={state} more={more} player={player} />
      {/* Read aloud once, and whole. */}
      <span className="srOnly" role="status">{speaks(state) ? spoken(inside(), localeCode) : ""}</span>
      {ground === null || !isInAir({ is: state })
        ? null
        : createPortal(
            <div ref={layer} className="parcelLayer" data-kind={kind} data-state={state} onClick={pressUnder}>
              <div className="parcelDark" />
              <canvas ref={air} aria-hidden="true" />
              {speaks(state) ? <ParcelWords reward={inside()} shown={writtenIn(localeCode, counted.current)} sum={sum} /> : null}
              {state === "open" ? <Choices choices={choices} onChosen={() => player.current?.leave()} /> : null}
            </div>,
            ground
          )}
    </>
  );
}

type State = ReturnType<typeof useParcel>["state"];
type Player = ReturnType<typeof useParcel>["player"];
const speaks = (state: State): boolean => state === "open" || state === "leaving";

/** The screen it stands on, for its colours: what lies over the window lies in it. Null until it is on the page. */
function useGround(place: RefObject<HTMLElement | null>): Element | null {
  const [ground, setGround] = useState<Element | null>(null);
  useEffect(() => setGround(place.current?.closest("main") ?? document.body), [place]);
  return ground;
}

/** What lies over the window lies over the other boxes too. One that is pressed there all the same is not to miss it. */
function pressUnder({ clientX, clientY, detail }: MouseEvent): void {
  const under = document.elementsFromPoint(clientX, clientY).find((element) => element.matches(".parcel"));
  under?.dispatchEvent(new window.MouseEvent("click", { bubbles: true, detail }));
}

/** What is in it: `reward`, until the answer to a press says it. */
function useInside(reward: ParcelReward, onPress: ParcelProps["onPress"]) {
  const given = useRef<ParcelReward | null>(null);
  const ask = async (): Promise<boolean> => {
    given.current = (await onPress?.()) ?? null;
    return given.current !== null;
  };
  return { inside: () => given.current ?? reward, ask: onPress && ask };
}

/** A press anywhere sends it on. */
function useGoingByPress(isOpen: boolean, player: Player): void {
  useEffect(() => {
    if (!isOpen) return undefined;
    const hurry = (): void => player.current?.hurry();
    window.addEventListener("click", hurry);
    return () => window.removeEventListener("click", hurry);
  }, [isOpen, player]);
}

/** The button is hidden while it is open. If it settles again, whoever pressed it goes on from there. */
function useFocusAsItSettles(state: State, place: RefObject<HTMLElement | null>): void {
  const before = useRef(state);
  useEffect(() => {
    // Without motion it is back at once, and never seen on its way.
    const settled = (before.current === "opening" || before.current === "settling") && state === "waiting";
    before.current = state;
    if (settled && document.activeElement === document.body) place.current?.focus({ preventScroll: true });
  }, [state, place]);
}

interface ParcelButtonProps {
  readonly place: RefObject<HTMLButtonElement | null>;
  readonly small: RefObject<HTMLCanvasElement | null>;
  readonly label: string;
  readonly state: State;
  readonly more: number;
  readonly player: Player;
}

function ParcelButton({ place, small, label, state, more, player }: ParcelButtonProps) {
  const come = (isNear: boolean): void => player.current?.come(isNear);
  // A finger does not hover.
  const point = (isNear: boolean) => ({ pointerType }: PointerEvent): void => (pointerType === "touch" ? undefined : come(isNear));
  return (
    <button
      ref={place}
      type="button"
      className="parcel"
      data-state={state}
      aria-label={label}
      disabled={state === "coming"}
      onClick={() => player.current?.press()}
      onPointerEnter={point(true)}
      onPointerLeave={point(false)}
      onFocus={({ currentTarget }) => (currentTarget.matches(":focus-visible") ? come(true) : undefined)}
      onBlur={() => come(false)}
    >
      <canvas ref={small} aria-hidden="true" />
      {more > 0 ? <b aria-hidden="true">{`+${more}`}</b> : null}
    </button>
  );
}

const spoken = ({ coins, item, why, note }: ParcelReward, localeCode: string): string =>
  [item?.name ?? writtenIn(localeCode, coins ?? 0), why, note].filter((line) => line !== undefined).join(". ");

function Choices({ choices, onChosen }: { readonly choices: readonly ParcelChoice[]; readonly onChosen: () => void }) {
  const row = useRef<HTMLDivElement | null>(null);
  const [come, setCome] = useState(() => !effectsAllowed());
  // What came is seen first.
  useEffect(() => {
    const timer = setTimeout(() => setCome(true), CHOICES_MS);
    return () => clearTimeout(timer);
  }, []);
  // The button that was pressed is gone: the keyboard goes on here.
  useEffect(() => {
    if (come) row.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [come]);
  if (!come || choices.length === 0) return null;
  return (
    <div ref={row} className="parcelChoices">
      {choices.map(({ label, onChoose }, nth) => (
        <Button
          key={label}
          variant={nth === 0 ? "primary" : "secondary"}
          onClick={() => {
            onChoose?.();
            onChosen();
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
