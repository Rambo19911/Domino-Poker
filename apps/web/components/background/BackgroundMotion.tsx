import { memo, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import { DASH, MOTION, RUN, stretchesOf, type BackgroundMotion as Motion, type BackgroundScreen, type Drift, type Flare, type Glint, type Piece, type Way } from "../../lib/background/motion";
import { buildSwitch } from "../../lib/buildSwitch";
import { still } from "../../lib/still";
import { DEFAULT_THEME } from "../../lib/theme";
import { useTheme } from "../../lib/useTheme";

/**
 * What moves on a screen's background in the standard look: each thing a small picture of its own,
 * moved by the graphics card. The first child of the shell that has the background, which has
 * `position: relative; isolation: isolate`: so it lies over the background and behind all the rest.
 */
export const BackgroundMotion = memo(function BackgroundMotion({ screen }: { readonly screen: BackgroundScreen }) {
  const theme = useTheme();
  const rests = useSyncExternalStore(neverChanges, still, stillOnServer);
  if (theme !== DEFAULT_THEME) return null;
  const motion = MOTION[screen];
  const { pieces, stars, ways, glints, flares, bright } = motion;
  return (
    <div className="backgroundMotion" data-still={rests ? "" : undefined} aria-hidden="true">
      <div className="backgroundPlane" data-dimmed={bright === undefined ? undefined : ""} style={{ "--bright": bright } as CSSProperties}>
        {pieces.map((piece) => (
          <PieceOfPicture key={piece.picture} piece={piece} />
        ))}
        {stars.map(({ x, y, r, waits }) => (
          <Light key={`${x} ${y}`} x={x} y={y} half={r + 1} motion={{ animationDelay: `${waits}s` }}>
            <circle r={r} fill="#fff" />
          </Light>
        ))}
        {ways.map((way) => (
          <Pulses key={way.colour} way={way} />
        ))}
        {glints.map((glint) => (
          <GlintLight key={`${glint.x} ${glint.y}`} glint={glint} strength={motion.glintStrength} />
        ))}
        {flares.map((flare) => (
          <FlareLight key={`${flare.x} ${flare.y}`} flare={flare} cross={motion.cross} light={motion.flareLight} />
        ))}
      </div>
    </div>
  );
});

const neverChanges = (): (() => void) => () => undefined;
const stillOnServer = (): boolean => buildSwitch(process.env.NEXT_PUBLIC_STILL);

function Light({ x, y, half, motion, children }: { readonly x: number; readonly y: number; readonly half: number; readonly motion: CSSProperties; readonly children: ReactNode }) {
  return (
    <i className="backgroundLight" style={{ "--x": x, "--y": y, "--half": half, ...motion } as CSSProperties}>
      <svg viewBox={squareOf(half)}>{children}</svg>
    </i>
  );
}

/** A square with nought in its middle. */
const squareOf = (half: number): string => `${-half} ${-half} ${2 * half} ${2 * half}`;

const floats = ({ flow, takes, waits }: Glint | Flare): CSSProperties => ({ animationName: `flow${flow}`, animationDuration: `${takes}s`, animationDelay: `${waits}s` });

function GlintLight({ glint, strength }: { readonly glint: Glint; readonly strength: number | undefined }) {
  const { x, y, r, colour, halo } = glint;
  return (
    <Light x={x} y={y} half={halo === undefined ? r + 1 : Number((r + 2 * r * halo.reach).toFixed(3))} motion={floats(glint)}>
      <g opacity={strength}>
        {halo?.blurs.map((blur) => (
          <circle key={blur} r={r} fill={colour} style={{ filter: `blur(${blur}px)` }} />
        ))}
        <circle r={r} fill={colour} />
      </g>
    </Light>
  );
}

function FlareLight({ flare, cross, light }: { readonly flare: Flare; readonly cross: string; readonly light: Motion["flareLight"] }) {
  const { x, y, r, strength, arm, heart } = flare;
  const gradient = `flare${x}-${y}-${light[0].colour.slice(1)}`;
  return (
    <Light x={x} y={y} half={r} motion={floats(flare)}>
      <radialGradient id={gradient}>
        <stop offset="0%" stopColor="#fff" />
        {light.map((stop) => (
          <stop key={stop.at} offset={`${stop.at}%`} stopColor={stop.colour} stopOpacity={stop.strength} />
        ))}
        <stop offset="100%" stopColor="#000" stopOpacity={0} />
      </radialGradient>
      {arm !== undefined && <path d={`M${-arm[0]} 0H${arm[0]}M0 ${-arm[0]}V${arm[0]}`} stroke={cross} strokeWidth={arm[1]} />}
      {heart !== undefined && <circle r={heart} fill="#fff" />}
      <circle r={r} fill={`url(#${gradient})`} opacity={strength} />
    </Light>
  );
}

function PieceOfPicture({ piece }: { readonly piece: Piece }) {
  const { picture, box, drift } = piece;
  const [x, y, width, height] = box;
  const place = { "--x": x, "--y": y, "--wide": width, "--high": height };
  return (
    <i className="backgroundPiece" style={{ ...place, ...(drift && drifts(drift, x, y)) } as CSSProperties}>
      <img src={picture} alt="" draggable={false} />
    </i>
  );
}

const drifts = ({ by, degrees, around, takes }: Drift, x: number, y: number) => ({
  "--across": by[0],
  "--down": by[1],
  "--turns": `${degrees}deg`,
  "--around-x": around[0] - x,
  "--around-y": around[1] - y,
  animation: `drifts ${takes}s ease-in-out infinite`
});

function Pulses({ way }: { readonly way: Way }) {
  return stretchesOf(way).map(({ x, y, long, degrees, from }) => (
    <div key={from} className="backgroundStretch" style={{ "--x": x, "--y": y, "--long": long, rotate: `${degrees}deg` } as CSSProperties}>
      <i className="backgroundPulse" style={{ animationDelay: `${way.waits}s` }}>
        <svg viewBox={`0 -2 ${long + RUN} 4`} preserveAspectRatio="none">
          <path d={`M0 0H${long + RUN}`} stroke={way.colour} strokeOpacity={0.82} strokeWidth={1.8} strokeDasharray={DASH.join(" ")} strokeDashoffset={from - RUN} />
        </svg>
      </i>
    </div>
  ));
}
