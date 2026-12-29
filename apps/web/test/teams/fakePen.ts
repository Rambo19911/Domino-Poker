import { vi } from "vitest";

/** A canvas on a page without a screen: it takes all that is drawn, and remembers how large and how clear the pictures were that were put on it. */

export interface Drawn {
  /** As it is seen, and how clear. */
  readonly width: number;
  readonly height: number;
  readonly alpha: number;
}
export interface FakePen {
  readonly drawn: Drawn[];
  readonly canvas: HTMLCanvasElement;
}

export function fakePen(canvas: HTMLCanvasElement = document.createElement("canvas")): CanvasRenderingContext2D & FakePen {
  const drawn: Drawn[] = [];
  const kept: Record<string | symbol, unknown> = { canvas, drawn, globalAlpha: 1 };
  kept.drawImage = (_picture: unknown, _x: number, _y: number, width: number, height: number) => void drawn.push({ width, height, alpha: kept.globalAlpha as number });
  const gradient = { addColorStop: () => undefined };
  return new Proxy(kept, { get: (held, name) => (name in held ? held[name] : () => gradient) }) as never;
}

/** Every canvas of the page has such a pen, always the same one. */
export function stubPens(): void {
  const pens = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const pen = pens.get(this) ?? fakePen(this);
    pens.set(this, pen);
    return pen as never;
  });
}
