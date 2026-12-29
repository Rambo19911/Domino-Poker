import { readFileSync, type Stats } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { social } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

import { SAFE } from "../../apps/web/lib/teams/brand";
import { crystalGrowth, crystalPictures } from "../../apps/web/lib/teams/crystalPictures";
import { FILMS } from "../../apps/web/lib/teams/films";
import { asMember, outside } from "../../apps/web/test/teams/answers";
import { LAPTOP, playServer } from "./decor-parts";
import { mockSocial } from "./social-mocks";

// What Teams shows is there before it is opened, and a release does not send it again. A development server neither loads
// ahead nor has the worker, so here the worker itself (`public/sw.js`) runs in the browser, on a small web server that
// answers as the real one does: the tag of a file is its length and its time, and a release gives every file a new time.

const PUBLIC = join(import.meta.dirname, "../../apps/web/public");
const WORKER = readFileSync(join(PUBLIC, "sw.js"), "utf8");
const HEAVY = "domino-poker-heavy";

const FILM = FILMS.crest.film;
/** What comes ahead and is large. Which of it for whom: apps/web/test/preload/teamsAhead.test.tsx. */
const LARGE = ["/assets/teams/hall/standard.avif", SAFE, ...Object.values(FILMS).flatMap(({ film, poster }) => [poster, film]), ...Object.values(crystalPictures(9)), crystalGrowth(10)];
const bytesOf = async (path: string): Promise<number> => (await stat(join(PUBLIC, path))).size;

/** The web server of the game, for its files and its worker. */
class Site {
  version = "9.9";
  /** The line breaks after so many bytes of a file. */
  cutsAfter = Infinity;
  /** What has gone over the line since this was emptied. */
  sent: { readonly path: string; readonly status: number; readonly bytes: number }[] = [];
  private readonly server: Server = createServer((request, response) => void this.answer(request.url!, request.headers).then(({ status, headers = {}, body = Buffer.alloc(0) }) => {
    response.writeHead(status, { ...headers, "content-length": body.length });
    if (request.url!.startsWith("/assets/")) this.sent.push({ path: request.url!, status, bytes: body.length });
    if (body.length <= this.cutsAfter) return response.end(body);
    return response.write(body.subarray(0, this.cutsAfter), () => response.destroy());
  }));

