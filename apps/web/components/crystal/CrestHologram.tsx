"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { build, DEPTH, DUST, flare, FOOT, hover, LIT, RAYS, SETTING, SHEET, turnRound } from "../../lib/crystal/crestHologram";
import { askForHologram, hologramHere, type CrestPictures, type HologramPictures } from "../../lib/crystal/hologramPictures";
import { crystalMoves, quiet } from "../../lib/crystal/motion";
import { pieceStyle } from "../../lib/crystal/sheet";
import { useMotion } from "../../lib/crystal/useMotion";
import { useOneMore } from "../../lib/crystal/useOneMore";
import { onOpening } from "../../lib/slam/dealt";
import type { RoundSeen } from "../../lib/store/tableEmblem";

const NO_ROUND: RoundSeen = { isOver: false };

interface CrestHologramProps {
  /** The code of the crest that stands in the light; null: none does. Another one is another hologram. */
  readonly crest: string | null;
  readonly className: string;
  readonly style?: CSSProperties | undefined;
  /** It builds itself as soon as it is here. At a table it does as that opens. */
  readonly opens?: boolean | undefined;
  readonly round?: RoundSeen | undefined;
  readonly onHere: () => void;
}

/**
 * What the crystal of a team opens for the middle of a table: the crest of the team, standing in light. What of it gives way
 * to the tiles on it the stylesheet says (crest-hologram.css), which sees them lie there.
 */
export function CrestHologram({ crest, className, style, opens = false, round = NO_ROUND, onHere }: CrestHologramProps) {
  const root = useRef<HTMLDivElement>(null);
  const hologram = useHologram(crest);
  const moves = crystalMoves() && hologram !== null;
  useRoundMotions(root, moves, opens, round);

  const tellHere = useEffectEvent(onHere);
  const isHere = hologram !== null;
  useLayoutEffect(() => {
    if (!isHere) return undefined;
    tellHere();
    const all = root.current!;
    return () => quiet(all);
  }, [isHere]);

  if (hologram === null) return null;
  return (
    <div ref={root} className={`${className} crestHologram`} data-off={round.isToOpen || undefined} data-over={round.isOver || undefined} style={style} aria-hidden="true">
      <div className="holo">
        <Setting moves={moves} />
        <div className="holoFoot"><Piece of={FOOT} /></div>
        <div className="holoLit"><Piece of={LIT} /></div>
        <div className="holoLight">
          <div className="holoCone">
            <i className="holoHalo" />
            {RAYS.map((rays, nth) => <div key={nth} className="holoRays"><Piece of={rays} /></div>)}
          </div>
        </div>
        <div className="holoDust">
          <div className="holoSpecks"><Piece of={DUST} /></div>
        </div>
        {hologram.crest === null ? null : <Crest of={hologram.crest} moves={moves} />}
        <i className="holoFlash" />
        <Felt />
      </div>
    </div>
  );
}

/** What it does without end, and what it answers the table with. */
function useRoundMotions(root: RefObject<HTMLElement | null>, moves: boolean, opens: boolean, { tricks, isOver }: RoundSeen): void {
  const [isOpening, setIsOpening] = useState(opens);
  useLayoutEffect(() => onOpening(() => setIsOpening(true)), []);
  useMotion(root, moves, hover);
  useMotion(root, moves && isOpening, build);
  useOneMore(tricks, () => void (moves && flare(root.current!)));
  useOneMore(Number(isOver), () => void (moves && turnRound(root.current!)));
}

/** Null until it can be drawn. What does not come is not drawn at this table. */
function useHologram(crest: string | null): HologramPictures | null {
  const [hologram, setHologram] = useState(() => hologramHere(crest) ?? null);
  useEffect(() => {
    askForHologram(crest).then(
      (here) => setHologram((last) => last ?? here),
      () => undefined
    );
  }, [crest]);
  return hologram;
}

const Piece = ({ of }: { readonly of: Parameters<typeof pieceStyle>[1] }) => <i style={pieceStyle(SHEET, of)} />;

/** The ring of stones, and the light that goes round it. */
const Setting = ({ moves }: { readonly moves: boolean }) => (
  <div className="holoSetting">
    <Piece of={SETTING} />
    {moves ? (
      <div className="holoRun">
        <div><Piece of={SETTING} /></div>
      </div>
    ) : null}
  </div>
);

/** Its layers one behind the other, in a window that opens from below as it builds itself. */
function Crest({ of: pictures, moves }: { readonly of: CrestPictures; readonly moves: boolean }) {
  return (
    <div className="holoCrest">
      <div className="holoWindow">
        <div className="holoBuilt">
          <div className="holoTurn">
            <div className="holoSpin">
              {DEPTH.map(({ part, z, isSide }) =>
                pictures[part] === null ? null : <i key={z} className="holoLayer" data-side={isSide || undefined} style={{ backgroundImage: `url(${pictures[part]})`, transform: `translateZ(${z}px)` }} />
              )}
              {moves ? (
                <div className="holoLines" style={{ "--holo-frame": `url(${pictures.frame})`, "--holo-field": `url(${pictures.field})` } as CSSProperties}>
                  <i className="holoFine" />
                  <i className="holoBand" />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <i className="holoEdge" />
    </div>
  );
}

/** Where tiles lie on the medallion it is plain felt again: some are seen through, and light would be read as their pips. On a phone each tile has its own place. */
function Felt() {
  return (
    <>
      <i className="holoUnder" />
      {(["S", "W", "N", "E"] as const).map((slot) => <i key={slot} className="holoBed" data-slot={slot} />)}
      <i className="holoSaid" />
    </>
  );
}
