import { writeFile } from "node:fs/promises";

import type { PlacedTile, Seat } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";

import { fullLine } from "../../apps/web/test/classic/lines";
import { eventFrame, human, listFrame, playingTable, roomFrame, roundOverTable, stateFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";
import { samePicture } from "./same-picture";

// What the players of a Classic Domino table chose their tiles to be made of: each tile of
// the line is its player's, whoever looks and from whichever seat; a hand is its owner's, in
// play and open at the round's end; and a table where nobody chose anything, or whose server
// does not say who played what, looks as before. The server is played by the test.
//
// CLASSIC_TILE_SHOTS_DIR names a folder to also write each table's picture to.

test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
test.use({ contextOptions: { reducedMotion: "reduce" } });

const shots = process.env.CLASSIC_TILE_SHOTS_DIR;

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
] as const;
type Size = (typeof SIZES)[number];
const THEMES = [undefined, "rain"] as const;

const NOW = Date.UTC(2026, 11, 22, 12);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
const NAMES = ["Marta", "Long_Name_Of_20_Char", "Aleks77", "Cids"] as const;

/** What each seat of the room chose, from the room's first seat on. */
type Chosen = readonly (string | undefined)[];
const FOUR: Chosen = ["jade", "gold", "walnut", "marble"];
const OTHERS: Chosen = ["crystal", "obsidian", "gold", "marble"];
const STANDARD = "standard";

/** A line in which the seats took turns, as far as `count` tiles; its first tile in the middle. */
function lineOf(count: number, says = true): { tiles: PlacedTile[]; first: number } {
  const tiles = fullLine().slice(0, count);
  return { tiles: says ? tiles.map((tile, at) => ({ ...tile, seat: (at % 4) as Seat })) : tiles, first: Math.floor(count / 2) };
}

const HAND = [[0, 3], [1, 2], [2, 6], [3, 5], [4, 4], [4, 6], [5, 6]].map(([side1, side2]) => ({ side1, side2 })) as { side1: 0; side2: 3 }[];
const SHORT = 7;
const LONG = 28;

interface Table {
  readonly chosen?: Chosen;
  /** The viewer's seat in the room; `null` for one who watches. */
  readonly you?: Seat | null;
  readonly count?: number;
  readonly says?: boolean;
  /** Whose turn it is; `null` once the round is over. */
  readonly turn?: Seat | null;
  readonly language?: string;
}

function tableOf({ you = 0, count = SHORT, says = true, turn = 1 }: Table): classic.ClassicTableView {
  const line = lineOf(count, says);
  const pace = { turnClock: { opensAt: NOW - 1_000, endsAt: NOW + 17_000 } };
  if (turn !== null) return playingTable(pace, { line, turn, handCounts: [7, 5, 4, 6], ...(you === null ? { hand: undefined } : { hand: HAND }) } as never);
  const hands = [HAND.slice(0, 3), HAND.slice(3, 7), [], HAND.slice(1, 4)] as never;
  const result = { kind: "out", winner: 2, gain: 41, hands, line } as const;
  return roundOverTable({ phase: { kind: "roundOver", result, nextLead: 2 }, nextRoundAt: NOW + 6_000 });
}

/** What the server says just happened: the line's last tile was played at its right end. */
function lastPlay({ count = SHORT }: Table): classic.ClassicTableEvent {
  const { left, right, seat } = lineOf(count).tiles.at(-1)!;
  return { type: "PLAYED", seat: seat!, tile: { side1: left, side2: right }, end: "right", source: "player" };
}