  async open(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    return `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  private async answer(path: string, asked: Readonly<Record<string, string | string[] | undefined>>): Promise<{ readonly status: number; readonly headers?: Record<string, string>; readonly body?: Buffer }> {
    if (path === "/sw.js") return { status: 200, headers: { "content-type": "text/javascript", "cache-control": "no-cache" }, body: Buffer.from(WORKER.replace(/domino-poker-v[\d.]+/u, `domino-poker-v${this.version}`)) };
    if (!path.startsWith("/assets/")) return { status: 200, headers: { "content-type": "text/html" }, body: Buffer.from("<!doctype html><title>Site</title>") };
    const file: Stats | null = await stat(join(PUBLIC, path)).catch(() => null);
    if (file === null) return { status: 404 };
    const headers = { "content-type": "image/avif", "cache-control": "public, max-age=0", "accept-ranges": "bytes", etag: `W/"${file.size.toString(16)}-${this.version}"` };
    // To who wants nothing from a cache the web server gives all, whatever tag they have.
    if (asked["if-none-match"] === headers.etag && !/no-cache/u.test(String(asked["cache-control"]))) return { status: 304, headers };
    const body = await readFile(join(PUBLIC, path));
    const range = /^bytes=(\d*)-(\d+)$/u.exec(String(asked.range));
    if (range === null) return { status: 200, headers, body };
    const [from, to] = range[1] === "" ? [body.length - Number(range[2]), body.length - 1] : [Number(range[1]), Number(range[2])];
    return { status: 206, headers: { ...headers, "content-range": `bytes ${from}-${to}/${body.length}` }, body: body.subarray(from, to + 1) };
  }
}

test.describe("the worker", () => {
  let site: Site;
  let origin: string;
  test.beforeEach(async () => {
    site = new Site();
    origin = await site.open();
  });
  test.afterEach(() => site.close());

  /** The page is there, and the worker behind it. */
  async function open(page: Page): Promise<void> {
    await page.goto(origin);
    await page.evaluate(async () => {
      const taken = new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
      await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      if (navigator.serviceWorker.controller === null) await taken;
    });
  }
  async function release(page: Page, version: string): Promise<void> {
    site.version = version;
    await page.evaluate(async () => {
      const taken = new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
      await (await navigator.serviceWorker.getRegistration())!.update();
      await taken;
    });
  }
  /** Asks for files as the page does that loads ahead, or as a picture on the screen; how long each is. */
  const ask = (page: Page, paths: readonly string[], cache: RequestCache = "force-cache"): Promise<readonly number[]> =>
    page.evaluate(([all, how]) => Promise.all(all.map(async (path) => (await (await fetch(path, { cache: how })).blob()).size)), [paths, cache] as const);
  const kept = (page: Page, name: string): Promise<readonly string[]> => page.evaluate(async (cache) => (await (await caches.open(cache)).keys()).map(({ url }) => new URL(url).pathname), name);
  /** The release in which each of the large ones was asked about. */
  const askedIn = (page: Page): Promise<readonly (string | null)[]> =>
    page.evaluate(async (name) => {
      const cache = await caches.open(name);
      return Promise.all((await cache.keys()).map(async (file) => (await cache.match(file))!.headers.get("x-asked-in")));
    }, HEAVY);
  const sum = (): number => site.sent.reduce((all, { bytes }) => all + bytes, 0);

  test("keeps what is large through releases: each is asked about once, and none is sent again", async ({ page }) => {
    const sizes = await Promise.all(LARGE.map(bytesOf));
    await open(page);
    expect(await ask(page, LARGE)).toEqual(sizes);
    expect(sum()).toBe(sizes.reduce((all, one) => all + one, 0));
    await expect.poll(async () => (await kept(page, HEAVY)).length).toBe(LARGE.length);
    for (const version of ["10.0", "10.1"]) {
      await release(page, version);
      // The page has its new worker a moment before that has tidied up.
      await expect.poll(async () => [...(await page.evaluate(() => caches.keys()))].sort()).toEqual([HEAVY, `domino-poker-v${version}`].sort());
      site.sent = [];
      for (let visit = 0; visit < 2; visit += 1) {
        expect(await ask(page, LARGE)).toEqual(sizes);
        await expect.poll(() => askedIn(page)).toEqual(LARGE.map(() => `domino-poker-v${version}`));
      }
      expect(sum(), "in two visits: 2 KB of the end and of the beginning of each").toBe(2 * 2_048 * LARGE.length);
      site.sent = [];
      expect(await ask(page, LARGE, "default"), "now to show them").toEqual(sizes);
      await expect.poll(() => site.sent.map(({ status, bytes }) => `${status} ${bytes}`)).toEqual(LARGE.map(() => "304 0"));
    }
    // Used in each release, all of them are among the newest.
    expect([...(await kept(page, HEAVY))].sort()).toEqual([...LARGE].sort());
  });

  test("has all of it without a network, and a film that is played in parts from the network alone", async ({ page, context }) => {
    await open(page);
    await ask(page, LARGE);
    const part = await page.evaluate(async (film) => (await (await fetch(film, { headers: { range: "bytes=-100" } })).blob()).size, FILM);
    expect(part).toBe(100);
    await expect.poll(async () => (await kept(page, HEAVY)).length).toBe(LARGE.length);
    await context.setOffline(true);
    site.close();
    expect(await ask(page, LARGE, "default")).toEqual(await Promise.all(LARGE.map(bytesOf)));
    expect(await page.evaluate(async (film) => {
      const image = Object.assign(new Image(), { src: film });
      await image.decode();
      return image.naturalWidth;
    }, FILM)).toBe(1_280);
  });

  test("keeps nothing of a film whose line broke, and all of it the next time", async ({ page }) => {
    await open(page);
    site.cutsAfter = 100_000;
    expect(await page.evaluate((film) => fetch(film).then((answer) => answer.blob()).then(() => "whole", () => "broken"), FILM)).toBe("broken");
    expect(await kept(page, HEAVY)).toEqual([]);
    site.cutsAfter = Infinity;
    expect(await ask(page, [FILM])).toEqual([await bytesOf(FILM)]);
    await expect.poll(() => kept(page, HEAVY)).toEqual([FILM]);
  });
});

test.describe("another crest of the team while the page is open", () => {
  const [OWL, WOLF] = ["1-11-1-1-2-1-v1", "3-7-12-4-11-2-v1"] as const;

  /**
   * Every frame from now on: which crest is on the rim, and whether its picture has come. The browser of the tests keeps nothing
   * in its cache while a test answers for the server, and may ask for a picture a second time: one that has come once counts.
   */
  const watch = (page: Page, crest: string): Promise<void> =>
    page.evaluate((where) => {
      const seen = ((window as Window & { __seen?: string[] }).__seen = [] as string[]);
      const hasCome = (picture: HTMLImageElement): boolean => (picture.complete && picture.naturalWidth > 0) || performance.getEntriesByName(picture.src).length > 0;
      const look = (): void => {
        const picture = document.querySelector<HTMLImageElement>(where);
        const now = picture === null ? "none" : `${/crest\/([^?]+)/u.exec(picture.src)?.[1]} ${hasCome(picture) ? "there" : "empty"}`;
        if (seen.at(-1) !== now) seen.push(now);
        requestAnimationFrame(look);
      };
      look();
    }, crest);
  const seen = (page: Page): Promise<readonly string[]> => page.evaluate(() => (window as Window & { __seen?: string[] }).__seen!);

  for (const [place, address, crest] of [["in the lobby", "/", ".lobbyCrestRim .crestPicture img"], ["in the hall", "/#teams", ".tmStage .tmArt img"]] as const) {
    test(`${place} it takes the place of the last one at once: the place is never empty`, async ({ page }) => {
      const pictures = Object.fromEntries(await Promise.all([OWL, WOLF].map(async (code, nth) => [code, await sharp({ create: { width: 1_024, height: 1_024, channels: 3, background: ["red", "blue"][nth]! } }).webp().toBuffer()] as const)));
      const told: Record<string, object> = { "/teams/mine": asMember({ crest: OWL }), "/teams/list": { teams: [], isAnyTeam: true, joinAnotherFrom: null } };
      await playServer(page, { size: { ...LAPTOP } }, () => [], told);
      await page.route("**/teams/crest/**", async (route) => {
        const code = /crest\/([^?]+)/u.exec(route.request().url())![1]!;
        if (code === WOLF) await new Promise((resolve) => setTimeout(resolve, 700));
        await route.fulfill({ contentType: "image/webp", headers: { "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" }, body: pictures[code]! });
      });
      const { tell } = await mockSocial(page);
      await page.goto(address);
      await expect(page.locator(crest)).toHaveJSProperty("complete", true);
      await watch(page, crest);
      told["/teams/mine"] = asMember({ crest: WOLF });
      const news: social.ServerMessage = { type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null };
      await expect(async () => {
        tell(news);
        await expect.poll(async () => (await seen(page)).at(-1), { timeout: 2_500 }).toBe(`${WOLF} there`);
      }).toPass();
      expect(await seen(page)).toEqual([`${OWL} there`, `${WOLF} there`]);
      told["/teams/mine"] = outside();
    });
  }
});
