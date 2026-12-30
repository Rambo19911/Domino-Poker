import { Fragment, type CSSProperties, type ReactNode } from "react";

import { CAVE, cavePicture, type Boat, type Box, type Core, type Drop, type Float, type Glint, type Layer, type Light, type Mote, type Point, type Stone, type Timed, type Water } from "../../lib/background/cave";
import { matching } from "../../lib/matching";
import type { OnScreen } from "./parts";

/** As the stylesheet asks for the background of a screen. */
const useUpright = matching("(orientation: portrait)");

/**
 * A cave in three layers with light in its stone: each thing is a small picture or a soft light that the graphics card moves
 * (`background-motion.css`). No light has a picture of its own: it shows the one that lies there already once more, brighter.
 */
export function CrystalCave({ screen }: OnScreen) {
  const isUpright = useUpright();
  const { far, water = [], drop, walls = [], boat, near = [], floats = [], floatsOver, motes = [] } = CAVE[screen][isUpright ? "upright" : "wide"];
  const [wide, high] = isUpright ? [1080, 1920] : [1920, 1080];
  const whole: Box = [0, 0, wide, high];
  const size = { "--picture-wide": wide, "--picture-high": high } as CSSProperties;
  const floating = floats.map((float) => <FloatingCrystal key={float.picture} {...float} />);
  // The key: another place has other pictures, and nothing of it goes on from where the one before it was.
  return (
    <Fragment key={far.picture}>
      <div className="backgroundPlane" style={size}>
        {water.map((strip) => <Ripples key={strip.at[1]} picture={far.picture} whole={whole} {...strip} />)}
        <LightIn {...far} box={whole} />
        {drop && <FallingDrop {...drop} />}
        {!floatsOver && floating}
        {walls.map((wall) => <StoneLayer key={wall.picture} {...wall} />)}
        {boat && <RockingBoat {...boat} />}
        {floatsOver && floating}
        {motes.map((mote) => <Dust key={`${mote.x} ${mote.y}`} {...mote} />)}
        <Glints glints={far.glints} />
      </div>
      <div className="caveNear" style={size}>
        {near.map((crystals) => <StoneLayer key={crystals.picture} {...crystals} />)}
      </div>
    </Fragment>
  );
}

const placed = ([x, y, wide, high]: Box) => ({ "--x": x, "--y": y, "--wide": wide, "--high": high });
/** The square round a point. */
const around = (x: number, y: number, reach: number) => placed([x - reach, y - reach, 2 * reach, 2 * reach]);
const goes = (name: string, { takes, waits = 0 }: Timed, pace = "ease-in-out") => ({ animation: `${name} ${takes}s ${pace} ${waits}s infinite` });

/** Something in its place. `is`: what more the stylesheet knows it by. */
function Thing({ is, style, children }: { readonly is?: string | undefined; readonly style: object; readonly children?: ReactNode }) {
  return <i className={is === undefined ? "backgroundPiece" : `backgroundPiece ${is}`} style={style as CSSProperties}>{children}</i>;
}

function Photo({ picture, bright }: { readonly picture: string; readonly bright?: number | undefined }) {
  return <img src={cavePicture(picture)} alt="" draggable={false} style={bright === undefined ? undefined : { filter: `brightness(${bright})` }} />;
}

/** All of a layer sways as one: what is lit in it lies on its picture. */
function StoneLayer({ box, sways, corner, ...stone }: Layer) {
  return (
    <Thing is={corner && "caveRight"} style={{ ...placed(box), "--sways": sways, ...goes("caveSways", { takes: 26 }) }}>
      <Photo picture={stone.picture} />
      <LightIn {...stone} box={box} />
      <Glints glints={stone.glints} />
    </Thing>
  );
}

function LightIn({ picture, lights = [], cores = [], box: [, , wide, high] }: Stone & { readonly box: Box }) {
  return (
    <>
      {lights.map((light) => <WanderingLight key={light.way.join()} {...light} picture={picture} wide={wide} high={high} />)}
      {cores.map((core) => <BreathingLight key={core.at.join()} {...core} picture={picture} wide={wide} high={high} />)}
    </>
  );
}

interface OfPicture {
  readonly picture: string;
  readonly wide: number;
  readonly high: number;
}

/**
 * The piece `seen` of a picture, in a thing that moves; `from`: where in the picture that thing begins. What moves is a layer of the
 * graphics card as large as it is, so it holds no more than is ever looked at.
 */
function MovingPiece({ picture, wide, high, bright, seen: [x, y, across, down], from: [left, top] = [0, 0], style }: OfPicture & { readonly bright?: number; readonly seen: Box; readonly from?: Point; readonly style: object }) {
  return (
    <Thing is="cavePiece" style={{ ...placed([x - left, y - top, across, down]), ...style }}>
      <Thing style={placed([-x, -y, wide, high])}>
        <Photo picture={picture} bright={bright} />
      </Thing>
    </Thing>
  );
}

