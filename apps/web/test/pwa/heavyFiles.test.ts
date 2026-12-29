import { beforeEach, describe, expect, it, vi } from "vitest";

import { Caches, file, ORIGIN, Site, startWorker } from "./workerKit";

/** The films and large pictures have a cache that a release leaves alone; what changed comes all the same. */

const HEAVY = "domino-poker-heavy";
const FILM = "/assets/teams/film/crest.avif";
const LIGHT = "/assets/shop/tab/tiles.webp";
/** As the page asks when it loads ahead, and not to show it. */
const AHEAD: RequestInit = { cache: "force-cache" };
const MB = 1024 * 1024;
/** What it costs to learn that a file is the same under a new tag. */
const LOOKED_AT = [FILM, FILM].map((path) => ({ path, status: 206, bytes: 2_048 }));

let site: Site;
let caches: Caches;
const release = (version: string) => {
  site.release();
  return startWorker(version, caches, site);
};
const bytes = (): number => site.since().reduce((sum, one) => sum + one.bytes, 0);

beforeEach(() => {
  site = new Site();
  caches = new Caches();
  site.put(FILM, file(900_000));
  site.put(LIGHT, file(20_000));
});

describe("a release", () => {
  it("leaves the heavy cache, and empties the one of the release before", async () => {
    const before = await startWorker("9.9", caches, site);
    await before(FILM, AHEAD);
    await before(LIGHT, AHEAD);
    expect([caches.paths(HEAVY), caches.paths("domino-poker-v9.9")]).toEqual([[FILM], [LIGHT]]);
    await release("10.0");
    expect([...caches.all.keys()].sort()).toEqual([HEAVY, "domino-poker-v10.0"].sort());
    expect(caches.paths(HEAVY)).toEqual([FILM]);
  });

  it.each(["/assets/teams/hall/standard.avif", "/assets/league/medal.avif", "/assets/puzzles/stage.avif"])("does not load %s again, though it has a new tag there", async (path) => {
    site.put(path, file(200_000));
    await (await startWorker("9.9", caches, site))(path, AHEAD);
    const after = await release("10.0");
    site.since();
    expect(await after(path, AHEAD)).toEqual({ length: 200_000, fill: 1 });
    expect(await after(path)).toEqual({ length: 200_000, fill: 1 });
    expect(bytes()).toBeLessThan(5_000);
  });

  it("brings what has changed by itself: the old one is given once, and loading ahead is enough for the new one to come", async () => {
    await (await startWorker("9.9", caches, site))(FILM, AHEAD);
    site.put(FILM, file(700_000, 2));
    const after = await release("10.0");
    expect(await after(FILM, AHEAD)).toEqual({ length: 900_000, fill: 1 });
    expect(await after(FILM)).toEqual({ length: 700_000, fill: 2 });
  });

  it.each([
    { what: "as long as before", length: 900_000, fill: 2 },
    { what: "longer, and else the same", length: 950_000, fill: 1 },
    { what: "shorter, and else the same", length: 700_000, fill: 1 }
  ])("brings what has changed and is $what", async ({ length, fill }) => {
    await (await startWorker("9.9", caches, site))(FILM);
    site.put(FILM, file(length, fill));
    const after = await release("10.0");
    await after(FILM);
    expect(await after(FILM)).toEqual({ length, fill });
  });

  it.each([
    { where: "at its beginning, where the pace of a film stands", from: 0, to: 1_500 },
    { where: "at its end", from: 899_000, to: 900_000 }
  ])("brings what has changed only $where", async ({ from, to }) => {
    await (await startWorker("9.9", caches, site))(FILM);
    const changed = file(900_000);
    changed.fill(2, from, to);
    site.put(FILM, changed);
    const after = await release("10.0");
    site.since();
    await after(FILM);
    expect(site.since().at(-1)).toEqual({ path: FILM, status: 200, bytes: 900_000 });
  });

  it("brings a changed file that is very small", async () => {
    await (await startWorker("9.9", caches, site))(FILM);
    site.put(FILM, file(500, 2));
    const after = await release("10.0");
    await after(FILM);
    expect(await after(FILM)).toEqual({ length: 500, fill: 2 });
  });

  it("sends a drawing again, as any light file: one may change in the middle and be as long, and end alike", async () => {
    const drawing = "/assets/league/ribbon.svg";
    site.put(drawing, file(3_000));
    await (await startWorker("9.9", caches, site))(drawing, AHEAD);
    expect(caches.paths("domino-poker-v9.9")).toEqual([drawing]);
    const after = await release("10.0");
    site.since();
    await after(drawing, AHEAD);
    expect(site.since()).toEqual([{ path: drawing, status: 200, bytes: 3_000 }]);
  });

  it("finds in the cache of a worker that knew no heavy one what that has kept", async () => {
    const old = await caches.open("domino-poker-v9.9");
    for (const path of [FILM, LIGHT]) await old.put(`${ORIGIN}${path}`, await site.answer(`${ORIGIN}${path}`));
    const after = await release("10.0");
    site.since();
    expect(caches.paths(HEAVY)).toEqual([FILM]);
    expect(await after(FILM, AHEAD)).toEqual({ length: 900_000, fill: 1 });
    expect(site.since(), "nobody has asked about it since this release").toEqual(LOOKED_AT);
  });
});

