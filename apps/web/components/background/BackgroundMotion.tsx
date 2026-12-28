import { memo, useId, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import { DASH, LOBBY_MOTION, RUN, stretchesOf, type Flare, type Glint, type Way } from "../../lib/background/motion";
import { buildSwitch } from "../../lib/buildSwitch";
import { still } from "../../lib/still";
import { DEFAULT_THEME } from "../../lib/theme";
import { useTheme } from "../../lib/useTheme";

/**
 * What moves on the lobby's background in the standard look: each thing a small picture of its own,
 * moved by the graphics card. The first child of the shell that has the background, which has
 * `position: relative; isolation: isolate`: so it lies over the background and behind all the rest.
 */
export const BackgroundMotion = memo(function BackgroundMotion() {
  const theme = useTheme();
  const rests = useSyncExternalStore(neverChanges, still, stillOnServer);
  if (theme !== DEFAULT_THEME) return null;
  const { stars, ways, glints, flares } = LOBBY_MOTION;
  return (
    <div className="backgroundMotion" data-still={rests ? "" : undefined} aria-hidden="true">
      <div className="backgroundPlane">
        {stars.map(({ x, y, r, waits }) => (
          <Light key={`${x} ${y}`} x={x} y={y} half={r + 1} motion={{ animationDelay: `${waits}s` }}>
            <circle r={r} fill="#fff" />
          </Light>
        ))}
        {ways.map((way) => (
          <Pulses key={way.colour} way={way} />
        ))}
        {glints.map((glint) => (
          <GlintLight key={`${glint.x} ${glint.y}`} glint={glint} />
        ))}
        {flares.map((flare) => (
          <FlareLight key={`${flare.x} ${flare.y}`} flare={flare} />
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
      <svg viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`}>{children}</svg>
    </i>
  );
}

const floats = ({ flow, takes, waits }: Glint | Flare): CSSProperties => ({ animationName: `flow${flow}`, animationDuration: `${takes}s`, animationDelay: `${waits}s` });

function GlintLight({ glint }: { readonly glint: Glint }) {
  const { x, y, r, colour, halo } = glint;
  return (
    <Light x={x} y={y} half={halo === undefined ? r + 1 : Number((r + 2 * r * halo.reach).toFixed(3))} motion={floats(glint)}>
      {halo !== undefined && <circle r={r} fill={colour} style={{ filter: `blur(${halo.blur}px)` }} />}
      <circle r={r} fill={colour} />
    </Light>
  );
}

function FlareLight({ flare }: { readonly flare: Flare }) {
  const { x, y, r, strength, arm } = flare;
  const light = useId();
  return (
    <Light x={x} y={y} half={r} motion={floats(flare)}>
      <radialGradient id={light}>
        <stop offset="0%" stopColor="#fff" />
        <stop offset="16%" stopColor="#bffff2" stopOpacity={0.9} />
        <stop offset="52%" stopColor="#4affd2" stopOpacity={0.2} />
        <stop offset="100%" stopColor="#000" stopOpacity={0} />
      </radialGradient>
      {arm !== undefined && <path d={`M${-arm} 0H${arm}M0 ${-arm}V${arm}`} stroke="#fff" strokeWidth={0.9 * (arm / 7)} />}
      <circle r={r} fill={`url(#${light})`} opacity={strength} />
    </Light>
  );
}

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
