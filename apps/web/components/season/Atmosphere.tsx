import { memo, useEffect, useSyncExternalStore } from "react";

import { effectsAllowed } from "../../lib/effects/motion";
import { PHONE_PORTRAIT_QUERY } from "../../lib/mobileStage";
import { atmosphereOf, type Atmosphere as ScreenAtmosphere, type AtmosphereFacts } from "../../lib/season/atmosphere";
import { readySeasons } from "../../lib/season/ready";
import { seasonsShown } from "../../lib/season/shown";
import { still } from "../../lib/still";
import { deviceSeason } from "../../lib/store/season";
import { useTheme } from "../../lib/useTheme";
import { SeasonDrift } from "./SeasonDrift";

type Falling = Exclude<ScreenAtmosphere["drift"], "none">;

const PIECES: Readonly<Record<Falling, number>> = { light: 12, full: 24 };

/**
 * What falls on a screen in its season, if anything does (`atmosphereOf`). The first child of the
 * screen's shell (after `BackgroundMotion`, where there is one), which has the background and `position: relative; isolation: isolate`: so it lies
 * over the background and behind all the rest, and takes no part in the layout.
 */
export const Atmosphere = memo(function Atmosphere({ place }: Pick<AtmosphereFacts, "place">) {
  const theme = useTheme();
  const on = seasonsShown.use();
  const phone = useSyncExternalStore(onDevice, isPhone, () => false);
  // The server's page has nothing that falls: it knows neither the season's look that is worn nor the device.
  const moves = useSyncExternalStore(onDevice, mayFall, () => false);
  const atmosphere = atmosphereOf({ theme, season: deviceSeason().id, place, ready: readySeasons(), phone, on, moves });
  const drift = atmosphere?.drift ?? "none";
  useEffect(() => (drift === "none" ? undefined : watchPace()), [drift]);
  if (atmosphere === null || atmosphere.drift === "none") return null;
  return (
    <div className="atmosphere" data-place={place} aria-hidden="true">
      <SeasonDrift season={atmosphere.season} amount={PIECES[atmosphere.drift]} />
    </div>
  );
});

const isPhone = (): boolean => window.matchMedia(PHONE_PORTRAIT_QUERY).matches;

/** Whether this page was found too slow for it (`watchPace`) is kept on `<html>`, as what else is known of the device. */
const mayFall = (): boolean => !document.hidden && !still() && effectsAllowed() && document.documentElement.dataset.drift !== "off";

/** Everything that `isPhone` and `mayFall` go by. */
function onDevice(changed: () => void): () => void {
  const medias = [PHONE_PORTRAIT_QUERY, "(prefers-reduced-motion: reduce)"].map((query) => window.matchMedia(query));
  const page = new MutationObserver(changed);
  page.observe(document.documentElement, { attributeFilter: ["data-theme-motion", "data-drift"] });
  document.addEventListener("visibilitychange", changed);
  for (const media of medias) media.addEventListener("change", changed);
  return () => {
    page.disconnect();
    document.removeEventListener("visibilitychange", changed);
    for (const media of medias) media.removeEventListener("change", changed);
  };
}

/** The screen is still being built. */
const SETTLES_MS = 2000;
const WATCHED_MS = 1500;
const LEAST_A_SECOND = 40;

/**
 * Counts the pictures the computer draws while it falls, once. With too few nothing falls until the
 * page is loaded again. Not `data-theme-motion="static"`: that would stop slams and victories too.
 */
function watchPace(): () => void {
  let frame = 0;
  const count = (from: number, pictures: number): void => {
    frame = requestAnimationFrame((now) => {
      const took = now - from;
      if (took < WATCHED_MS) count(from, pictures + 1);
      else if ((pictures * 1000) / took < LEAST_A_SECOND) document.documentElement.dataset.drift = "off";
    });
  };
  const settled = setTimeout(() => {
    frame = requestAnimationFrame((from) => count(from, 1));
  }, SETTLES_MS);
  return () => {
    clearTimeout(settled);
    cancelAnimationFrame(frame);
  };
}