describe("a heavy file that is kept", () => {
  it("is given at once, and costs a word of the server's when it is shown, and nothing when it is loaded ahead", async () => {
    const get = await startWorker("9.9", caches, site);
    await get(FILM, AHEAD);
    expect(site.since()).toEqual([{ path: FILM, status: 200, bytes: 900_000 }]);
    await get(FILM, AHEAD);
    expect(site.since()).toEqual([]);
    const put = vi.spyOn(await caches.open(HEAVY), "put");
    await get(FILM);
    expect(site.since()).toEqual([{ path: FILM, status: 304, bytes: 0 }]);
    expect(put, "nothing is written for that").not.toHaveBeenCalled();
  });

  it("is asked about once in a release when it is only loaded ahead", async () => {
    await (await startWorker("9.9", caches, site))(FILM, AHEAD);
    const after = await release("10.0");
    site.since();
    for (let visit = 0; visit < 3; visit += 1) await after(FILM, AHEAD);
    expect(site.since()).toEqual(LOOKED_AT);
    await after(FILM);
    expect(site.since()).toEqual([{ path: FILM, status: 304, bytes: 0 }]);
  });

  it("is asked about once in a release also where its tag stays the same", async () => {
    await (await startWorker("9.9", caches, site))(FILM, AHEAD);
    const after = await startWorker("10.0", caches, site);
    site.since();
    for (let visit = 0; visit < 3; visit += 1) await after(FILM, AHEAD);
    expect(site.since()).toEqual([{ path: FILM, status: 304, bytes: 0 }]);
  });

  it("is given without a network, and stays when the server is away, breaks off or has it no more", async () => {
    const get = await startWorker("9.9", caches, site);
    await get(FILM);
    for (const fate of ["away", "cut", 502, 404, "opaque"] as const) {
      site.release();
      site.fate = fate;
      site.since();
      expect(await get(FILM), String(fate)).toEqual({ length: 900_000, fill: 1 });
      expect(site.since().length, "nobody asks a second time").toBeLessThan(2);
    }
    expect(caches.paths(HEAVY)).toEqual([FILM]);
  });

  it("is not given for a part of it: that comes from the network, and is not kept", async () => {
    const get = await startWorker("9.9", caches, site);
    const part: RequestInit = { headers: { range: "bytes=-10" } };
    expect(await get(FILM, part)).toEqual({ length: 10, fill: 1 });
    expect([caches.paths(HEAVY), caches.paths("domino-poker-v9.9")]).toEqual([[], []]);
    await get(FILM);
    expect(await get(FILM, part)).toEqual({ length: 10, fill: 1 });
  });
});

describe("what is not a whole file", () => {
  it.each(["cut", "away"] as const)("is never kept: %s", async (fate) => {
    const get = await startWorker("9.9", caches, site);
    site.fate = fate;
    await expect(get(FILM)).rejects.toThrow(TypeError);
    expect(caches.paths(HEAVY)).toEqual([]);
    site.fate = null;
    expect(await get(FILM)).toEqual({ length: 900_000, fill: 1 });
  });

  it("does not stand in for the file later, though the browser's own cache still has it: a release answers 502 for a moment", async () => {
    const get = await startWorker("9.9", caches, site);
    site.fate = 502;
    await get(FILM, AHEAD);
    site.fate = null;
    expect(await get(FILM, AHEAD)).toEqual({ length: 900_000, fill: 1 });
    expect(caches.paths(HEAVY)).toEqual([FILM]);
  });

  it.each([502, 404, "opaque"] as const)("is handed on and never kept: %s", async (fate) => {
    const get = await startWorker("9.9", caches, site);
    site.fate = fate;
    expect(await get(FILM)).toMatchObject({ length: 0 });
    expect(caches.paths(HEAVY)).toEqual([]);
  });
});

describe("the heavy cache does not grow for ever", () => {
  const film = (nth: number): string => `/assets/teams/film/${nth}.avif`;

  it("a new version leaves 60 MB of it: what nobody has asked for the longest goes", async () => {
    for (let nth = 1; nth <= 7; nth += 1) site.put(film(nth), file(10 * MB));
    const before = await startWorker("9.9", caches, site);
    for (let nth = 1; nth <= 6; nth += 1) await before(film(nth), AHEAD);
    // In the next release the first is still used, the second not any more, and one is new.
    const after = await release("10.0");
    expect(caches.paths(HEAVY)).toEqual([1, 2, 3, 4, 5, 6].map(film));
    await after(film(1), AHEAD);
    await after(film(7), AHEAD);
    await release("10.1");
    expect(caches.paths(HEAVY)).toEqual([3, 4, 5, 6, 1, 7].map(film));
  });
});
