"use client";

import { useRef, useState, type ReactNode } from "react";

import { circle, CRYSTALS, glow, live, PATHS, RING, wave } from "../../lib/crystal/livingFrame";
import { crystalMoves } from "../../lib/crystal/motion";
import { useHere } from "../../lib/crystal/useHere";
import { useMotion } from "../../lib/crystal/useMotion";
import { useOneMore } from "../../lib/crystal/useOneMore";
import { LIVING_FRAME_PIECES } from "../../lib/store/shopArt";
import type { AtTable } from "./CrystalPlate";

interface LivingFrameProps extends AtTable {
  /** Of the frame's picture: it says whose turn it is, who deals and the like. */
  readonly className: string;
  /** That picture. It stands for the frame until its pieces have come, and for who wants less motion. */
  readonly still: ReactNode;
  /** The player's face, in the frame's opening. */
  readonly children: ReactNode;
}

/** The frame that a team's crystal opens: it lives. Its sizes are those of the frame's picture (avatar-badge.css). */
export function LivingFrame({ className, still, children, ...atTable }: LivingFrameProps) {
  const moves = crystalMoves();
  const isAlive = useHere(LIVING_FRAME_PIECES, moves) && moves;
  return (
    <>
      {isAlive ? <span className={`${className} livingPart`} aria-hidden="true"><Path of="behind" /></span> : null}
      {children}
      {isAlive ? <Alive className={className} {...atTable} /> : still}
    </>
  );
}

function Alive({ className, isTurn, tricks }: AtTable & Pick<LivingFrameProps, "className">) {
  const root = useRef<HTMLSpanElement>(null);
  const [waves, setWaves] = useState(0);
  useOneMore(tricks, () => setWaves((last) => last + 1));
  useMotion(root, true, live);
  useMotion(root, isTurn, glow);
  useMotion(root, waves > 0, wave, waves);
  return (
    <span ref={root} className={`${className} livingPart livingFrame`} aria-hidden="true">
      {CROWN}
      <Path of="before" />
    </span>
  );
}

/** The crystals and the ring they stand on. Each has its light three times, one for each motion of it: what goes round, the turn, and a trick won. */
const CROWN = (
  <>
    {CRYSTALS.map(({ calm, lit, place }) => (
      <span key={place.rotate} className="livingCrystal" style={place}>
        <span className="livingBreath">
          <i style={calm} />
          <i className="livingGlint" style={lit} />
          <span className="livingLight"><i style={lit} /></span>
          <i className="livingFlash" style={lit} />
        </span>
      </span>
    ))}
    <i style={RING} />
  </>
);

/** Splinters on their way round the face. */
function Path({ of }: { readonly of: keyof typeof PATHS }) {
  const root = useRef<HTMLSpanElement>(null);
  const path = PATHS[of];
  useMotion(root, true, (splinters) => circle(splinters, path.circle));
  return (
    <span className="livingOrbit" style={{ transform: path.lean }}>
      <span ref={root}>
        {path.splinters.map((splinter) => <i key={splinter.transform} className="livingSplinter" style={splinter} />)}
      </span>
    </span>
  );
}