/** A Classic table as the server tells it, at a moment that does not pass; its last tile was just played. */
async function open(page: Page, size: Size, table: Table = {}): Promise<void> {
  const { chosen = FOUR, you = 0, language = "en" } = table;
  const seats = NAMES.map((name, seat) => human(name, { avatar: `avatar-0${seat + 1}`, ...(chosen[seat] === undefined ? {} : { loadout: { material: `mat.${chosen[seat]}` } }) })) as unknown as classic.ClassicRoomView["seats"];
  await page.setViewportSize(size);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
  await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) =>
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        const send = (frame: object) => ws.send(JSON.stringify(frame));
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: NOW });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: NOW });
        if (type === "CLASSIC_LIST_SUBSCRIBE" && you === null) send(listFrame([summary({ owner: seats[0] as never, state: "PLAYING", seats })], NOW));
        if (type !== (you === null ? "CLASSIC_VIEW" : "CLASSIC_LIST_SUBSCRIBE")) return;
        send(roomFrame({ state: "PLAYING", seats, pot: 0 }, you, NOW));
        send(stateFrame(tableOf(table), you, NOW));
        if (table.turn !== null) send(eventFrame([lastPlay(table)], tableOf(table), you, NOW));
      })
  );
  await page.goto("about:blank");
  await page.goto("/#classic-rooms");
  if (you === null) await page.locator(".classicRoomWatch").click();
  await expect(page.locator(".classicLine .classicTile")).toHaveCount(table.count ?? SHORT);
}

