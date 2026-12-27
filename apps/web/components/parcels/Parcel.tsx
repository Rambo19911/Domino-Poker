"use client";

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

import { effectsAllowed } from "../../lib/effects/motion";
import type { ParcelKind } from "../../lib/parcels/parcelKind";
import { useParcel } from "../../lib/parcels/useParcel";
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
  /** How many more wait behind this one. */
  readonly more?: number;
  /** A window or a layer lies over it: nothing moves, and an opening ends at once. */
  readonly covered?: boolean;
  /** The first is the one most players want. With them it stays open until one is pressed. */
  readonly choices?: readonly ParcelChoice[];
  /** Its lid has jumped. Once. */
  readonly onOpened?: () => void;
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
 * it is put in (`.parcel`, as tall as `--parcel-tall`); what comes out of it is drawn over the window.
 */
export function Parcel({ kind, reward, label, localeCode, purse, more = 0, covered = false, choices = NO_CHOICES, onOpened, onArrived, onGone }: ParcelProps) {
  const place = useRef<HTMLButtonElement | null>(null);
  const small = useRef<HTMLCanvasElement | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const air = useRef<HTMLCanvasElement | null>(null);
  const sum = useRef<HTMLSpanElement | null>(null);
  const counted = useRef(0);
  const ground = useGround(place);
  const { state, player } = useParcel(kind, { place, small, layer, air }, ground !== null, covered, {
    purse: () => purse.current,
    coins: () => reward.coins ?? 0,
    onSum: (coins) => {
      counted.current = coins;
      if (sum.current !== null) sum.current.textContent = writtenIn(localeCode, coins);
    },
    onOpened,
    onArrived,
    onGone
  });
  useGoingByPress(state === "open" && choices.length === 0, player);

  return (
    <>
      <ParcelButton place={place} small={small} label={label} state={state} more={more} player={player} />
      {/* Read aloud once, and whole. */}
      <span className="srOnly" role="status">{speaks(state) ? spoken(reward, localeCode) : ""}</span>
      {ground === null
        ? null
        : createPortal(
            <div ref={layer} className="parcelLayer" data-kind={kind} data-state={state}>
              <div className="parcelDark" />
              <canvas ref={air} aria-hidden="true" />
              {speaks(state) ? <ParcelWords reward={reward} shown={writtenIn(localeCode, counted.current)} sum={sum} /> : null}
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

/** Without buttons to choose from, a press anywhere sends it on. */
function useGoingByPress(goes: boolean, player: Player): void {
  useEffect(() => {
    if (!goes) return undefined;
    const hurry = (): void => player.current?.hurry();
    window.addEventListener("click", hurry);
    return () => window.removeEventListener("click", hurry);
  }, [goes, player]);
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
