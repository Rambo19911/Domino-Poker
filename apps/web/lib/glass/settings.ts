import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "../safeStorage";

/**
 * Stikla iestatījumi — viena vieta, kas nosaka, kā izskatās VISI logi, kad stikls ir
 * ieslēgts. Izslēgts (noklusējums) logs ir necaurspīdīgs, un to saka `glass.css` viens pats.
 *
 * Datu forma: `GlassSettings` (ko lietotājs izvēlas) → `glassCss()` (ko lasa CSS:
 * `<html>` atribūti + CSS mainīgie). Lēcas laušanu (SVG displacement) pievieno
 * `liquidGlass.ts` runtime, lasot tos pašus iestatījumus.
 *
 * Presets ir pārnesti no rust-glass materiāliem (REGULAR / CLEAR / THICK / LENS);
 * vienības: px (rust-glass pt ≈ CSS px).
 */

export const GLASS_SETTINGS_KEY = "domino-poker-glass-v2";
/** Gatavs CSS momentuzņēmums pre-paint bootstrapam (aprēķins dzīvo tikai šeit). */
export const GLASS_CSS_KEY = "domino-poker-glass-css-v2";
/** The snapshot of when a style had no tint: never drawn again. */
const OLD_GLASS_CSS_KEY = "domino-poker-glass-css";
export const LEGACY_GLASS_KEY = "domino-poker-glass";
export const LEGACY_DARK_GLASS_KEY = "domino-poker-dark-glass";
/** Notikums uz `window`, kad iestatījumi mainās (runtime pārcep lēcas). */
export const GLASS_CHANGE_EVENT = "domino-poker:glass-change";

export type GlassPresetId = "regular" | "clear" | "thick" | "lens";
export type GlassQuality = "auto" | "full" | "basic";

export interface GlassLook {
  /** Cik pikseļus mala pievelk fonu uz iekšu. */
  readonly refraction: number;
  /** Izliektās malas platums, px. */
  readonly depth: number;
  /** Krāsu sadalīšanās malā, 0..1. */
  readonly dispersion: number;
  /** Aizmiglojums, px. */
  readonly blur: number;
  readonly saturation: number;
  /** Spīdīgās malas stiprums, 0..1. */
  readonly rim: number;
  /** Tumšā toņa necaurspīdība, 0..0.95. */
  readonly tint: number;
  /** Ēnas stiprums, 0..1. */
  readonly shadow: number;
}

export interface GlassSettings extends GlassLook {
  readonly enabled: boolean;
  readonly preset: GlassPresetId | "custom";
  readonly quality: GlassQuality;
}

export type GlassLookKey = keyof GlassLook;

export const GLASS_LOOK_KEYS: readonly GlassLookKey[] = [
  "refraction", "depth", "dispersion", "blur", "saturation", "rim", "tint", "shadow"
];

export const GLASS_RANGES: Readonly<Record<GlassLookKey, { min: number; max: number; step: number }>> = {
  refraction: { min: 0, max: 80, step: 1 },
  depth: { min: 2, max: 60, step: 1 },
  dispersion: { min: 0, max: 1, step: 0.01 },
  blur: { min: 0, max: 40, step: 0.5 },
  saturation: { min: 0.5, max: 2.5, step: 0.05 },
  rim: { min: 0, max: 1, step: 0.01 },
  tint: { min: 0, max: 0.95, step: 0.01 },
  shadow: { min: 0, max: 1, step: 0.01 }
};

/**
 * How the glass darkens what lies behind it, the same in every style: made `gain` times
 * lighter and cut off at white, then taken down to `light`. So nothing behind a window is
 * lighter than `light`, which is what keeps its words readable over white tiles at 4.5:1
 * (tests/e2e/windows.spec.ts), and the dark colours of a table keep most of their own light.
 */
export const GLASS_DIM: { readonly gain: number; readonly light: number } = { gain: 3.2, light: 0.21 };