async function shoot(page: Page, name: string, size: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${shots}/${name}-${size.width}.png` });
}

/** A guest has the standard look: the page is put in a theme once the table is there. */
async function putOn(page: Page, theme: string | undefined): Promise<void> {
  if (theme !== undefined) await page.evaluate((id) => void (document.documentElement.dataset.theme = id), theme);
}

/** What each tile of a part of the table is made of. */
const made = (page: Page, selector: string): Promise<string[]> =>
  page.locator(`${selector}`).evaluateAll((tiles, standard) => tiles.map((tile) => (tile as HTMLElement).dataset.mat ?? standard), STANDARD);
const LINE = ".classicLine .classicTile";
const OWN = ".classicHand .classicTile";
const lineMade = (chosen: Chosen, count: number) => Array.from({ length: count }, (_, at) => chosen[at % 4] ?? STANDARD);

for (const size of SIZES)
  test.describe(`${size.width}x${size.height}`, () => {
    // A phone's screen: what is 2 px wide there is drawn with 6.
    if (size.width < 768) test.use({ deviceScaleFactor: 3 });

    for (const theme of THEMES)
      test(`four players, four materials (${theme ?? "the standard look"})`, async ({ page }) => {
        const name = theme ?? "default";
        for (const [count, chosen, turn, picture] of [[SHORT, FOUR, 0, "turn"], [SHORT, OTHERS, 1, "wait"], [LONG, FOUR, 0, "long"], [LONG, OTHERS, 1, "long-others"]] as const) {
          await open(page, size, { chosen, count, turn });
          await putOn(page, theme);
          expect(await made(page, LINE)).toEqual(lineMade(chosen, count));
          expect(await made(page, OWN)).toEqual(HAND.map(() => chosen[0]));
          await expect(page.locator(".classicLineTile.last")).toHaveCount(1);
          await shoot(page, `${picture}-${name}`, size);
        }
        // The round is over: every hand is open, and each is its owner's.
        await open(page, size, { turn: null, count: 14 });
        await putOn(page, theme);
        expect(await made(page, LINE)).toEqual(lineMade(FOUR, 14));
        expect(await made(page, ".classicSeat[data-seat='1'] .classicOpen")).toEqual(["gold", "gold", "gold", "gold"]);
        expect(await made(page, ".classicSeat[data-seat='3'] .classicOpen")).toEqual(["marble", "marble", "marble"]);
        expect(await made(page, ".classicOpen")).toHaveLength(10);
        expect((await made(page, ".classicOpen")).slice(-3)).toEqual(["jade", "jade", "jade"]);
        await shoot(page, `over-${name}`, size);
      });

    test("a tile lies in the line as it stands: its picture is as large, and it is as large as a tile without one", async ({ page }) => {
      await open(page, size, { chosen: ["jade", undefined, "walnut", "marble"], count: LONG });
      const tiles = await page.locator(LINE).evaluateAll((all) =>
        all.map((tile) => {
          const { width, height } = tile.getBoundingClientRect();
          return { lying: width > height, size: [Math.min(width, height), Math.max(width, height)], font: parseFloat(getComputedStyle(tile).fontSize), filter: getComputedStyle(tile).filter, picture: (tile as HTMLElement).dataset.mat === undefined ? null : getComputedStyle(tile).backgroundSize.split(", ").at(-1)! };
        })
      );
      expect(new Set(tiles.map(({ lying }) => lying)).size).toBe(2);
      for (const { size: drawn, font, picture, filter } of tiles) {
        // 28 of them move at once when the line gets smaller: a filter on each would be slow on a phone.
        expect(filter).toBe("none");
        expect(drawn[0]).toBeCloseTo(tiles[0]!.size[0]!, 1);
        expect(drawn[1]).toBeCloseTo(2 * drawn[0]!, 1);
        if (picture !== null) expect(parseFloat(picture) / font).toBeCloseTo(190 / 80, 2);
      }
    });
  });

for (const [who, you, language] of [["the room's third seat", 2, "lv"], ["nobody's seat", null, "en"]] as const)
  test(`the line is the same from ${who}`, async ({ page }) => {
    for (const size of [SIZES[1], SIZES[2]]) {
      await open(page, size, { you, turn: 1, language });
      expect(await made(page, LINE)).toEqual(lineMade(FOUR, SHORT));
      expect(await made(page, OWN)).toEqual(you === null ? [] : HAND.map(() => FOUR[you]));
      await shoot(page, `from-${you ?? "outside"}-${language}`, size);
    }
  });

/**
 * Without the first game's hint, what moves by itself, and the mark behind the line, which the
 * browser does not scale the same twice: two pictures of one table are then the same to the pixel.
 */
const STILL = ".classicTutorial, .classicEmblem { display: none } .gameShell { background: #14201c !important } .gameShell::before, .gameShell::after { display: none !important } nextjs-portal { display: none } *, *::before, *::after { backdrop-filter: none !important; animation: none !important; transition: none !important }";

async function still(page: Page, name: string, size: Size): Promise<Buffer> {
  await page.waitForLoadState("networkidle");
  await page.addStyleTag({ content: STILL });
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  // Until nothing changes any more: a busy computer draws the last of it late.
  let [before, picture]: [Buffer, Buffer] = [Buffer.alloc(0), await page.screenshot()];
  for (let tries = 0; tries < 20 && !picture.equals(before); tries += 1) {
    await page.waitForTimeout(300);
    [before, picture] = [picture, await page.screenshot()];
  }
  if (shots !== undefined) await writeFile(`${shots}/plain-${name}-${size.width}.png`, picture);
  return picture;
}

test("a table without materials, one whose server does not say who played what, and one shown with all tiles the same look the same to the pixel", async ({ page }) => {
  test.setTimeout(120_000);
  for (const size of [SIZES[1], SIZES[2]])
    for (const turn of [0, 1, null] as const) {
      const [nobody, line] = [{ chosen: [], turn }, ".classicLine .classicTile[data-mat]"];
      await open(page, size, nobody);
      const plain = await still(page, `${turn ?? "over"}`, size);
      // A busy computer may still be drawing: what differs then is gone in the next picture.
      const looksPlain = (name: string) => expect(async () => expect(await samePicture(await still(page, `${turn ?? "over"}-${name}`, size), plain), name).toBe(true)).toPass({ timeout: 15_000 });

      await open(page, size, { ...nobody, says: false });
      await looksPlain("unsaid");

      // The line of an older server is of standard tiles also where the players have chosen.
      await open(page, size, { turn, says: false });
      await expect(page.locator(line)).toHaveCount(0);

      await page.addInitScript(() => localStorage.setItem("domino-poker-uniform-tiles", "on"));
      await open(page, size, { turn });
      await expect(page.locator("[data-mat]")).toHaveCount(0);
      await looksPlain("same");
      await page.addInitScript(() => localStorage.removeItem("domino-poker-uniform-tiles"));
    }
});
