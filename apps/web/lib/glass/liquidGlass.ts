import { bakeDisplacement, bakeRim, type BakedMap } from "./lens";
import {
  GLASS_CHANGE_EVENT,
  GLASS_DIM,
  readGlassSettings,
  type GlassLook,
  type GlassSettings
} from "./settings";

/**
 * Šķidrā stikla runtime: atrod VISUS logus, katram izcep lēcu
 * (`lens.ts`) un piesaista SVG filtru caur `backdrop-filter: url(#…)`, kas lauž
 * dzīvo fonu (galdu, kauliņus, animēto SVG fonu) zem elementa.
 *
 * `backdrop-filter: url()` strādā Chromium pārlūkos (Chrome, Edge, Android Chrome,
 * Opera). Citur stikls paliek pie `glass.css` blur receptes — nekas nesalūzt.
 *
 * Elementi ir tie paši, kas `glass.css`: logs loga iekšpusē ir necaurspīdīgs, tāpēc lēcas
 * tam nav, ja vien pārlūka `<dialog>` to neceļ pāri visai lapai.
 */
const lensElements = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>(".glass, .lgKnob")].filter((one) => !one.matches(".glass .glass") || one.matches("dialog .glass"));

/**
 * Elementa optika. Paneļi seko lietotāja iestatījumiem; slīdņu un slēdžu kloķi
 * (`data-lg-optics="knob"`, sk. `GlassControls`) vienmēr ir dzidrā GlassKit lēca
 * (`thumbMaterial` pacelts = `Material.LENS`), jo tie ir mazi un tiem jālauž sliede.
 */
export type OpticsKind = "knob";
const KNOB: GlassLook = { refraction: 20, depth: 9, dispersion: 0.17, blur: 0, saturation: 1.06, rim: 1, tint: 0, shadow: 0.17 };

export function opticsFor(kind: string | undefined, s: GlassSettings): GlassLook {
  return kind === "knob" ? KNOB : s;
}

export interface LensEnvironment {
  /** Pārlūks prot `backdrop-filter: url()`. */
  readonly supported: boolean;
  /** Vājš/lēns dators (`data-theme-motion="static"`). */
  readonly lowMotion: boolean;
}

/** Vai šiem iestatījumiem šajā vidē vajag laušanu (citādi paliek blur recepte). */
export function lensWanted(s: GlassSettings, env: LensEnvironment): boolean {
  if (!s.enabled || s.quality === "basic" || !env.supported) return false;
  return !(s.quality === "auto" && env.lowMotion);
}

export interface FilterSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** Displacement kartes URL. */
  readonly map: string;
  readonly scale: number;
  readonly blur: number;
  readonly saturation: number;
  readonly dispersion: number;
  /** How a window darkens what is behind it; a knob does not. */
  readonly dim?: typeof GLASS_DIM | undefined;
}

const attr = (v: string | number) =>
  String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const num = (v: number) => String(Number(v.toFixed(2)));

/**
 * Filtra marķējums: aizmiglo fonu, tad lauž to pēc kartes; ar dispersiju sarkanais,
 * zaļais un zilais kanāls tiek lauzti dažādi stipri un salikti atpakaļ.
 */
export function filterMarkup(f: FilterSpec): string {
  const head =
    `<filter xmlns="http://www.w3.org/2000/svg" id="${attr(f.id)}" x="0" y="0" ` +
    `width="${num(f.width)}" height="${num(f.height)}" filterUnits="userSpaceOnUse" ` +
    `primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">` +
    `<feGaussianBlur in="SourceGraphic" stdDeviation="${num(f.blur * 0.5)}" edgeMode="duplicate" result="b"/>` +
    `<feImage href="${attr(f.map)}" x="0" y="0" width="${num(f.width)}" height="${num(f.height)}" ` +
    `preserveAspectRatio="none" result="m"/>`;
  const disp = (scale: number, result: string) =>
    `<feDisplacementMap in="b" in2="m" scale="${num(scale)}" xChannelSelector="R" ` +
    `yChannelSelector="G" result="${result}"/>`;
  const linear = (slope: number) =>
    `<feComponentTransfer>${["R", "G", "B"].map((one) => `<feFunc${one} type="linear" slope="${num(slope)}"/>`).join("")}</feComponentTransfer>`;
  const tail = (input: string) =>
    `<feColorMatrix in="${input}" type="saturate" values="${num(f.saturation)}"/>` +
    `${f.dim === undefined ? "" : linear(f.dim.gain) + linear(f.dim.light)}</filter>`;
  if (f.dispersion <= 0.001) return head + disp(f.scale, "d") + tail("d");
  const k = f.dispersion * 0.5;
  const only = (input: string, row: number, result: string) => {
    const m = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
    m[row * 5 + row] = 1;
    return `<feColorMatrix in="${input}" type="matrix" values="${m.join(" ")}" result="${result}"/>`;
  };
  return (
    head +
    disp(f.scale * (1 + k), "dr") + disp(f.scale, "dg") + disp(f.scale * (1 - k), "db") +
    only("dr", 0, "r") + only("dg", 1, "g") + only("db", 2, "bl") +
    `<feBlend in="r" in2="g" mode="screen" result="rg"/>` +
    `<feBlend in="rg" in2="bl" mode="screen" result="rgb"/>` +
    tail("rgb")
  );
}

