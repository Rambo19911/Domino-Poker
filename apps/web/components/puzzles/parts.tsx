"use client";

import { tileLabel, type DominoTile } from "@domino-poker/core";
import { useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";

import { analystTexts } from "../../lib/analyst/texts";
import type { Locale } from "../../lib/i18n";
import type { TileChoice } from "../../lib/tileLook";
import { highOf, onPlate, TILE, type Column, type Spot, type Stage } from "../../lib/puzzles/layout";
import { lacquerOf, pictureOf, type PictureName } from "../../lib/puzzles/pictures";
import { DominoTileView } from "../DominoTileView";

/** A picture whose lacquer takes the colour of the look, as that of the decor does (decor.css). */
export const Drawn = ({ name, className = "" }: { readonly name: PictureName; readonly className?: string }) => (
  <span className={`pzDrawn ${className}`} aria-hidden="true">
    <img src={pictureOf(name)} alt="" draggable={false} />
    <i className="decorLacquer" style={{ maskImage: `url("${lacquerOf(name)}")` }} />
  </span>
);

/** The stage with what stands on it. It is made to fit as a whole. `onPress`: also of what lies beside everything on it. */
export const StageFrame = ({ stage, label, onPress, children }: { readonly stage: Stage; readonly label?: string; readonly onPress?: (event: MouseEvent) => void; readonly children: ReactNode }) => (
  <div className="pzScene" style={{ "--stage-w": `${stage.w}px`, "--stage-h": `${stage.h}px` } as CSSProperties}>
    <div className="pzStage" role="group" aria-label={label} onClick={onPress}>
      <Drawn className="pzGround" name={stage.picture} />
      {children}
    </div>
  </div>
);

/** `open`: it can be chosen. `off`: the rules do not allow it. `lit`: it is the best. `calm`: it steps back beside that one. */
export type TileState = "open" | "off" | "lit" | "calm";

/** A tile in words, with the number it was led by where the tile alone does not say it. */
export const calledLabel = (tile: DominoTile, number: number | null): string => `${tileLabel(tile)}${number === null ? "" : ` (${number})`}`;

interface StandingTileProps {
  readonly tile: DominoTile;
  readonly at: Spot;
  readonly label: string;
  /** What its player chose for it. */
  readonly look?: TileChoice | undefined;
  readonly state?: TileState | undefined;
  readonly isGone?: boolean;
  /** The number it was led by, where the tile alone does not say it. */
  readonly number?: number | null | undefined;
  /** On its way up it goes with its column, and takes as long. */
  readonly risesFor?: number | undefined;
  readonly button?: { readonly ref?: Ref<HTMLButtonElement> | undefined; readonly isPicked: boolean; readonly isExpanded: boolean | undefined; readonly onPick: (() => void) | null };
}

/** One tile on its foot: a single transform moves it. One of the player's own is a button, and stays the same one when it can no longer be pressed, or the keyboard would lose its place. */
export function StandingTile({ tile, at, label, look, state, isGone = false, number, risesFor, button }: StandingTileProps) {
  const scale = at.w / TILE.w;
  const shared = {
    className: "pzBody",
    "data-state": state,
    "data-rises": risesFor === undefined ? undefined : "",
    style: { transform: `translate(${at.x - TILE.w / 2}px, ${at.y - TILE.h}px) scale(${scale})`, opacity: isGone ? 0 : 1, "--body-scale": scale, "--rise": `${risesFor ?? 0}ms` } as CSSProperties
  };
  const drawn = <OnFoot tile={tile} look={look} state={state} number={number} />;
  if (button === undefined) {
    return (
      <span {...shared} role="img" aria-label={label} aria-hidden={isGone || undefined}>
        {drawn}
      </span>
    );
  }
  const { ref, isPicked, isExpanded, onPick } = button;
  return (
    <button {...shared} ref={ref} type="button" aria-label={label} aria-expanded={isExpanded} aria-disabled={onPick === null} tabIndex={onPick === null ? -1 : 0} data-picked={isPicked || undefined} onClick={onPick ?? undefined}>
      {drawn}
    </button>
  );
}

const OnFoot = ({ tile, look, state, number }: Pick<StandingTileProps, "tile" | "look" | "state" | "number">) => (
  <>
    <i className="pzShadow" />
    <span className="pzTile" aria-hidden="true">
      <DominoTileView tile={tile} isPlayable={state !== "off"} look={look} />
    </span>
    {number == null ? null : (
      <b className="pzCalled" aria-hidden="true">
        {number}
      </b>
    )}
  </>
);

/** A place in the trick where no tile lies yet. */
export const EmptyPlace = ({ at: { x, y, w }, isOwn, isGone }: { readonly at: Spot; readonly isOwn: boolean; readonly isGone: boolean }) => (
  <i className="pzPlace" data-own={isOwn || undefined} data-gone={isGone || undefined} style={{ left: x - w / 2, top: y - highOf(w), width: w, height: highOf(w) }} />
);

/** Comes up out of the platform once it has a time to rise for. What is still under it is cut off along the round of its foot. */
export function RisingColumn({ column: { x, w, high }, shelf, risesFor, isBest, children }: { readonly column: Column; readonly shelf: number; readonly risesFor: number | undefined; readonly isBest: boolean; readonly children: ReactNode }) {
  const foot = w * 0.1;
  return (
    <span className="pzWell" aria-hidden="true" style={{ left: x - w / 2, width: w, height: shelf + foot, "--foot": `${foot * 2}px`, "--col": `${w}px` } as CSSProperties}>
      <span className="pzColumn" data-best={isBest || undefined} style={{ transform: `translateY(${risesFor === undefined ? 0 : -high - foot}px)`, "--rise": `${risesFor ?? 0}ms` } as CSSProperties}>
        <Drawn name="column" />
        <span className="pzTold">{children}</span>
      </span>
    </span>
  );
}

/** What falls on the best tile from behind. */
export const Light = ({ column, stage: { shelf, answer } }: { readonly column: Column; readonly stage: Stage }) => (
  <i className="pzLight" style={{ left: column.x, top: shelf - onPlate(column) - highOf(answer.w) / 2, width: answer.w * 3.8 }} />
);

export const RightSign = ({ isRight, isLarge = false }: { readonly isRight: boolean; readonly isLarge?: boolean }) => (
  <svg className="pzSign" data-right={isRight || undefined} data-large={isLarge || undefined} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="11" />
    <path d={isRight ? "M6.8 12.6l3.5 3.6 7-7.8" : "M8 8l8 8M16 8l-8 8"} />
  </svg>
);

/** What did not come from the server, or did not reach it. */
export const Trouble = ({ what, locale }: { readonly what: "failed" | "loadFailed"; readonly locale: Locale }) => (
  <p className="pzNote" role="alert">
    {analystTexts(locale)(what)}
  </p>
);

interface NumbersProps {
  readonly label: string;
  readonly ways: readonly { readonly choice: number; readonly number: number | null }[];
  /** Its middle and its top. */
  readonly at: Pick<Spot, "x" | "y">;
  readonly onChoose: (choice: number) => void;
  readonly onClose: () => void;
}

/** A tile that may be led by either of its numbers: which one. */
export function Numbers({ label, ways, at, onChoose, onClose }: NumbersProps) {
  const group = useRef<HTMLSpanElement>(null);
  useEffect(() => group.current!.querySelector("button")!.focus({ preventScroll: true }), []);
  useEffect(() => {
    // On the page's window, for the dialog around it hears the keys on the document: Escape is to put away the numbers alone.
    const hear = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", hear, true);
    return () => window.removeEventListener("keydown", hear, true);
  }, [onClose]);
  return (
    <span ref={group} className="pzNumbers" role="group" aria-label={label} style={{ left: at.x, top: at.y }}>
      {ways.map(({ choice, number }) => (
        <button key={choice} type="button" onClick={() => onChoose(choice)}>
          {number}
        </button>
      ))}
    </span>
  );
}
