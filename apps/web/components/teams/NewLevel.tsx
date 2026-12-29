"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { effectsAllowed } from "../../lib/effects/motion";
import type { Locale } from "../../lib/i18n";
import { loadParcelArt, lookOf } from "../../lib/parcels/art";
import { parcelTexts } from "../../lib/parcels/texts";
import { screenShake } from "../../lib/tableEffects";
import { heartOf } from "../../lib/teams/crystalPictures";
import { letFall, MOST_GIFTS, wayOf } from "../../lib/teams/fallenGift";
import { LIGHTS, playLight, shakeAt } from "../../lib/teams/growthLight";
import { levelWords, sizeOf, type OwnGift } from "../../lib/teams/newLevel";
import type { TeamTexts } from "../../lib/teams/texts";
import type { Scene } from "../../lib/teams/useNewLevel";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";

/** What is seen round the crystal as it grows to another level, beside its film: the light in the hall, the words, and the gifts that fall out of it. */

// ---- the words ----

/** From its film on the place of the marble's own words is kept for it, until it goes. */
export const hasTheMarble = (scene: Scene | null): boolean => scene !== null && scene.part !== "asked" && scene.part !== "leaves";

const SAYS: ReadonlySet<Scene["part"]> = new Set(["words", "rest", "leaves"]);

/** In the place of what the marble else tells: what the level brings the bank, and then what has come for the player alone. */
export function LevelWords({ scene, t, locale }: { readonly scene: Scene | null; readonly t: TeamTexts; readonly locale: Locale }) {
  return (
    <div className="tmGrown" role="status" data-leaves={scene?.part === "leaves" || undefined}>
      {scene !== null && SAYS.has(scene.part) ? (
        <>
          <p>{levelWords(t, scene.level, scene.from)}</p>
          {scene.part === "words" ? null : <Own gifts={scene.gifts} t={t} locale={locale} />}
        </>
      ) : null}
    </div>
  );
}

function Own({ gifts, t, locale }: { readonly gifts: readonly OwnGift[]; readonly t: TeamTexts; readonly locale: Locale }) {
  const coins = gifts.reduce((sum, gift) => sum + gift.coins, 0);
  return (
    <>
      {coins > 0 ? <p>{withNodes(t("crystalBack"), { coins: <b>{formatNumber(locale, coins)}</b> })}</p> : null}
      {gifts.flatMap(({ name }) =>
        name === null ? [] : (
          <p key={name}>
            <b>{name}</b> · {parcelTexts(locale)("newTrophy")}
          </p>
        )
      )}
    </>
  );
}

// ---- the light ----

/** Sharper than this nobody sees it: it is light. */
const MOST_DENSE = 1.5;

/** Two pictures as large as the whole panel, one behind the crystal and one before it. On a phone they are as large as the hall. */
export function GrowthLight({ scene }: { readonly scene: Scene | null }) {
  return scene?.moves ? <Light from={scene.from} level={scene.level} /> : null;
}

function Light({ from, level }: Pick<Scene, "from" | "level">) {
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const [behind, before] = [under.current!, over.current!];
    const art = behind.closest(".tmArt")!.getBoundingClientRect();
    const stage = behind.closest<HTMLElement>(".tmStage")!;
    const around = (behind.closest(".tmRoom") === null ? stage : behind.closest(".cupPanel")!).getBoundingClientRect();
    const density = Math.min(window.devicePixelRatio || 1, MOST_DENSE);
    const pens = [behind, before].map((canvas) => {
      Object.assign(canvas.style, { left: `${around.left - art.left}px`, top: `${around.top - art.top}px`, width: `${around.width}px`, height: `${around.height}px` });
      Object.assign(canvas, { width: Math.round(around.width * density), height: Math.round(around.height * density) });
      const pen = canvas.getContext("2d");
      pen?.scale(density, density);
      return pen;
    });
    const [first, second] = pens;
    if (!first || !second) return undefined;
    const size = sizeOf(level);
    const [left, top] = [art.left - around.left, art.top - around.top];
    const shake = shaken(stage, size, art.width);
    const end = playLight({ under: first, over: second }, { width: around.width, height: around.height, x: left + art.width / 2, y: top + art.height * heartOf(level), unit: art.width, floor: top + art.height * 0.9 }, { from, level, size });
    return () => {
      end();
      shake?.cancel();
    };
  }, [from, level]);
  return (
    <>
      <canvas ref={under} className="tmLight" aria-hidden="true" />
      <canvas ref={over} className="tmLight" data-over aria-hidden="true" />
    </>
  );
}

const SHAKE_STEP_MS = 16;
/** The hall trembles under the blows, as far as the player lets a screen do that. The browser moves it by itself. */
function shaken(stage: HTMLElement, size: ReturnType<typeof sizeOf>, unit: number): Animation | null {
  const lasts = (LIGHTS[size].blows.at(-1)!.at + 0.6) * 1_000;
  const frames = Array.from({ length: Math.ceil(lasts / SHAKE_STEP_MS) + 1 }, (_, nth) => {
    const [across, down] = shakeAt((nth * SHAKE_STEP_MS) / 1_000, size);
    return { transform: `translate(${(across * unit).toFixed(2)}px, ${(down * unit).toFixed(2)}px)` };
  });
  return screenShake.on() && size !== "small" ? stage.animate(frames, { duration: lasts }) : null;
}

// ---- the gifts ----

/** One after the other. */
const APART_MS = 650;

/** They fall when the film is over. */
export function FallenGifts({ scene }: { readonly scene: Scene | null }) {
  if (scene?.part !== "rest" && scene?.part !== "leaves") return null;
  const { level, part, gifts } = scene;
  const shown = gifts.slice(-MOST_GIFTS);
  return (
    <div className="tmGifts" data-leaves={part === "leaves" || undefined} aria-hidden="true">
      {shown.map((gift, nth) => (
        <FallenGift key={nth} gift={gift} nth={nth} of={shown.length} level={level} />
      ))}
    </div>
  );
}

function FallenGift({ gift: { kind }, nth, of, level }: { readonly gift: OwnGift; readonly nth: number; readonly of: number; readonly level: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const sheet = canvas.current!;
    const { width, height } = sheet.getBoundingClientRect();
    const density = Math.min(window.devicePixelRatio || 1, 2);
    Object.assign(sheet, { width: Math.round(width * density), height: Math.round(height * density) });
    const pen = sheet.getContext("2d");
    if (pen === null) return undefined;
    pen.scale(density, density);
    const way = wayOf({ width, height }, heartOf(level), nth, of);
    let stop: (() => void) | null = null;
    let isOver = false;
    loadParcelArt(kind, lookOf(sheet)).then(
      (art) => {
        if (!isOver) stop = letFall(pen, kind, art, way, nth * APART_MS, !effectsAllowed());
      },
      // Without its pictures the words tell of it, and it waits in the lobby.
      () => undefined
    );
    return () => {
      isOver = true;
      stop?.();
    };
  }, [kind, nth, of, level]);
  return <canvas ref={canvas} data-kind={kind} />;
}