/** All of a picture that a light comes by on its way. */
function along(way: Light["way"], reach: number, wide: number, high: number): Box {
  const [across, down] = [way.map(([x]) => x), way.map(([, y]) => y)];
  const [left, top] = [Math.max(0, Math.min(...across) - reach), Math.max(0, Math.min(...down) - reach)];
  return [left, top, Math.min(wide, Math.max(...across) + reach) - left, Math.min(high, Math.max(...down) + reach) - top];
}

/** The hole goes from place to place, and the picture in it goes back by as much: so it lies still over the one below. */
function WanderingLight({ picture, wide, high, way, reach, bright, ...time }: Light & OfPicture) {
  const places = Object.fromEntries(way.flatMap(([x, y], nth) => [[`--x${nth}`, x - reach], [`--y${nth}`, y - reach]]));
  return (
    <Thing is="caveHole caveWay" style={{ ...placed([0, 0, 2 * reach, 2 * reach]), ...places, ...goes("caveGoes", time) }}>
      <MovingPiece picture={picture} wide={wide} high={high} bright={bright} seen={along(way, reach, wide, high)} style={goes("caveGoesBack", time)} />
    </Thing>
  );
}

function BreathingLight({ picture, wide, high, at: [x, y], reach, bright, from = 0, ...time }: Core & OfPicture) {
  return (
    <Thing is="caveHole" style={{ ...around(x, y, reach), "--from": from, ...goes("caveBreathes", time) }}>
      <Thing style={placed([reach - x, reach - y, wide, high])}>
        <Photo picture={picture} bright={bright} />
      </Thing>
    </Thing>
  );
}

function Ripples({ picture, whole: [, , wide, high], at, by, strength, ...time }: Water & { readonly picture: string; readonly whole: Box }) {
  const [x, y, across, down] = at;
  return (
    <Thing is="caveWater" style={{ ...placed(at), opacity: strength }}>
      <MovingPiece picture={picture} wide={wide} high={high} seen={[x - by, y, across + 2 * by, down]} from={[x, y]} style={{ "--by": by, ...goes("caveSlides", time) }} />
    </Thing>
  );
}

function RockingBoat({ picture, box, ...time }: Boat) {
  return (
    <Thing is="caveBoat" style={{ ...placed(box), ...goes("caveRocks", time) }}>
      <Photo picture={picture} />
    </Thing>
  );
}

/** The second light lies over the first, and comes and goes twice as it turns: so the crystal glints. */
function FloatingCrystal({ picture, wide, y, rises, turns, back, dim, ...time }: Float) {
  const backgroundImage = `url("${cavePicture(picture)}")`;
  return (
    <Thing is="caveFloat" style={{ ...placed([0, y, wide, wide]), "--rises": rises, opacity: dim, ...goes("caveCrosses", time, back ? "linear reverse" : "linear") }}>
      <i className="caveCrystal" style={{ backgroundImage, ...goes("caveTurns", { takes: turns }, "linear") }}>
        <i className="caveCrystal" style={{ backgroundImage, ...goes("caveOtherLight", { takes: turns / 2 }) }} />
      </i>
    </Thing>
  );
}

function Dust({ x, y, r, colour, up, ...time }: Mote) {
  return <Thing is="caveMote" style={{ ...around(x, y, r), "--up": up, "--aside": ((x * 7) % 60) - 30, "--colour": colour, ...goes("caveRises", time, "linear") }} />;
}

function Glints({ glints = [] }: { readonly glints: Stone["glints"] | undefined }) {
  return glints.map(({ x, y, r, colour = "#d9b8ff", ...time }: Glint) => (
    <Thing key={`${x} ${y}`} is="caveGlint" style={{ ...around(x, y, r), "--colour": colour, ...goes("caveGlints", time) }}>
      <svg viewBox="-1 -1 2 2">
        <path d="M0-1Q.02-.02 1 0Q.02.02 0 1Q-.02.02-1 0Q-.02-.02 0-1Z" fill="#fff" />
      </svg>
    </Thing>
  ));
}

/** The second ring runs so many seconds after the first. */
const RINGS = [0, 0.26];

function FallingDrop({ x, y, from, r, takes }: Drop) {
  return (
    <>
      <Thing is="caveDrop" style={{ ...placed([x - 2, y - 9, 4, 18]), "--from": from - y, ...goes("caveDrops", { takes }, "ease") }}>
        <svg viewBox="-2 -9 4 18">
          <path d="M0-9Q2 4 0 9Q-2 4 0-9Z" fill="#dbe8ff" />
        </svg>
      </Thing>
      {RINGS.map((late) => (
        // A round earlier: what has not begun yet would be seen as it stands, a whole ring.
        <Thing key={late} is="caveRing" style={{ ...placed([x - r, y - r * 0.2, 2 * r, r * 0.4]), ...goes("caveRings", { takes, waits: late - takes }, "ease") }}>
          <svg viewBox="-100 -20 200 40">
            <ellipse rx={98} ry={18.5} fill="none" stroke="#cfe0ff" strokeWidth={1.6} />
          </svg>
        </Thing>
      ))}
    </>
  );
}
