// @vitest-environment happy-dom
import type { CrestLayers, Picture } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadPicture } from "../../lib/slam/picture";
import { wornCrestLayers } from "../../lib/teams/crestDrawing";

/** The pictures a hologram is drawn with: its sheet, and the crest as light, which the page makes itself and keeps for the next table. */

vi.mock("../../lib/slam/picture");
vi.mock("../../lib/teams/crestDrawing");

const SHEET = "/assets/shop/emblem/crest-hologram.webp";
const CODES = [1, 2, 3, 4, 5].map((figure) => `2-1-${figure}-1-9-1-v1`);
const [OWL, HORSE] = CODES as [string, string];
const LAURELLED = "2-1-1-1-9-6-v1";
const dot = (): Picture => ({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(200) });
const partsOf = (code: string): CrestLayers<Picture> => ({ shield: { light: dot(), gloss: dot() }, pattern: null, frame: dot(), figure: dot(), laurel: code === LAURELLED ? dot() : null });

let made = 0;
let gone: string[] = [];
let pictures: typeof import("../../lib/crystal/hologramPictures");
const askedFor = () => vi.mocked(wornCrestLayers).mock.calls.map(([code]) => code);

beforeEach(async () => {
  [made, gone] = [0, []];
  vi.mocked(loadPicture).mockReset().mockResolvedValue(new Image());
  vi.mocked(wornCrestLayers).mockReset().mockImplementation(async (code) => partsOf(code));
  vi.stubGlobal("ImageData", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData: () => undefined } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((take) => take(new Blob(["light"])));
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${(made += 1)}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((address) => void gone.push(address));
  // What it keeps is kept for the page: each test has a page of its own.
  vi.resetModules();
  pictures = await import("../../lib/crystal/hologramPictures");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the pictures of a hologram", () => {
  it("are here at once for the next table, each layer by its own address, and are made once", async () => {
    expect(pictures.hologramHere(OWL)).toBeUndefined();
    const [first, second] = await Promise.all([pictures.askForHologram(OWL), pictures.askForHologram(OWL)]);
    expect(first).toEqual({ crest: { laurel: null, field: "blob:1", frame: "blob:2", figure: "blob:3" } });
    expect([second, pictures.hologramHere(OWL), await pictures.askForHologram(OWL)]).toEqual([first, first, first]);
    expect([askedFor(), made]).toEqual([[OWL], 3]);
    expect(vi.mocked(loadPicture).mock.calls.map(([src]) => src).sort()).toEqual([SHEET, "blob:1", "blob:2", "blob:3"].sort());
  });

  it("have a laurel where the crest has one", async () => {
    expect((await pictures.askForHologram(LAURELLED)).crest?.laurel).toMatch(/^blob:/u);
  });

  it("are the sheet alone for who has no crest", async () => {
    expect(await pictures.askForHologram(null)).toEqual({ crest: null });
    expect([pictures.hologramHere(null), askedFor()]).toEqual([{ crest: null }, []]);
  });

  it("are whole without the crest where its parts do not come, and are asked for again at the next table", async () => {
    vi.mocked(wornCrestLayers).mockRejectedValueOnce(new Error("offline"));
    expect(await pictures.askForHologram(OWL)).toEqual({ crest: null });
    expect(pictures.hologramHere(OWL)).toBeUndefined();
    expect((await pictures.askForHologram(OWL)).crest).not.toBeNull();
  });

  it("are whole without the crest where the page cannot keep a picture", async () => {
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((take) => take(null));
    expect(await pictures.askForHologram(OWL)).toEqual({ crest: null });
  });

  it("do not come at all without the sheet, which is asked for again at the next table", async () => {
    vi.mocked(loadPicture).mockRejectedValueOnce(new Error("offline"));
    await expect(pictures.askForHologram(null)).rejects.toThrow("offline");
    expect(pictures.hologramHere(null)).toBeUndefined();
    expect(await pictures.askForHologram(null)).toEqual({ crest: null });
  });

  it("are kept for the last four crests: that of the fifth takes the place of the one asked for longest ago", async () => {
    for (const code of CODES.slice(0, 4)) await pictures.askForHologram(code);
    await pictures.askForHologram(OWL);
    await pictures.askForHologram(CODES[4]!);
    await vi.waitFor(() => expect(gone).toEqual(["blob:4", "blob:5", "blob:6"]));
    expect(CODES.map((code) => pictures.hologramHere(code) !== undefined)).toEqual([true, false, true, true, true]);
    await pictures.askForHologram(HORSE);
    expect(askedFor().filter((code) => code === HORSE)).toHaveLength(2);
  });
});