/** Colours that part at the edge cost two more bends of the whole window, so only the lens has them. */
export const GLASS_PRESETS: Readonly<Record<GlassPresetId, GlassLook>> = {
  regular: { refraction: 17, depth: 13, dispersion: 0, blur: 4, saturation: 1.7, rim: 0.75, tint: 0.33, shadow: 0.16 },
  clear: { refraction: 12, depth: 10, dispersion: 0, blur: 1, saturation: 1.5, rim: 0.5, tint: 0.3, shadow: 0.16 },
  thick: { refraction: 34, depth: 26, dispersion: 0, blur: 11, saturation: 1.9, rim: 0.75, tint: 0.38, shadow: 0.26 },
  lens: { refraction: 64, depth: 44, dispersion: 0.35, blur: 0, saturation: 1.4, rim: 1, tint: 0.3, shadow: 0.17 }
};

export const GLASS_PRESET_IDS: readonly GlassPresetId[] = ["regular", "clear", "thick", "lens"];
const QUALITIES: readonly GlassQuality[] = ["auto", "full", "basic"];

export const DEFAULT_GLASS_SETTINGS: GlassSettings = {
  enabled: false,
  preset: "thick",
  quality: "auto",
  ...GLASS_PRESETS.thick
};

/** Vecā "Dark glass" pārslēga tonis (tokens.css `data-dark-glass` vērtība). */
const LEGACY_DARK_TINT = 0.66;

function clamp(key: GlassLookKey, v: number): number {
  const r = GLASS_RANGES[key];
  return Math.min(r.max, Math.max(r.min, v));
}

/** Robeža: nepārbaudīts saglabātais JSON → derīgi iestatījumi (viss iekšā tiek uzticēts). */
export function parseGlassSettings(raw: string | null, base: GlassSettings = DEFAULT_GLASS_SETTINGS): GlassSettings {
  let o: Record<string, unknown> = {};
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (v && typeof v === "object") o = v as Record<string, unknown>;
  } catch {
    return base;
  }
  const preset = o.preset === "custom" || GLASS_PRESET_IDS.includes(o.preset as GlassPresetId)
    ? (o.preset as GlassSettings["preset"]) : base.preset;
  const look = {} as Record<GlassLookKey, number>;
  for (const k of GLASS_LOOK_KEYS) {
    const v = o[k];
    look[k] = typeof v === "number" && Number.isFinite(v) ? clamp(k, v) : base[k];
  }
  const quality = QUALITIES.includes(o.quality as GlassQuality) ? (o.quality as GlassQuality) : base.quality;
  const enabled = typeof o.enabled === "boolean" ? o.enabled : base.enabled;
  // A style is what it is now, whatever it was when it was saved: only a look of the player's own is theirs.
  return { enabled, preset, quality, ...(preset === "custom" ? look : GLASS_PRESETS[preset]) };
}

export function withPreset(s: GlassSettings, id: GlassPresetId): GlassSettings {
  return { ...s, preset: id, ...GLASS_PRESETS[id] };
}

export function withValue(s: GlassSettings, key: GlassLookKey, v: number): GlassSettings {
  return { ...s, preset: "custom", [key]: clamp(key, v) };
}

export interface GlassCss {
  /** `<html>` dataset atslēgas (camelCase). Trūkstoša atslēga = atribūta nav. */
  readonly attrs: Readonly<Record<string, string>>;
  readonly vars: Readonly<Record<string, string>>;
}

const round = (v: number, d = 3) => String(Number(v.toFixed(d)));

export function glassCss(s: GlassSettings): GlassCss {
  const attrs: Record<string, string> = { glassQuality: s.quality };
  if (s.enabled) attrs.glass = "on";
  return {
    attrs,
    vars: {
      "--glass-blur": `${round(s.blur)}px`,
      "--glass-saturate": round(s.saturation),
      "--glass-tint": `${round(s.tint * 100)}%`,
      "--glass-gain": round(GLASS_DIM.gain),
      "--glass-light": round(GLASS_DIM.light),
      "--glass-shadow-color": `rgb(0 0 0 / ${round(Math.min(0.9, s.shadow * 1.85))})`,
      "--glass-highlight-alpha": round(0.08 + 0.2 * s.rim)
    }
  };
}

