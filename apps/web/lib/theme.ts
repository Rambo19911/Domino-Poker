import { getStoreItem, THEME_SLUGS, themeItemId, type StoreItem, type ThemeSlug } from "@domino-poker/shared";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "./safeStorage";

/**
 * Krāsu tēmas (vizuālā personalizācija). Tēma ir TĪRI CSS/DOM jēdziens — pielieto
 * caur `<html data-theme="<id>">`, kas pārraksta `tokens.css` tokenus; React nekas
 * uz to nereaģē. The choice belongs to the account (`useAccountTheme`); the browser keeps
 * a copy, and the inline bootstrap (sk. `getThemeBootstrapScript`) draws the page
 * in it pirms krāsošanas (FOUC novēršana).
 *
 * The themes are sold in the store, so its catalogue lists and names them. Jaunu pievieno:
 * (1) prece `store-catalog.ts`; (2) bloki `[data-theme="<id>"]` `tokens.css` un attēli.
 */
export type ThemeId = "default" | ThemeSlug;

export const DEFAULT_THEME: ThemeId = "default";
export const THEME_STORAGE_KEY = "domino-poker-theme";

export const THEME_IDS: readonly ThemeId[] = [DEFAULT_THEME, ...THEME_SLUGS];

/** Vai vērtība ir reģistrēts tēmas id (sargs pret bojātu/novecojušu localStorage). */
export function isThemeId(value: string | null | undefined): value is ThemeId {
  return THEME_IDS.some((id) => id === value);
}

/** The theme a store item is; the standard look without one, or for one this page does not know. */
export function themeOfItem(itemId: string | undefined): ThemeId {
  return THEME_SLUGS.find((slug) => themeItemId(slug) === itemId) ?? DEFAULT_THEME;
}

/** The store item a theme is; the standard look is none. */
export function itemOfTheme(id: ThemeId): StoreItem | undefined {
  return id === "default" ? undefined : getStoreItem(themeItemId(id));
}

/** The theme this browser keeps. */
export function keptTheme(): ThemeId {
  const kept = readLocalStorage(THEME_STORAGE_KEY);
  return isThemeId(kept) ? kept : DEFAULT_THEME;
}

/** Draws the page in a theme and keeps it in this browser, for the next load to begin with. */
export function showTheme(id: ThemeId): void {
  // Noklusējumam atslēgu DZĒŠAM (nav atslēgas = noklusējums).
  if (id === DEFAULT_THEME) removeLocalStorage(THEME_STORAGE_KEY);
  else writeLocalStorage(THEME_STORAGE_KEY, id);
  if ((document.documentElement.dataset.theme ?? DEFAULT_THEME) === id) return;
  applyTheme(id);
  startMotionFpsProbe();
}

/**
 * Pielieto tēmu uz `<html data-theme>`. Noklusējumam atribūtu NOŅEM (tad spēkā ir
 * `:root` = Default) — tīrāk nekā glabāt `data-theme="default"` bez atbilstoša bloka.
 */
export function applyTheme(id: ThemeId): void {
  const root = document.documentElement;
  if (id === DEFAULT_THEME) {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = id;
  }
}

/**
 * Inline bootstrap skripts (`beforeInteractive`): pielieto saglabāto tēmu PIRMS
 * pirmās krāsošanas, lai nav īslaicīga noklusējuma tēmas mirgojuma. Ģenerēts no
 * tām pašām konstantēm (atslēga, noklusējums, derīgie id), lai nekas nav dublēts.
 * Inline skriptā lieto neapstrādātu `localStorage` ar `try/catch` (nav React).
 */
export function getThemeBootstrapScript(): string {
  // Visas reģistrētās tēmas (pre-paint nevar pārbaudīt īpašumtiesības; kad konts ir zināms,
  // lapu pārzīmē `useAccountTheme`).
  const validIds = JSON.stringify(THEME_IDS);
  const key = JSON.stringify(THEME_STORAGE_KEY);
  const fallback = JSON.stringify(DEFAULT_THEME);
  // Otrā try: pre-paint veiktspējas heiristika (Fāze 5.5) — vājām/reduced-motion ierīcēm uzliek
  // `data-theme-motion="static"`, lai animētais fons atkrīt uz statisku posteri (sk. tokens.css).
  return (
    `(function(){var r=document.documentElement;` +
    `try{var t=localStorage.getItem(${key});if(t&&t!==${fallback}&&${validIds}.indexOf(t)!==-1){r.dataset.theme=t;}}catch(e){}` +
    `try{var w=(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)` +
    `||(navigator.deviceMemory&&navigator.deviceMemory<=2)` +
    `||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4);` +
    `if(w){r.dataset.themeMotion='static';}}catch(e){}})();`
  );
}

/**
 * Post-paint FPS zonde (Fāze 5.5): ja aktīva animēta tēma un kadru ātrums pirmajās ~1.5s
 * krīt zem sliekšņa, pārslēdz fonu uz statisku posteri (`data-theme-motion="static"`).
 * Papildina bootstrap pre-paint heiristikas (reduced-motion / deviceMemory / hardwareConcurrency).
 * No-op, ja statisks jau uzlikts vai animēta tēma nav aktīva. Drošs SSR (sargs pret nav-DOM).
 */
export function startMotionFpsProbe(): void {
  if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.themeMotion === "static") return; // jau statisks (heiristika)
  if (!root.dataset.theme) return; // animēta tēma nav aktīva → nav ko sargāt

  const DURATION_MS = 1500;
  const MIN_FPS = 40;
  let frames = 0;
  let start = -1;
  const tick = (now: number): void => {
    if (start < 0) start = now;
    frames += 1;
    const elapsed = now - start;
    if (elapsed >= DURATION_MS) {
      const fps = (frames / elapsed) * 1000;
      if (fps < MIN_FPS) root.dataset.themeMotion = "static";
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
