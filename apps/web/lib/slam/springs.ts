/** Every tile and the screen itself hang on springs: a slam only pushes them, and they come to rest by themselves. */

/**
 * How far a tile is from its place and how fast it moves: in 1/80 of a tile's width, degrees, and `lift`, its height over the
 * table. `held`: how much larger it is because something under it carries it straight up.
 */
export interface Body {
  x: number;
  y: number;
  turn: number;
  lift: number;
  held: number;
  vx: number;
  vy: number;
  vTurn: number;
  vLift: number;
  vHeld: number;
}

export const atRest = (): Body => ({ x: 0, y: 0, turn: 0, lift: 0, held: 0, vx: 0, vy: 0, vTurn: 0, vLift: 0, vHeld: 0 });

/** Too little to be seen. */
const STILL = { shift: 0.05, speed: 1, lift: 0.002, liftSpeed: 0.04 };

export function isStill({ x, y, turn, lift, held, vx, vy, vTurn, vLift, vHeld }: Body): boolean {
  return (
    Math.max(Math.abs(x), Math.abs(y), Math.abs(turn)) < STILL.shift &&
    Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vTurn)) < STILL.speed &&
    Math.max(Math.abs(lift), Math.abs(held)) < STILL.lift &&
    Math.max(Math.abs(vLift), Math.abs(vHeld)) < STILL.liftSpeed
  );
}

/** How hard a tile is drawn back to its place, and how soon it comes to rest there. */
export interface Spring {
  readonly stiff: number;
  readonly damped: number;
}
const SPRING: Spring = { stiff: 210, damped: 15 };

/** `dt` in seconds. `carried`: how much larger it is to be held. */
export function stepBody(body: Body, dt: number, { stiff, damped }: Spring = SPRING, carried = 0): void {
  body.vx += (-stiff * body.x - damped * body.vx) * dt;
  body.vy += (-stiff * body.y - damped * body.vy) * dt;
  body.vTurn += (-190 * body.turn - 12 * body.vTurn) * dt;
  body.vLift += (-330 * body.lift - 17 * body.vLift) * dt;
  body.vHeld += (-306 * (body.held - carried) - 18 * body.vHeld) * dt;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  body.turn += body.vTurn * dt;
  body.lift += body.vLift * dt;
  body.held += body.vHeld * dt;
  // The table is hard: a tile that comes down on it bounces.
  if (body.lift < -0.09) {
    body.lift = -0.09;
    body.vLift *= -0.3;
  }
}

/** The view of the table: it is knocked aside, and it trembles by `trauma`, 0 to 1.1. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
  vx: number;
  vy: number;
  vZoom: number;
  trauma: number;
}

export const steady = (): Camera => ({ x: 0, y: 0, zoom: 0, vx: 0, vy: 0, vZoom: 0, trauma: 0 });

export function isSteady({ x, y, zoom, vx, vy, vZoom, trauma }: Camera): boolean {
  return trauma === 0 && Math.max(Math.abs(x), Math.abs(y)) < STILL.shift && Math.max(Math.abs(vx), Math.abs(vy)) < STILL.speed && Math.abs(zoom) < STILL.lift && Math.abs(vZoom) < STILL.liftSpeed;
}

export function pushCamera(camera: Camera, strength: number, x: number, y: number): void {
  camera.trauma = Math.min(1.1, camera.trauma + strength);
  camera.vx += x * 420 * strength;
  camera.vy += y * 420 * strength;
  camera.vZoom += 1.1 * strength;
}

export function stepCamera(camera: Camera, dt: number): void {
  camera.trauma = Math.max(0, camera.trauma - dt * 1.55);
  camera.vx += (-520 * camera.x - 26 * camera.vx) * dt;
  camera.vy += (-520 * camera.y - 26 * camera.vy) * dt;
  camera.vZoom += (-420 * camera.zoom - 24 * camera.vZoom) * dt;
  camera.x += camera.vx * dt;
  camera.y += camera.vy * dt;
  camera.zoom += camera.vZoom * dt;
}

/** Where the view is `at` ms into the effect: `x` and `y` in 1/80 of a tile's width, `turn` in degrees. */
export function viewOf({ x, y, zoom, trauma }: Camera, at: number): { readonly x: number; readonly y: number; readonly turn: number; readonly scale: number } {
  const tremble = trauma * trauma;
  const phase = at * 0.031;
  return {
    x: x + (tremble * 30 * (Math.sin(phase * 1.7) + Math.sin(phase * 2.9 + 1))) / 1.6,
    y: y + (tremble * 26 * (Math.sin(phase * 2.1 + 2) + Math.sin(phase * 3.3))) / 1.6,
    turn: tremble * 1.5 * Math.sin(phase * 1.3 + 0.5),
    scale: 1 + zoom * 0.55 + tremble * 0.012
  };
}