export function applyGlassCss(css: GlassCss, root: HTMLElement = document.documentElement): void {
  delete root.dataset.glass;
  delete root.dataset.glassQuality;
  for (const [k, v] of Object.entries(css.attrs)) root.dataset[k] = v;
  for (const [k, v] of Object.entries(css.vars)) root.style.setProperty(k, v);
}

export function readGlassSettings(): GlassSettings {
  const stored = readLocalStorage(GLASS_SETTINGS_KEY);
  if (stored !== null) return parseGlassSettings(stored);
  // The switches from before these settings: whoever had turned one on keeps glass.
  if (readLocalStorage(LEGACY_DARK_GLASS_KEY) === "on") return { ...DEFAULT_GLASS_SETTINGS, enabled: true, preset: "custom", tint: LEGACY_DARK_TINT };
  return { ...DEFAULT_GLASS_SETTINGS, enabled: readLocalStorage(LEGACY_GLASS_KEY) === "on" };
}

/** Whether the player ever said how glass is to be. Without it the default is theirs, and so is a later one. */
const hasChosen = (): boolean =>
  readLocalStorage(GLASS_SETTINGS_KEY) !== null || [LEGACY_DARK_GLASS_KEY, LEGACY_GLASS_KEY].some((key) => readLocalStorage(key) === "on");

export function applyGlassSettings(s: GlassSettings): void {
  applyGlassCss(glassCss(s));
  window.dispatchEvent(new CustomEvent(GLASS_CHANGE_EVENT, { detail: s }));
}

export function saveGlassSettings(s: GlassSettings): void {
  writeLocalStorage(GLASS_SETTINGS_KEY, JSON.stringify(s));
  writeLocalStorage(GLASS_CSS_KEY, JSON.stringify(glassCss(s)));
  applyGlassSettings(s);
}

/** Once as the game opens: the player's look on the page, and its snapshot for the next time it is opened. */
export function startGlassSettings(): void {
  const css = glassCss(readGlassSettings());
  if (hasChosen()) writeLocalStorage(GLASS_CSS_KEY, JSON.stringify(css));
  removeLocalStorage(OLD_GLASS_CSS_KEY);
  applyGlassCss(css);
}

/**
 * Inline pre-paint bootstrap: uzliek saglabāto CSS momentuzņēmumu pirms pirmās krāsošanas.
 * Kamēr tā nav (pirmais apmeklējums, arī pirmais pēc stikla maiņas), izšķir tikai to, vai
 * stikls ir ieslēgts, tāpat kā `readGlassSettings`; pārējo uzliek `startGlassSettings`. Pieņem tikai `--glass-*` mainīgos un zināmos atribūtus,
 * tāpēc bojāts/svešs `localStorage` saturs neko citu nevar uzlikt.
 */
export function getGlassBootstrapScript(): string {
  const key = JSON.stringify(GLASS_CSS_KEY);
  const [off, on] = [false, true].map((enabled) => JSON.stringify(glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled })));
  const [settings, dark, glass] = [GLASS_SETTINGS_KEY, LEGACY_DARK_GLASS_KEY, LEGACY_GLASS_KEY].map((each) => `g(${JSON.stringify(each)})`);
  return (
    `(function(){var r=document.documentElement,c=${off},g=function(k){return localStorage.getItem(k);};try{` +
    `var s=g(${key}),o=${settings};if(s){c=JSON.parse(s);}` +
    `else if(o!==null?(JSON.parse(o)||{}).enabled===true:${dark}==='on'||${glass}==='on'){c=${on};}}catch(e){}` +
    `try{var a=c.attrs||{},v=c.vars||{},k;` +
    `if(a.glass==='on'){r.dataset.glass='on';}` +
    `if(typeof a.glassQuality==='string'){r.dataset.glassQuality=a.glassQuality;}` +
    `for(k in v){if(k.indexOf('--glass-')===0&&typeof v[k]==='string'){r.style.setProperty(k,v[k]);}}` +
    `}catch(e){}})();`
  );
}
