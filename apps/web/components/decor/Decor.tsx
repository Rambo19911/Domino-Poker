import type { SeasonId } from "@domino-poker/shared";
import { useCallback, useId, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import { boxIn, CORNERS, PLACES, scaleIn, TILES, type Box, type Corner, type ObjectName, type Piece, type Place, type PlaceName, type Rays, type Size } from "../../lib/decor/places";
import { still } from "../../lib/still";
import { isSoldTheme, type ThemeId } from "../../lib/theme";
import { useTheme } from "../../lib/useTheme";

interface DecorProps {
  readonly place: PlaceName;
  /** The list in front of it has something in it: the decor steps back. While that is not known yet, draw no decor. */
  readonly full: boolean;
}

/**
 * What stands behind a screen's content. It takes no part in the layout: put it into a region that does not
 * scroll and has `position: relative; isolation: isolate`, and it lies behind everything there.
 */
export function Decor({ place, full }: DecorProps) {
  const hasRoom = useMedia(PLACES[place].from);
  const look = lookOf(useTheme());
  const isEmpty = PLACES[place].pieces.length === 0 && cornersOf(place, look).length === 0;
  // The key: another place, or another look, has other pictures, and they come in anew.
  return hasRoom && !isEmpty && <Scene key={`${place} ${look}`} place={place} look={look} full={full} />;
}

/** Whose pictures are drawn. A season has its own of everything; the other themes give their colour to those of the standard look. */
type Look = "base" | SeasonId;
const lookOf = (theme: ThemeId): Look => (theme === "default" || isSoldTheme(theme) ? "base" : theme);
const cornersOf = (place: PlaceName, look: Look): readonly Corner[] => (look === "base" ? [] : (CORNERS[place] ?? []));

function Scene({ place, look, full }: DecorProps & { readonly look: Look }) {
  const { region, pieces, below = 0 }: Place = PLACES[place];
  const [size, setSize] = useState<Size>();
  const isHidden = usePageHidden();
  const measure = useCallback((element: HTMLDivElement) => {
    // The size before any transform: a scene that is scaled as a whole scales its decor along.
    const observer = new ResizeObserver(([entry]) => setSize([entry!.contentRect.width, entry!.contentRect.height]));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={measure} className="decor" data-place={place} data-look={look} data-motion={still() ? "off" : isHidden ? "paused" : "on"} style={{ bottom: -below, paddingBottom: below }} aria-hidden="true">
      {size && pieces.map((piece, index) => <PieceInPlace key={index} look={look} piece={piece} box={boxIn(region, size, piece)} strength={full ? piece.full : piece.opacity} index={index} />)}
      {size && cornersOf(place, look).filter(({ least = 0 }) => size[0] >= least).map((corner, index) => <CornerPicture key={index} look={look} corner={corner} scale={scaleIn(region, size)} gone={full && corner.yields === true} />)}
    </div>
  );
}

/** The side of it that is cut lies on the region's edge. `--picture`: its outline, for the light that the season's stylesheet puts on it. */
function CornerPicture({ look, corner: { picture, side, width, under = 0 }, scale, gone }: { readonly look: Look; readonly corner: Corner; readonly scale: number; readonly gone: boolean }) {
  const [isThere, setThere] = useState(false);
  const isMirrored = (picture === "bottom") === (side === "right");
  const place = { width: width * scale, [picture]: under * scale, [side]: 0, opacity: isThere && !gone ? 1 : 0, "--picture": urlOf(look, picture) } as CSSProperties;
  return (
    <div className="decorCorner" data-flip={isMirrored || undefined} style={place}>
      <img {...FILE} src={fileOf(look, picture)} onLoad={() => setThere(true)} />
    </div>
  );
}

interface PieceProps {
  readonly look: Look;
  readonly piece: Piece;
  readonly box: Box;
  readonly strength: number;
  readonly index: number;
}

function PieceInPlace({ look, piece, box: { x, y, width, height }, strength, index }: PieceProps) {
  return (
    <div
      className="decorPiece"
      data-kind={piece.kind}
      data-colour={"colour" in piece ? piece.colour : undefined}
      data-flip={"flip" in piece ? piece.flip : undefined}
      style={{ left: x, top: y, width, height, opacity: strength, ...startingAt(index * 2.3) }}
    >
      {drawingOf(piece, width, look)}
    </div>
  );
}

function drawingOf(piece: Piece, width: number, look: Look): ReactNode {
  switch (piece.kind) {
    case "object":
      return (
        <>
          <Picture look={look} name={piece.name} tint={piece.tint} />
          <i className="decorWave" style={{ maskImage: urlOf(look, piece.name) }} />
        </>
      );
    case "tiles":
      return TILES.map(([left, top, size], index) => (
        <div key={index} className="decorTile" style={{ left: left * width, top: top * width, width: size * width, height: size * width, ...startingAt(index * 2.9), ...FLOATS[index] }}>
          <Picture look={look} name={`drift-${index}`} />
        </div>
      ));
    case "sparks":
      return piece.at.map(([x, y, reach], index) => <Spark key={index} x={x} y={y} reach={reach} scale={width / piece.width} index={index} />);
    case "rays":
      return <SunRays {...piece} width={piece.width} />;
    case "line":
      return <Line width={piece.width} />;
    case "arch":
      return <Arch width={piece.width} height={piece.height} />;
    case "ghostTree":
      return <TreeToCome />;
    case "glow":
      return <i className="decorGlow" />;
    case "beam":
      return <i className="decorBeam" />;
  }
}

/** A motion that never stops begins in its middle, so that no two pieces go in step. */
const startingAt = (seconds: number): CSSProperties => ({ "--decor-wait": `${-seconds}s` }) as CSSProperties;

/** How long each loose tile floats up and down, and how far it turns: every other one the other way. */
const FLOATS = TILES.map((_, index) => ({ "--decor-takes": `${9 + index * 1.7}s`, "--decor-turn": `${(index % 2 === 0 ? 1 : -1) * (4 + index)}deg` }) as CSSProperties);

type PictureName = ObjectName | `drift-${number}`;
type FileName = PictureName | `${PictureName}-lacquer` | Corner["picture"];

const fileOf = (look: Look, name: FileName): string => `/assets/decor/${look}/${name}.avif`;
const urlOf = (look: Look, name: FileName): string => `url("${fileOf(look, name)}")`;

/** `anonymous`, as a mask is asked for: so a file comes once for both. */
const FILE = { alt: "", crossOrigin: "anonymous", decoding: "async", fetchPriority: "low" } as const;

/**
 * A picture whose lacquer takes the colour of the screen; a season's is drawn in its own colours. It comes in once
 * all its files are there, or it would be seen in the wrong colour first; without one of them its place stays empty.
 */
function Picture({ look, name, tint }: { readonly look: Look; readonly name: PictureName; readonly tint?: "danger" | undefined }) {
  const [come, setCome] = useState(0);
  const hasLacquer = look === "base";
  const comes = (): void => setCome((before) => before + 1);
  const file = { ...FILE, onLoad: comes };
  return (
    <div className="decorPicture" data-ready={come === (hasLacquer ? 2 : 1) || undefined}>
      <img {...file} src={fileOf(look, name)} />
      {hasLacquer && (
        <>
          <img {...file} src={fileOf(look, `${name}-lacquer`)} hidden />
          <i className="decorLacquer" data-tint={tint} style={{ maskImage: urlOf(look, `${name}-lacquer`) }} />
        </>
      )}
    </div>
  );
}

interface SparkProps {
  readonly x: number;
  readonly y: number;
  readonly reach: number;
  readonly scale: number;
  readonly index: number;
}

/** A drawing of its own: the graphics card can not move a part of a drawing. */
function Spark({ x, y, reach, scale, index }: SparkProps) {
  const size = 2 * reach * scale;
  return (
    <svg className="decorSpark" viewBox="-10 -10 20 20" style={{ left: (x - reach) * scale, top: (y - reach) * scale, width: size, height: size, ...startingAt(index * 0.9) }}>
      <path d="M0-10Q.8-.8 10 0 .8.8 0 10-.8.8-10 0-.8-.8 0-10" />
    </svg>
  );
}

const round = (value: number): number => Math.round(value * 10) / 10;

function SunRays({ width, from, to, count, inner, arcs }: Rays & { readonly width: number }) {
  const light = useId();
  const long = width / 2;
  const step = (to - from) / (count - 1);
  const at = (degrees: number, part: number): string => {
    const angle = (degrees * Math.PI) / 180;
    return `${round(long + Math.cos(angle) * long * part)} ${round(long + Math.sin(angle) * long * part)}`;
  };
  const angles = Array.from({ length: count }, (_, index) => from + step * index);
  const ray = (part: number) => (angle: number): string => `M${at(angle, inner)}L${at(angle, part)}`;
  const wedge = (angle: number): string => `M${at(angle, inner)}L${at(angle - step * 0.22, 1)}L${at(angle + step * 0.22, 1)}Z`;
  const arc = (_: unknown, index: number): string => {
    const part = inner + 0.02 + index * 0.025;
    const radius = round(long * part);
    return `M${at(from, part)}A${radius} ${radius} 0 0 1 ${at(to, part)}`;
  };
  const every = (rest: 0 | 1): readonly number[] => angles.filter((_, index) => index % 2 === rest);
  return (
    <svg className="decorRays" viewBox={`0 0 ${width} ${width}`} fill="none">
      <radialGradient id={light} gradientUnits="userSpaceOnUse" cx={long} cy={long} r={long}>
        <stop stopColor="currentColor" />
        <stop offset="0.45" stopColor="currentColor" stopOpacity="0.45" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </radialGradient>
      <path d={every(0).map(wedge).join("")} fill={`url(#${light})`} fillOpacity="0.34" />
      <path d={every(0).map(ray(1)).join("")} stroke={`url(#${light})`} strokeWidth="1.4" />
      <path d={every(1).map(ray(0.72)).join("")} stroke={`url(#${light})`} />
      <path d={Array.from({ length: arcs }, arc).join("")} stroke="currentColor" strokeOpacity="0.6" />
    </svg>
  );
}

/** The metal of a screen's lines: that of its corners (window-frame.css). */
const METAL = "var(--frame-line, var(--coin))";

/** A dividing line that thins out at both ends, with a tile in its middle. */
function Line({ width }: { readonly width: number }) {
  const metal = useId();
  const middle = width / 2;
  return (
    <svg viewBox={`0 0 ${width} 24`} fill="none">
      <linearGradient id={metal} gradientUnits="userSpaceOnUse" x1="0" x2={width} y1="0" y2="0">
        <stop stopColor={METAL} stopOpacity="0" />
        <stop offset="0.5" stopColor={METAL} />
        <stop offset="1" stopColor={METAL} stopOpacity="0" />
      </linearGradient>
      <path d={`M0 12H${middle - 34}M${middle + 34} 12H${width}`} stroke={`url(#${metal})`} strokeWidth="1.4" />
      <path d={`M${middle * 0.4} 16H${middle - 40}M${middle + 40} 16H${width - middle * 0.4}`} stroke={`url(#${metal})`} strokeOpacity="0.5" />
      <rect x={middle - 26} y="5" width="52" height="14" rx="3" stroke={METAL} />
      <path d={`M${middle} 5v14`} stroke={METAL} />
      <g fill="var(--primary)">
        <circle cx={middle - 13} cy="12" r="2" />
        <circle cx={middle + 8} cy="9" r="1.6" />
        <circle cx={middle + 13} cy="12" r="1.6" />
        <circle cx={middle + 18} cy="15" r="1.6" />
      </g>
    </svg>
  );
}

/** Three lines one inside another, with a keystone. */
function Arch({ width, height }: { readonly width: number; readonly height: number }) {
  const middle = width / 2;
  const line = (inset: number): string => {
    const radius = middle - inset;
    return `M${inset} ${height}V${middle}A${radius} ${radius} 0 0 1 ${width - inset} ${middle}V${height}`;
  };
  return (
    <svg className="decorArch" viewBox={`0 0 ${width} ${height}`} fill="none">
      <path d={line(2)} stroke={METAL} strokeWidth="2" />
      <path d={line(12)} stroke="var(--primary)" strokeOpacity="0.45" />
      <path d={line(22)} stroke={METAL} strokeOpacity="0.6" />
      <path className="decorKeystone" d={`M${middle - 16} 2L${middle} 0L${middle + 16} 2L${middle + 10} 30H${middle - 10}Z`} stroke={METAL} />
      <circle cx={middle} cy="15" r="4" fill="var(--primary)" />
    </svg>
  );
}

const BOUGHS = 5;

/** The tree that will grow: its branches, the trunk first, as one path for each step from the trunk, and the ends of the thinnest three. */
function growTree(): { readonly branches: readonly string[]; readonly ends: readonly (readonly [number, number])[] } {
  // Not by chance: the tree is the same one each time.
  let seed = 11;
  const chance = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const branches = Array.from({ length: BOUGHS + 1 }, () => "");
  const ends: (readonly [number, number])[] = [];
  const grow = (x: number, y: number, angle: number, length: number, step: number): void => {
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length;
    branches[step] += `M${round(x)} ${round(y)}Q${round((x + endX) / 2 + (chance() - 0.5) * length * 0.3)} ${round((y + endY) / 2)} ${round(endX)} ${round(endY)}`;
    if (step >= BOUGHS - 2) ends.push([round(endX), round(endY)]);
    if (step === BOUGHS) return;
    const forks = step < 2 ? 3 : 2;
    for (let fork = 0; fork < forks; fork += 1) {
      const turned = angle + (fork - (forks - 1) / 2) * (0.62 + chance() * 0.22) + (chance() - 0.5) * 0.2;
      grow(endX, endY, turned, length * (0.7 + chance() * 0.12), step + 1);
    }
  };
  grow(300, 520, -Math.PI / 2, 128, 0);
  return { branches, ends };
}

const TREE = growTree();

function TreeToCome() {
  return (
    <svg viewBox="0 0 600 540" fill="none">
      {TREE.branches.map((path, step) => (
        <path key={step} d={path} stroke="var(--primary)" strokeWidth={(BOUGHS - step) * 0.55 + 0.3} strokeOpacity={0.12 + (BOUGHS - step) * 0.055} />
      ))}
      {TREE.ends
        .filter((_, index) => index % 3 === 0)
        .map(([x, y], index) => (
          <circle key={index} cx={x} cy={y} r={index % 5 === 0 ? 2.6 : 1.3} fill={index % 4 === 0 ? "var(--coin)" : "var(--primary)"} fillOpacity={index % 5 === 0 ? 0.95 : 0.55} />
        ))}
    </svg>
  );
}

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    [query]
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

function onVisibility(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
}

/** Never asked on the server: there no window has room for the decor. */
const usePageHidden = (): boolean => useSyncExternalStore(onVisibility, () => document.hidden);
