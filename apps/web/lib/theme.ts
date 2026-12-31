import { crystalBonus, getWearable, SEASON_SETS, THEME_SLUGS, themeItemId, type SeasonId, type StoreItem, type ThemeSlug } from "@domino-poker/shared";

import { AUTH_TOKEN_STORAGE_KEY } from "./auth/tokenKey";
import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "./safeStorage";

/**
 * Krāsu tēmas (vizuālā personalizācija). Tēma ir TĪRI CSS/DOM jēdziens — pielieto
 * caur `<html data-theme="<id>">`, kas pārraksta `tokens.css` tokenus. A component that must
 * know it asks `useTheme` (`lib/useTheme.ts`). The choice belongs to the account (`useAccountTheme`); the browser keeps
 * a copy, and the inline bootstrap (sk. `getThemeBootstrapScript`) draws the page
 * in it pirms krāsošanas (FOUC novēršana).
 *
 * The themes are sold in the store, so its catalogue lists and names them. Jaunu pievieno:
 * (1) prece `store-catalog.ts`; (2) bloki `[data-theme="<id>"]` `tokens.css` un attēli.
 * The look of a season is a theme too, and so is Crystal Cave. They are not sold but earned (`REWARDS`), and their
 * backgrounds are still pictures.
 */
export type ThemeId = "default" | ThemeSlug | SceneLook;

/**
 * The looks that have pictures of their own for every screen, each worn as the reward `reward.theme.<id>`. One that is
 * no season is named here by itself, like Crystal Cave, which a team's crystal opens.
 */
export const SCENE_LOOKS = [...(Object.keys(SEASON_SETS) as SeasonId[]), "crystal-cave"] as const;

/** What a screen looks like. Which season it is by the calendar, and whose collection something belongs to, is `SeasonId`. */
export type SceneLook = (typeof SCENE_LOOKS)[number];

/** What a team's crystal opens is its members' for as long as they are in the team, so never a guest's. */
const OF_A_TEAM = SCENE_LOOKS.filter((look) => crystalBonus(`reward.theme.${look}`) !== undefined);

export const DEFAULT_THEME: ThemeId = "default";
export const THEME_STORAGE_KEY = "domino-poker-theme";

export const THEME_IDS: readonly ThemeId[] = [DEFAULT_THEME, ...THEME_SLUGS, ...SCENE_LOOKS];

/** Vai vērtība ir reģistrēts tēmas id (sargs pret bojātu/novecojušu localStorage). */
export function isThemeId(value: string | null | undefined): value is ThemeId {
  return THEME_IDS.some((id) => id === value);
}

/** A theme of the store; those of a season and the standard look are not sold. */
export function isSoldTheme(id: string | undefined): id is ThemeSlug {
  return THEME_SLUGS.some((slug) => slug === id);
}

/** The theme an item is; the standard look without one, or for one this page does not know. */
export function themeOfItem(itemId: string | undefined): ThemeId {
  return THEME_IDS.find((id) => itemOfTheme(id)?.id === itemId) ?? DEFAULT_THEME;
}

/** The item a theme is worn as: one of the store, or a season's reward. Only the standard look is none. */
export function itemOfTheme(id: ThemeId): StoreItem | undefined {
  if (id === "default") return undefined;
  return getWearable(isSoldTheme(id) ? themeItemId(id) : `reward.theme.${id}`);
}

/** The theme this browser keeps. */
export function keptTheme(): ThemeId {
  const kept = readLocalStorage(THEME_STORAGE_KEY);
  return isThemeId(kept) ? kept : DEFAULT_THEME;
}

/** What `showTheme` was last given. Kept here too, for a browser may keep nothing. */
let worn: ThemeId | undefined;
/** What is tried on over it; the page is drawn in this as long as there is one. */
let tried: ThemeId | null = null;

/** Draws the page in a theme and, unless told not to, keeps it in this browser for the next load to begin with. */
export function showTheme(id: ThemeId, isKept = true): void {
  worn = id;
  if (isKept) keepTheme(id);
  if (tried !== null || drawnTheme() === id) return;
  applyTheme(id);
}

function keepTheme(id: ThemeId): void {
  // Noklusējumam atslēgu DZĒŠAM (nav atslēgas = noklusējums).
  if (id === DEFAULT_THEME) removeLocalStorage(THEME_STORAGE_KEY);
  else writeLocalStorage(THEME_STORAGE_KEY, id);
}

/**
 * Draws the page in a theme that is only looked at, until it is called with `null`: then the
 * worn one is back, also one that was put on meanwhile. Nothing is written down, so a page
 * that is loaded again begins with the worn one.
 */
export function tryTheme(id: ThemeId | null): void {
  tried = id;
  applyTheme(id ?? worn ?? keptTheme());
}

/**
 * The theme the page is drawn in now, worn or tried on. `<html data-theme>` is the only place
 * that says it: the script before the first paint writes it too. A component asks `useTheme`.
 */
export function drawnTheme(): ThemeId {
  const drawn = document.documentElement.dataset.theme;
  return isThemeId(drawn) ? drawn : DEFAULT_THEME;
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
 * Inline bootstrap skripts (`EarlyScript`): pielieto saglabāto tēmu PIRMS
 * pirmās krāsošanas, lai nav īslaicīga noklusējuma tēmas mirgojuma. Ģenerēts no
 * tām pašām konstantēm (atslēga, noklusējums, derīgie id), lai nekas nav dublēts.
 * Inline skriptā lieto neapstrādātu `localStorage` ar `try/catch` (nav React).
 */
export function getThemeBootstrapScript(): string {
  // Visas reģistrētās tēmas (pre-paint nevar pārbaudīt īpašumtiesības; kad konts ir zināms,
  // lapu pārzīmē `useAccountTheme`). A guest is known at once, by the token that is not there.
  const validIds = JSON.stringify(THEME_IDS);
  const key = JSON.stringify(THEME_STORAGE_KEY);
  const fallback = JSON.stringify(DEFAULT_THEME);
  const ofATeam = JSON.stringify(OF_A_TEAM);
  const token = JSON.stringify(AUTH_TOKEN_STORAGE_KEY);
  // The second try: a weak computer, and a system that asks for less motion, get `data-theme-motion="static"`.
  // It stops slams, victories and the lens of the glass. The backgrounds need no such help and do not hear it.
  return (
    `(function(){var r=document.documentElement;` +
    `try{var t=localStorage.getItem(${key});if(t&&t!==${fallback}&&${validIds}.indexOf(t)!==-1&&(${ofATeam}.indexOf(t)===-1||localStorage.getItem(${token}))){r.dataset.theme=t;}}catch(e){}` +
    `try{var w=(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)` +
    `||(navigator.deviceMemory&&navigator.deviceMemory<=2)` +
    `||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4);` +
    `if(w){r.dataset.themeMotion='static';}}catch(e){}})();`
  );
}
