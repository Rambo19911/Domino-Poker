import type { WheelSpinAnswer } from "@domino-poker/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { soundEffects } from "../audio/soundEffects";
import type { TellPurse } from "../auth/usePurse";
import { lessMotion } from "../effects/motion";
import type { SpinReply } from "./rewardsApi";
import { angleAt, AT_REST, heardPegs, pointerPush, spinSteps, type SpinStep, type WheelAngles, type WheelTurn } from "./wheelMotion";
import type { WheelPhase } from "./wheelView";

/** The wheel at this moment. */
export interface WheelNow {
  readonly phase: WheelPhase;
  /** Where the wheel and its ring stand; while they turn, where they will. */
  readonly angles: WheelAngles;
  readonly turn?: WheelTurn | undefined;
}

/** A spin that is shown. Its coins are paid already, and the lobby shows them in either way it ends. */
interface Showing {
  /** Goes to the result. */
  readonly finish: (heard: boolean) => void;
  /** The wheel is no longer on the page. */
  readonly leave: () => void;
}

/** Takes the steps one after another; the returned function stops them. */
function play(steps: readonly SpinStep[], onStep: (step: SpinStep) => void, onEnd: () => void): () => void {
  let timer: number | undefined;
  const go = (nth: number): void => {
    const step = steps[nth];
    if (step === undefined) return onEnd();
    onStep(step);
    timer = window.setTimeout(() => go(nth + 1), step.ms);
  };
  go(0);
  return () => window.clearTimeout(timer);
}

const REFUSED = { gone: { kind: "still" }, failed: { kind: "failed" } } as const;
const PAID_SOUNDS = ["wheelPrize", "coinClaim"] as const;

/** Asks the server for a spin and then shows it, stop by stop. */
export function useSpin({
  spin,
  onBalanceChange
}: {
  readonly spin: (ref: string) => Promise<SpinReply>;
  readonly onBalanceChange: TellPurse;
}) {
  const [now, setNow] = useState<WheelNow>({ phase: { kind: "still" }, angles: AT_REST });
  const [asking, setAsking] = useState(false);
  const { isHere, showing } = usePage();

  const show = ({ spin: drawn, balance }: WheelSpinAnswer): void => {
    const steps = spinSteps(drawn.stops, now.angles, Math.random);
    // Told now, while it is the server's latest word: of coins that come while the wheel turns this sum does not know.
    const showPrize = onBalanceChange(balance, drawn.coins);
    let stop = (): void => undefined;
    const leave = (): void => {
      stop();
      showing.current = null;
      showPrize();
    };
    const finish = (heard: boolean): void => {
      leave();
      setNow({ phase: { kind: "paid", spin: drawn }, angles: steps.at(-1)!.angles });
      if (heard) PAID_SOUNDS.forEach((sound) => soundEffects.play(sound));
    };
    const onStep = (step: SpinStep): void => {
      setNow(step);
      if (step.sound !== undefined) soundEffects.play(step.sound);
    };

    showing.current = { finish, leave };
    if (document.hidden || lessMotion()) finish(!document.hidden);
    else stop = play(steps, onStep, () => finish(true));
  };

  const start = async (ref: string): Promise<void> => {
    setAsking(true);
    const reply = await spin(ref);
    if (!isHere.current) {
      if (reply.kind === "spun") onBalanceChange(reply.answer.balance);
      return;
    }
    setAsking(false);
    if (reply.kind === "spun") show(reply.answer);
    else setNow({ phase: REFUSED[reply.kind], angles: now.angles });
  };

  return { now, asking, start, skip: () => showing.current?.finish(true) };
}

/** What a spin has to know of the page: it is over when nobody sees it, and stops when the wheel goes. */
function usePage() {
  const isHere = useRef(false);
  const showing = useRef<Showing | null>(null);

  useEffect(() => {
    isHere.current = true;
    soundEffects.loadPlace("daily");
    const onHide = (): void => {
      if (document.hidden) showing.current?.finish(false);
    };
    // What is shown then, not now.
    const onLeave = (): void => showing.current?.leave();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      isHere.current = false;
      document.removeEventListener("visibilitychange", onHide);
      onLeave();
    };
  }, []);

  return { isHere, showing };
}

/** Straight lines between so many points of a turn: nobody sees that they are not the curve. */
const FRAMES = 100;

const framesOf = (turn: WheelTurn): Keyframe[] =>
  Array.from({ length: FRAMES + 1 }, (_, nth) => ({ transform: `rotate(${angleAt(turn, (nth / FRAMES) * turn.ms)}deg)` }));

/** Moves the pointer as the pegs of a turn push it, and lets them be heard; the returned function stops it. */
function pushPointer(pointer: HTMLElement, turn: WheelTurn): () => void {
  const pegs = heardPegs(turn);
  const began = performance.now();
  let next = 0;

  const draw = (time: number): void => {
    const elapsed = time - began;
    pointer.style.transform = `rotate(${-pointerPush(turn, angleAt(turn, elapsed))}deg)`;
    const before = next;
    while (next < pegs.length && pegs[next]! <= elapsed) next += 1;
    // One sound for all that passed since the last picture.
    if (next > before) soundEffects.play("wheelTick");
    if (elapsed < turn.ms) frame = requestAnimationFrame(draw);
  };
  let frame = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(frame);
    pointer.style.transform = "";
  };
}

/**
 * Turns what the refs hold, over the place it is drawn at: its end. The browser turns the pictures by itself;
 * each frame only the pointer is moved.
 */
export function useTurning(turn: WheelTurn | undefined) {
  const wheel = useRef<HTMLDivElement>(null);
  const rim = useRef<HTMLImageElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLImageElement>(null);

  // Before the browser paints: the end must not be seen first.
  useLayoutEffect(() => {
    if (turn === undefined || typeof HTMLElement.prototype.animate !== "function") return undefined;
    const frames = framesOf(turn);
    // The rim's pegs stand on the borders of the wheel.
    const turning = (turn.ring ? [ring] : [wheel, rim]).map((part) => part.current!.animate(frames, turn.ms));
    const letGo = pushPointer(pointer.current!, turn);
    return () => {
      turning.forEach((animation) => animation.cancel());
      letGo();
    };
  }, [turn]);

  return { wheel, rim, ring, pointer };
}