export function supportsLens(): boolean {
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } })
    .userAgentData?.brands;
  const chromium = Boolean(brands?.some((b) => /Chromium/i.test(b.brand)));
  return chromium && typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "url(#a)");
}

function toDataUrl(m: BakedMap): string {
  const c = document.createElement("canvas");
  c.width = m.width;
  c.height = m.height;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.putImageData(new ImageData(new Uint8ClampedArray(m.data), m.width, m.height), 0, 0);
  return c.toDataURL("image/png");
}

interface Bake {
  readonly map: string;
  readonly rim: string;
  readonly scale: number;
}

const MAX_CACHE = 24;

/** Keeps the lens at work while glass is on, and nothing at all while it is off; answers with what stops it. */
export function startLiquidGlass(): () => void {
  let stop: (() => void) | null = null;
  const follow = () => {
    const { enabled } = readGlassSettings();
    if (enabled) stop ??= runLens();
    else {
      stop?.();
      stop = null;
    }
  };
  window.addEventListener(GLASS_CHANGE_EVENT, follow);
  follow();
  return () => {
    window.removeEventListener(GLASS_CHANGE_EVENT, follow);
    stop?.();
  };
}

/** Palaiž lēcas; atgriež apturēšanas funkciju. */
function runLens(): () => void {
  const root = document.documentElement;
  const supported = supportsLens();
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  document.body.appendChild(svg);

  const tracked = new Map<HTMLElement, { id: string; key: string; filter: Element | null }>();
  const cache = new Map<string, Bake>();
  let settings = readGlassSettings();
  let nextId = 0;
  let pending: number | undefined;

  const active = () =>
    lensWanted(settings, { supported, lowMotion: root.dataset.themeMotion === "static" });

  const bake = (w: number, h: number, r: number, dpr: number, look: GlassLook): Bake => {
    const key = [w, h, r, dpr, look.refraction, look.depth, look.rim].join("|");
    const hit = cache.get(key);
    if (hit) return hit;
    const shape = { width: w, height: h, radius: r };
    const d = bakeDisplacement(shape, look);
    const out = {
      map: toDataUrl(d),
      rim: toDataUrl(bakeRim(shape, { rim: look.rim }, dpr)),
      scale: d.scale
    };
    cache.set(key, out);
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
    return out;
  };

  const detach = (el: HTMLElement) => {
    const t = tracked.get(el);
    t?.filter?.remove();
    el.style.removeProperty("--lg-filter");
    el.style.removeProperty("--lg-rim");
    if (t) tracked.set(el, { ...t, key: "", filter: null });
  };

  const update = (el: HTMLElement) => {
    if (!active()) return detach(el);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w < 4 || h < 4) return;
    const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const t = tracked.get(el) ?? { id: `lg-${++nextId}`, key: "", filter: null };
    const look = opticsFor(el.dataset.lgOptics, settings);
    const key = [w, h, r, dpr, JSON.stringify(look)].join("|");
    if (t.key === key && t.filter?.isConnected) return;
    const b = bake(w, h, r, dpr, look);
    const markup = filterMarkup({
      id: t.id, width: w, height: h, map: b.map, scale: b.scale,
      blur: look.blur, saturation: look.saturation, dispersion: look.dispersion,
      dim: el.dataset.lgOptics === "knob" ? undefined : GLASS_DIM
    });
    const parsed = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
    const filter = document.importNode(parsed, true);
    t.filter?.remove();
    svg.appendChild(filter);
    el.style.setProperty("--lg-filter", `url(#${t.id})`);
    el.style.setProperty("--lg-rim", `url("${b.rim}")`);
    tracked.set(el, { ...t, key, filter });
  };

  const sizes = new ResizeObserver((entries) => {
    for (const e of entries) update(e.target as HTMLElement);
  });

  const scan = () => {
    pending = undefined;
    const on = active();
    if (on) root.dataset.glassFx = "lens";
    else delete root.dataset.glassFx;
    const found = new Set(lensElements());
    for (const el of [...tracked.keys()]) {
      if (!found.has(el) || !el.isConnected) {
        tracked.get(el)?.filter?.remove();
        tracked.delete(el);
        sizes.unobserve(el);
      }
    }
    for (const el of found) {
      if (!tracked.has(el)) {
        tracked.set(el, { id: `lg-${++nextId}`, key: "", filter: null });
        sizes.observe(el);
      }
      update(el);
    }
  };
  const schedule = () => {
    if (pending === undefined) pending = window.setTimeout(scan, 0);
  };

  const dom = new MutationObserver(schedule);
  dom.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  const motion = new MutationObserver(schedule);
  motion.observe(root, { attributes: true, attributeFilter: ["data-theme-motion"] });
  const onChange = () => {
    settings = readGlassSettings();
    for (const t of tracked.values()) t.key = "";
    schedule();
  };
  window.addEventListener(GLASS_CHANGE_EVENT, onChange);
  scan();

  return () => {
    window.clearTimeout(pending);
    dom.disconnect();
    motion.disconnect();
    sizes.disconnect();
    window.removeEventListener(GLASS_CHANGE_EVENT, onChange);
    for (const el of tracked.keys()) detach(el);
    tracked.clear();
    svg.remove();
    delete root.dataset.glassFx;
  };
}
