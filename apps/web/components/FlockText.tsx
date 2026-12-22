"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { effectsAllowed } from "../lib/effects/motion";
import { Flock, type Glyph } from "../lib/effects/flock";

/** Room around the text for the birds to fly in, in the text's own size. */
const ROOM = 0.7;
/** Smaller than this on the screen, in pixels, a flock is a smudge: the text is only shown. */
const SMALLEST = 28;

/**
 * The text of a countdown, made of a flock of birds: what changes flies into
 * its new shape. `Countdown` draws its text with it; a clock whose seconds come
 * from elsewhere uses it directly. It decides by itself where the effect is of
 * use, by the size the text has on the screen, so nobody has to ask. The text
 * itself stays where it is, for its place, its width and assistive technology.
 */
export function FlockText({ text }: { readonly text: string }) {
  const host = useRef<HTMLSpanElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const flock = useRef<Flock | null>(null);
  const [birds, setBirds] = useState(false);

  useLayoutEffect(() => {
    if (host.current === null || canvas.current === null) return;
    const place = effectsAllowed() ? placeOf(host.current) : null;
    if (place !== null && place.size * place.scale >= SMALLEST) flock.current ??= Flock.on(canvas.current);
    else {
      flock.current?.stop();
      flock.current = null;
    }
    setBirds(flock.current !== null);
    if (flock.current !== null && place !== null) showOn(flock.current, canvas.current, place);
  }, [text]);

  useEffect(
    () => () => {
      flock.current?.stop();
      flock.current = null;
    },
    []
  );

  return (
    <span className="flockText" ref={host} data-birds={birds || undefined}>
      <span>{text}</span>
      <canvas ref={canvas} aria-hidden="true" />
    </span>
  );
}

interface Place {
  readonly host: HTMLElement;
  readonly words: Text;
  readonly box: DOMRect;
  readonly font: string;
  readonly color: string;
  /** Of the font, in the text's own pixels. */
  readonly size: number;
  /** Of the stage the text stands on. */
  readonly scale: number;
}

/** Where the text stands and what it looks like; null while it has no size. */
function placeOf(host: HTMLElement): Place | null {
  const words = host.firstElementChild?.firstChild;
  if (!(words instanceof Text) || host.offsetWidth === 0) return null;
  const box = host.getBoundingClientRect();
  const { fontWeight, fontSize, fontFamily, color } = getComputedStyle(host);
  return { host, words, box, font: `${fontWeight} ${fontSize} ${fontFamily}`, color, size: Number.parseFloat(fontSize), scale: box.width / host.offsetWidth };
}

function showOn(flock: Flock, canvas: HTMLCanvasElement, { host, words, box, font, color, size, scale }: Place): void {
  const room = Math.round(size * ROOM);
  const width = host.offsetWidth + 2 * room;
  const height = host.offsetHeight + 2 * room;
  canvas.style.inset = `${-room}px auto auto ${-room}px`;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ascent = ascentOf(canvas, font);
  const range = document.createRange();
  const glyphs = [...words.data].flatMap((char, index): Glyph[] => {
    if (char.trim() === "") return [];
    range.setStart(words, index);
    range.setEnd(words, index + 1);
    const at = range.getBoundingClientRect();
    return [{ char, x: (at.left - box.left) / scale + room, y: (at.top - box.top) / scale + room + ascent }];
  });
  flock.show(glyphs, { font, size, color, density: Math.min((window.devicePixelRatio || 1) * scale, 3) }, width, height);
}

/** From the top of a line of this font to its baseline. */
function ascentOf(canvas: HTMLCanvasElement, font: string): number {
  const pen = canvas.getContext("2d");
  if (pen === null) return 0;
  pen.save();
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.font = font;
  const ascent = pen.measureText("0").fontBoundingBoxAscent;
  pen.restore();
  return ascent;
}
