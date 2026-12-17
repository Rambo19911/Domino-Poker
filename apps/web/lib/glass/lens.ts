/**
 * Lēcas matemātika, pārnesta no rust-glass `glass.wgsl` (MIT/Apache-2.0, MasterKPG),
 * DOM vajadzībām: tā vietā, lai šeiderī lauztu fonu, mēs "izcepam" divus attēlus
 * elementa izmērā, ko pārlūks pielieto dzīvajam fonam:
 *
 *  - `bakeDisplacement` → SVG `feDisplacementMap` karte (R = x nobīde, G = y nobīde),
 *    kas malā pievelk fonu no tālāk iekšpuses (izliekta stikla laušana);
 *  - `bakeRim` → caurspīdīgs RGBA slānis ar spīdīgo malu, iekšējo mirdzumu un ēnu.
 *
 * Tīras funkcijas: nav DOM, var testēt Node vidē.
 */

export interface LensShape {
  /** CSS px. */
  readonly width: number;
  readonly height: number;
  /** border-radius, CSS px. */
  readonly radius: number;
}

export interface LensOptics {
  readonly refraction: number;
  readonly depth: number;
}

export interface RimOptions {
  readonly rim: number;
  /** Vienības vektors uz gaismu, y uz leju. */
  readonly light?: readonly [number, number];
  readonly rimWidth?: number;
  readonly rimBase?: number;
  readonly darkEdge?: number;
  readonly innerGlow?: number;
  readonly innerShadow?: number;
}

export interface BakedMap {
  readonly width: number;
  readonly height: number;
  /** RGBA, nepremultiplicēts (kā `ImageData`). */
  readonly data: Uint8ClampedArray;
}

export interface DisplacementMap extends BakedMap {
  /** `feDisplacementMap` `scale`: nobīde px = (kanāls/255 − 0.5) · scale. */
  readonly scale: number;
}

export interface Field {
  readonly d: number;
  readonly nx: number;
  readonly ny: number;
}

/** Noapaļota taisnstūra signed distance un ārējā normāle punktā (x, y) no augšējā kreisā stūra. */
export function roundedRectField(x: number, y: number, s: LensShape): Field {
  const hw = s.width / 2;
  const hh = s.height / 2;
  const r = Math.max(0, Math.min(s.radius, hw, hh));
  const px = x - hw;
  const py = y - hh;
  const sx = px >= 0 ? 1 : -1;
  const sy = py >= 0 ? 1 : -1;
  const qx = Math.abs(px) - (hw - r);
  const qy = Math.abs(py) - (hh - r);
  if (qx > 0 && qy > 0) {
    const l = Math.hypot(qx, qy);
    return { d: l - r, nx: (sx * qx) / l, ny: (sy * qy) / l };
  }
  if (qx > qy) return { d: qx - r, nx: sx, ny: 0 };
  return { d: qy - r, nx: 0, ny: sy };
}

/** Ceturtdaļapļa slīpnes profils: 1 pie malas, strauji krīt līdz 0 izliekuma beigās. */
function bevel(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - Math.sqrt(Math.max(1 - u * u, 0));
}

/**
 * Nobīde gar ārējo normāli `depthIn` px zem kontūras: negatīva = ņem fonu no iekšpuses.
 * `amount` px pie pašas malas, 0 aiz `height` platās slīpnes.
 */
export function lensShift(depthIn: number, amount: number, height: number): number {
  const v = -amount * bevel(depthIn / Math.max(height, 0.5));
  return v === 0 ? 0 : v;
}

/** Slīpne nedrīkst būt platāka par pusi elementa (rust-glass paint.rs `k`). */
function capOptics(s: LensShape, o: LensOptics): { amount: number; height: number } {
  const minHalf = Math.min(s.width, s.height) / 2;
  const k = Math.min(1, (minHalf * 0.98) / Math.max(o.depth, 1e-3));
  return { amount: o.refraction * Math.max(k, 0.35), height: o.depth * k };
}

export function bakeDisplacement(s: LensShape, o: LensOptics): DisplacementMap {
  const width = Math.max(1, Math.round(s.width));
  const height = Math.max(1, Math.round(s.height));
  const data = new Uint8ClampedArray(width * height * 4);
  const { amount, height: bevelH } = capOptics(s, o);
  const scale = amount > 0 ? Math.ceil(2 * amount + 2) : 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let ox = 0;
      let oy = 0;
      if (scale > 0) {
        const f = roundedRectField(x + 0.5, y + 0.5, s);
        if (f.d < 0) {
          const shift = lensShift(-f.d, amount, bevelH);
          ox = f.nx * shift;
          oy = f.ny * shift;
        }
      }
      data[i] = scale > 0 ? Math.round((0.5 + ox / scale) * 255) : 128;
      data[i + 1] = scale > 0 ? Math.round((0.5 + oy / scale) * 255) : 128;
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return { width, height, data, scale };
}

const gauss = (x: number) => Math.exp(-x * x);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Spīdīgā mala + virziena gaisma (rust-glass `shade()` mala/glow/ēnas daļa).
 * Izcepta `pixelRatio` izšķirtspējā, lai matu tievā mala paliek asa.
 */
export function bakeRim(s: LensShape, opt: RimOptions, pixelRatio: number): BakedMap {
  const p = Math.max(1, pixelRatio);
  const width = Math.max(1, Math.round(s.width * p));
  const height = Math.max(1, Math.round(s.height * p));
  const data = new Uint8ClampedArray(width * height * 4);
  const [lx, ly] = opt.light ?? [-0.45, -0.89];
  const rw = Math.max((opt.rimWidth ?? 0.8) * p, 0.9);
  const rimBase = opt.rimBase ?? 0.34;
  const darkEdge = opt.darkEdge ?? 0.22;
  const innerGlow = opt.innerGlow ?? 0.1;
  const innerShadow = opt.innerShadow ?? 0.05;
  const shape = { width: s.width * p, height: s.height * p, radius: s.radius * p };
  const body = Math.max(Math.min((Math.min(s.width, s.height) / 2) * 0.95, 34) * p, 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const f = roundedRectField(x + 0.5, y + 0.5, shape);
      const sd = -f.d;
      if (sd < -1) continue;
      const depth = Math.max(sd, 0);
      const facing = f.nx * lx + f.ny * ly;
      const near = Math.max(facing, 0);
      const far = Math.max(-facing, 0);
      const line = gauss((sd - rw * 0.55) / (rw * 0.68));
      const soft = Math.exp(-depth / (rw * 3.2));
      const profile = 0.55 * line + 0.45 * soft;
      const halo = Math.exp(-depth / (2 * p)) * Math.min(innerGlow * 2.4, 0.6) * smooth(0, 0.5, far);
      const dir = (1 - 0.9 * darkEdge) * Math.pow(near, 1.6) + Math.pow(far, 1.2);
      const key = rimBase + (1 - rimBase) * Math.min(dir, 1);
      const e = 1 - smooth(0, body, depth);
      const cov = Math.min(1, Math.max(0, 0.5 + sd));
      const white = Math.min(1, opt.rim * (key * profile + dir * halo) + innerGlow * e * e * far) * cov;
      const black = Math.min(1, innerShadow * e * e * near) * cov;
      const a = white + black * (1 - white);
      if (a <= 0) continue;
      const i = (y * width + x) * 4;
      const v = Math.round((white / a) * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = Math.round(a * 255);
    }
  }
  return { width, height, data };
}
