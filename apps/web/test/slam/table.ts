import { vi } from "vitest";

/** A table on a page without a screen: where each part lies is written on it, and that is what it says when it is measured. */
export function tableHtml({ phone = false, trick = 1 }: { readonly phone?: boolean; readonly trick?: number } = {}): string {
  const at = (x: number, y: number, extra = ""): string => `data-at="${x},${y}" ${extra}`;
  const tiles = Array.from({ length: trick }, (_, nth) => `<div class="${phone ? "mpmTrickTile" : "playedTileWithLabel"}"><span class="dominoTile" ${at(600 + nth * 92, 500, `data-tile="trick ${nth + 1}"`)}></span></div>`);
  const hand = [0, 1].map((nth) => `<button class="${phone ? "mpmHandTile" : "humanTileButton"}" ${at(600 + nth * 92, 900)} style="left: ${nth}px;"><span class="dominoTile" ${at(600 + nth * 92, 900, `data-tile="hand ${nth + 1}"`)}></span></button>`);
  return `<div class="${phone ? "mpmStage" : "fixedStage"}" ${at(960, 540)} style="left: 0px;"><section>${tiles.join("")}</section>${hand.join("")}<span class="hiddenTile" ${at(100, 500, 'data-tile="other"')}></span></div>`;
}

/** The table alone in its room; the table before it is gone. */
export function setTable(options: Parameters<typeof tableHtml>[0] = {}): void {
  if (document.getElementById("room") === null) document.body.insertAdjacentHTML("beforeend", '<div id="room"></div>');
  document.getElementById("room")!.innerHTML = tableHtml(options);
}

export const tile = (name: string): HTMLElement => document.querySelector<HTMLElement>(`[data-tile="${name}"]`)!;
/** Every style on the page, as it is written there. */
export const styles = (): (string | null)[] => [...document.querySelectorAll("#room *")].map((element) => element.getAttribute("style"));
/** How far a tile is drawn from its place, in pixels. */
export const moved = (name: string): number => Math.hypot(...(tile(name).style.getPropertyValue("translate") || "0px 0px").split(" ").map(Number.parseFloat));

/** Counts what is drawn, and draws nothing. `middle`: what the last picture is drawn about, on the canvas. */
export function stubPen(): { readonly drawn: () => number; readonly middle: () => readonly number[]; readonly reset: () => void; readonly pen: CanvasRenderingContext2D } {
  let drawn = 0;
  let middle: readonly number[] | null = null;
  const own = {
    setTransform: () => void (middle = null),
    translate: (...at: number[]) => void (middle ??= at)
  };
  const pen = new Proxy(own as Record<string, unknown>, {
    get: (own, name: string) => (name in own ? own[name] : name === "createRadialGradient" || name === "createLinearGradient" ? () => ({ addColorStop: vi.fn() }) : name === "drawImage" ? () => void drawn++ : () => undefined),
    set: (own, name: string, value) => ((own[name] = value), true)
  }) as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
  return { drawn: () => drawn, middle: () => middle ?? [], reset: () => (drawn = 0), pen };
}

export function stubPlaces(): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const [x = 0, y = 0] = this.dataset.at?.split(",").map(Number) ?? [];
    const [width, height] = this.dataset.at === "960,540" ? [1920, 1080] : [80, 144];
    return new DOMRect(x - width! / 2, y - height! / 2, width, height);
  });
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return this.getBoundingClientRect().left;
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.getBoundingClientRect().top;
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.getBoundingClientRect().width;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.getBoundingClientRect().height;
  });
}

/** Timers, pictures and the clock stand still until the test lets time pass. */
export const holdClock = (): void => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });

export const wantMotion = (wanted: boolean): void => void vi.stubGlobal("matchMedia", () => ({ matches: !wanted, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
