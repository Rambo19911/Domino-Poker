"use client";

import { useContext, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

import { CALM, glow, LIT, SHEET, shine, SPARK, sparkRound } from "../../lib/crystal/crystalPlate";
import { crystalMoves, quiet } from "../../lib/crystal/motion";
import { pieceStyle, type Piece } from "../../lib/crystal/sheet";
import { useMotion } from "../../lib/crystal/useMotion";
import { TileDown } from "../../lib/slam/useLanding";

/** What the plate of a player at a table answers. */
export interface AtTable {
  readonly isTurn: boolean;
  /** The tricks they have won this round; undefined in a game without any. */
  readonly tricks: number | undefined;
}

interface Where {
  /** Missing: it lies still. */
  readonly atTable?: AtTable;
}

/** The nameplate that a team's crystal opens, behind the words of the element it is put into (`PlayerName`, `PlayerAvatar`). */
export function CrystalPlate({ atTable }: Where) {
  return (
    <span className="crystalPlate" aria-hidden="true">
      <Stone of={CALM_STYLES} />
      {atTable === undefined ? null : <Light {...atTable} />}
      <span className="crystalPlateGround" />
    </span>
  );
}

/** With the words on it. It reaches out of their box, so they are cut off in one of their own where they are too long. */
export function OnCrystalPlate({ children, ...where }: Where & { readonly children: ReactNode }) {
  return (
    <>
      <CrystalPlate {...where} />
      <span className="crystalPlateName">{children}</span>
    </>
  );
}

type Part = keyof typeof CALM;
type Styles = Readonly<Record<Part, CSSProperties>>;
/** Where a part lies along the plate the stylesheet says, and how long the middle is the name. */
const alongPlate = (piece: Piece): CSSProperties => ({ ...pieceStyle(SHEET, piece), left: undefined });
const stylesOf = ({ middle, left, right }: typeof CALM): Styles => ({ middle: { ...alongPlate(middle), width: undefined }, left: alongPlate(left), right: alongPlate(right) });
const [CALM_STYLES, LIT_STYLES] = [stylesOf(CALM), stylesOf(LIT)];
const SPARK_STYLE = pieceStyle(SHEET, SPARK);

function Stone({ of: { middle, left, right } }: { readonly of: Styles }) {
  return (
    <>
      <i className="crystalPlateMiddle" style={middle} />
      <i className="crystalPlateLeft" style={left} />
      <i className="crystalPlateRight" style={right} />
    </>
  );
}

/** The stone as it is lit from within, and the light that goes along it. */
function Light({ isTurn, tricks }: AtTable) {
  const core = useRef<HTMLSpanElement>(null);
  const plate = useRef<HTMLElement>(null);
  const moves = crystalMoves();
  // Before the motions, which begin in it.
  useLayoutEffect(() => {
    const whole = core.current!.parentElement!;
    plate.current = whole;
    return () => quiet(whole);
  }, []);
  useMotion(plate, moves, shine);
  useMotion(plate, moves && isTurn, glow);
  useTrick(plate, tricks, moves);
  return (
    <>
      <span ref={core} className="crystalPlateCore" data-lit={isTurn || undefined}>
        <Stone of={LIT_STYLES} />
      </span>
      {moves ? (
        <>
          <span className="crystalPlateLight">
            <span className="crystalPlateLit">
              <Stone of={LIT_STYLES} />
            </span>
          </span>
          <i className="crystalPlateSpark" style={SPARK_STYLE} />
        </>
      ) : null}
    </>
  );
}

/** One trick more, once the tile that took it has hit the table. */
function useTrick(plate: RefObject<HTMLElement | null>, tricks: number | undefined, moves: boolean): void {
  const seen = useRef(tricks);
  const isDown = useContext(TileDown);
  useLayoutEffect(() => {
    if (!isDown) return;
    const isWon = (tricks ?? 0) > (seen.current ?? 0);
    seen.current = tricks;
    if (isWon && moves) sparkRound(plate.current!);
  }, [plate, tricks, isDown, moves]);
}
