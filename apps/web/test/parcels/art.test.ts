// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadParcelArt, lookOf } from "../../lib/parcels/art";
import type { Look } from "../../lib/parcels/colours";
import { loadPicture } from "../../lib/slam/picture";

/** The pictures of a wrapping as they are made ready, in a browser whose pictures are all of middle grey. */

vi.mock("../../lib/slam/picture", () => ({ loadPicture: vi.fn() }));

const LOBBY: Look = { bright: [94, 255, 216], deep: [12, 90, 73] };
const WINTER: Look = { bright: [143, 208, 255], deep: [27, 66, 101] };
let light = 0;
const put = vi.fn();

beforeEach(() => {
  light = 0;
  vi.mocked(loadPicture).mockImplementation(async (src) => ({ src, width: 640, height: 640 }) as HTMLImageElement);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const pen = {
      // All of it relief is cover: middle grey, in the zone of the first colour.
      drawImage: ({ src }: { readonly src?: string }) => void (light = src?.includes("zones") === true ? 1 : 0),
      getImageData: () => ({ data: light === 1 ? Uint8ClampedArray.of(255, 0, 0, 255) : Uint8ClampedArray.of(128, 128, 128, 255) }),
      putImageData: put,
      createRadialGradient: () => ({ addColorStop: vi.fn() })
    };
    return new Proxy(pen as object, { get: (own, name) => (name in own ? own[name as keyof typeof own] : () => undefined), set: () => true }) as never;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(loadPicture).mockReset();
  put.mockReset();
  document.body.innerHTML = "";
});

describe("the pictures of a wrapping", () => {
  it("are dyed once for a look, and again for another", async () => {
    const first = await loadParcelArt("club", LOBBY);
    expect(vi.mocked(loadPicture).mock.calls.map(([src]) => src)).toEqual(["/assets/parcels/coin.avif", ...["body", "lid", "top"].flatMap((part) => [`/assets/parcels/club-${part}.avif`, `/assets/parcels/club-${part}-zones.webp`])]);
    expect(put).toHaveBeenCalledTimes(3);
    expect([...put.mock.calls[0]![0].data]).toEqual([21, 107, 88, 255]);
    expect(await loadParcelArt("club", { ...LOBBY })).toBe(first);
    expect(put).toHaveBeenCalledTimes(3);
    await loadParcelArt("club", WINTER);
    expect([...put.mock.calls[3]![0].data]).toEqual([39, 81, 117, 255]);
  });

  it("are there large, and shrunk once for the small place", async () => {
    const { large, little } = await loadParcelArt("egg", LOBBY);
    expect(Object.values(large).map(({ width }) => width)).toEqual([640, 640, 640]);
    expect(Object.entries(little).map(([part, { width, height }]) => [part, width, height])).toEqual([["body", 320, 320], ["lid", 320, 320], ["top", 320, 320]]);
  });

  it("are asked for again after a time they did not come", async () => {
    vi.mocked(loadPicture).mockRejectedValueOnce(new Error("no network"));
    await expect(loadParcelArt("small", LOBBY)).rejects.toThrow("no network");
    await expect(loadParcelArt("small", LOBBY)).resolves.toMatchObject({ coins: { src: "/assets/parcels/coin.avif" } });
  });

  it("take the two colours of the look their place is in", () => {
    document.body.innerHTML = '<main style="--primary-rgb: 143 208 255; --wheel-arc-top-rgb: 27 66 101"><button></button></main>';
    expect(lookOf(document.querySelector("main")!)).toEqual(WINTER);
  });
});
