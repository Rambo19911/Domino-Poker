"use client";

import { useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { cloudStands, CLOUDS, drift, flare, gather } from "../../lib/crystal/livingCrystal";
import { crystalMoves } from "../../lib/crystal/motion";
import { useMotion } from "../../lib/crystal/useMotion";
import { stageOf, tilesOn } from "../../lib/slam/tableTiles";
import { TileDown } from "../../lib/slam/useLanding";
import { LIVING_PICTURES } from "../../lib/store/shopArt";
import type { TileMaterial } from "../../lib/tileLook";

const pictured = (src: string) => ({ backgroundImage: `url(${src})` });
const [GATHER, GLASS, FACE] = [pictured(LIVING_PICTURES.gather), pictured(LIVING_PICTURES.glass), pictured(LIVING_PICTURES.face)];

/** As long as the light of a tile takes to go out over its picture (`tiles.css`). */
const GOES_MS = 700;

/**
 * What lives in a tile of Living Crystal, under its pips: nothing for a tile of another material. `isAlive`: false where many
 * of them lie, or small ones: there the material is a picture, as every other is.
 */
export function LivingStone({ of: material, isAlive = true }: { readonly of: TileMaterial | undefined; readonly isAlive?: boolean }) {
  const isHere = useLasting(isAlive, GOES_MS);
  const light = material?.light;
  return light === undefined || !isHere ? null : <Stone light={light} goes={!isAlive} />;
}

function Stone({ light, goes }: { readonly light: number; readonly goes: boolean }) {
  const root = useRef<HTMLSpanElement>(null);
  const moves = crystalMoves();
  useMotion(root, moves, (stone) => drift(stone, light), light);
  useLayoutEffect(() => (moves ? gather(root.current!) : undefined), [moves]);
  useFlare(root, moves);
  return (
    <span ref={root} className="livingInside" data-goes={goes || undefined} aria-hidden="true">
      <span className="livingSmoke">
        {CLOUDS.map(({ picture }, nth) => (
          <i key={picture} className="livingCloud" style={{ ...pictured(picture), transform: cloudStands(light, nth) }} />
        ))}
      </span>
      <span className="livingPull">
        <i className="livingGather" style={GATHER} />
      </span>
      <span className="livingGlass">
        <i className="livingClefts" style={GLASS} />
        <i className="livingFace" style={FACE} />
      </span>
    </span>
  );
}

/** It flares as it comes down on the table: a tile that lay there as the table was drawn has done so before, and one in a hand never does. */
function useFlare(root: RefObject<HTMLElement | null>, isOn: boolean): void {
  const isDown = useContext(TileDown);
  const isToCome = useRef(!isDown);
  useLayoutEffect(() => {
    if (!isDown || !isToCome.current) return;
    isToCome.current = false;
    if (isOn && isOnTable(root.current!)) flare(root.current!);
  }, [root, isOn, isDown]);
}

function isOnTable(stone: HTMLElement): boolean {
  const stage = stageOf(stone);
  return stage !== null && tilesOn(stage).trick.includes(stone.parentElement!);
}

/** True as long as `isOn` is, and for `ms` more. */
function useLasting(isOn: boolean, ms: number): boolean {
  const [isHere, setIsHere] = useState(isOn);
  if (isOn && !isHere) setIsHere(true);
  useEffect(() => {
    if (isOn) return undefined;
    const over = setTimeout(() => setIsHere(false), ms);
    return () => clearTimeout(over);
  }, [isOn, ms]);
  return isHere;
}
