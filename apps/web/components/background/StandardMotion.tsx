import type { CSSProperties } from "react";

import { DASH, MOTION, RUN, stretchesOf, type BackgroundMotion as Motion, type Drift, type Flare, type Glint, type Piece, type Way } from "../../lib/background/motion";
import { Light, type OnScreen } from "./parts";

/** Stars that twinkle, lights that float, dashes on the lines of the graph, and at a table what drifts. */
export function StandardMotion({ screen }: OnScreen) {
  const motion = MOTION[screen];
  const { pieces, stars, ways, glints, flares, bright } = motion;
  return (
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
  );
}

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
