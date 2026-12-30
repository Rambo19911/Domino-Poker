"use client";

import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

import { effectsAllowed } from "../lib/effects/motion";
import { reloadGate } from "../lib/pwa/reloadGate";
import { screenShake } from "../lib/tableEffects";
import type { DrawnFx, VictoryFx } from "../lib/victory/effects/victoryFx";
import { VictoryShow } from "../lib/victory/show";
import { readyFx } from "../lib/victory/winner";
import { CrystalVictory } from "./crystal/CrystalVictory";
import { BotMark } from "./cup/BotMark";
import { PlayerAvatar } from "./PlayerAvatar";
import { PresenceContext } from "./usePresence";
import { VictoryWords, type WordsProps } from "./VictoryWords";

/** How long the winner takes to go out, as `styles/slam.css` has it. */
export const VICTORY_EXIT_MS = 320;

/** How long the still picture is looked at by who wants less motion. */
const STILL_MS = 1_200;

interface SceneProps extends WordsProps {
  readonly fx: VictoryFx;
  /** The table it is shown over is part of it. */
  readonly isAtTable?: boolean;
}

/** The winner in the middle of the effect: at a table over the whole screen, in the store in a small picture. It fills what it stands in. */
export function VictoryScene({ fx, isAtTable = false, ...words }: SceneProps) {
  return "build" in fx ? <CrystalVictory fx={fx} isAtTable={isAtTable} {...words} /> : <DrawnVictory fx={fx} {...words} />;
}

function DrawnVictory({ fx, ...words }: WordsProps & { readonly fx: DrawnFx }) {
  const { winner } = words;
  const scene = useRef<HTMLDivElement | null>(null);
  const avatar = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const flash = useRef<HTMLDivElement | null>(null);
  const playing = useRef<VictoryShow | null>(null);
  const isLeaving = useContext(PresenceContext) === "closing";

  // Passed over: what is still to be heard of it is not, though its picture takes a moment to go.
  useEffect(() => {
    if (isLeaving) playing.current?.hush();
  }, [isLeaving]);

  useLayoutEffect(() => {
    if (scene.current === null || avatar.current === null || canvas.current === null || flash.current === null) return undefined;
    const screen = { scene: scene.current, avatar: avatar.current, canvas: canvas.current, pen: canvas.current.getContext("2d"), flash: flash.current };
    const show = new VictoryShow(screen, fx, !screenShake.on());
    playing.current = show;
    if (effectsAllowed()) show.play();
    else void show.still();
    const fit = (): void => show.fit();
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      show.end();
    };
  }, [fx]);

  return (
    <div className="victoryPicture">
      <div ref={scene} className="victoryScene">
        <canvas ref={canvas} className="victoryCanvas" aria-hidden="true" />
        <div ref={avatar} className="victoryAvatar">
          <span className="victoryLight" aria-hidden="true" />
          <PlayerAvatar place="victory" src={winner.avatarSrc} instead={<BotMark />} loadout={winner.loadout} />
        </div>
        <VictoryWords {...words} />
      </div>
      <div ref={flash} className="victoryFlash" aria-hidden="true" />
    </div>
  );
}

const TITLE_ID = "victory-title";
const NAME_ID = "victory-name";

/**
 * The winner of a match over the whole table, for a few seconds: it goes on by itself,
 * or at once by a click anywhere, Escape or Enter. Nothing on the screen says so: who only looks is
 * not hurried on. `skip`: what a screen reader calls the way out. `onEnd`: what comes after it may be shown.
 */
export function VictoryOverlay({ fx: worn, title: usual, winner, skip, onEnd }: Omit<SceneProps, "titleId" | "nameId" | "isAtTable"> & { readonly skip: string; readonly onEnd: () => void }) {
  const { fx: due, title } = winner.honour ?? { fx: worn, title: usual };
  // Settled as they are shown: pictures that come later begin nothing anew.
  const [fx] = useState(() => readyFx(due));
  const overlay = useRef<HTMLDivElement | null>(null);
  const isLeaving = useContext(PresenceContext) === "closing";
  const end = useRef(onEnd);
  end.current = onEnd;

  // The result comes behind it: a page loaded anew would not show that.
  useEffect(() => reloadGate.hold(), []);

  useEffect(() => {
    if (isLeaving) return undefined;
    const picture = overlay.current;
    const before = document.activeElement;
    picture?.querySelector("button")?.focus({ preventScroll: true });
    const leave = (): void => end.current();
    const timer = window.setTimeout(leave, effectsAllowed() ? fx.ms : STILL_MS);
    const onKey = (event: KeyboardEvent): void => {
      if (isInOther(picture)) return;
      if (event.key !== "Escape" && event.key !== "Enter" && event.key !== "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key !== "Tab" && !event.repeat) leave();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      // The window that comes now gives the focus back, once it is closed, to where it was before both.
      const now = document.activeElement;
      if ((now === null || now === document.body || picture?.contains(now)) && before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, [fx, isLeaving]);

  return (
    // The keys are heard on the whole page, and the button, which lies unseen over all of it, does the same.
    <div ref={overlay} className="victory" role="dialog" aria-modal="true" aria-labelledby={`${TITLE_ID} ${NAME_ID}`} data-effect={fx.id} data-state={isLeaving ? "closing" : "open"} inert={isLeaving} onClick={onEnd}>
      <VictoryScene fx={fx} isAtTable title={title} winner={winner} titleId={TITLE_ID} nameId={NAME_ID} />
      <button type="button" className="victorySkip">
        <span className="srOnly">{skip}</span>
      </button>
    </div>
  );
}

/** A window that was open before, over this one: its keys are its own. */
function isInOther(overlay: HTMLElement | null): boolean {
  const dialog = document.activeElement?.closest('[role="dialog"]');
  return dialog != null && dialog !== overlay;
}
