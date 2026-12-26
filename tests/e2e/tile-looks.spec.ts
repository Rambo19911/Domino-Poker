import { getFullSet } from "@domino-poker/core";
import type { PlacedTile, Seat } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { test } from "./strong-computer";

import { tileLook } from "../../apps/web/lib/tileLook";
import { fullLine } from "../../apps/web/test/classic/lines";
import { eventFrame, human, listFrame, playingTable, roomFrame, stateFrame } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";

// What a tile is made of never hides what the game says of it. Measured in the picture the
// browser draws, on the page that shows every material in every state
// (apps/web/app/dev/tile-looks): the pips are read against the face right around them, and a
// tile that may not be played is told from one that may, in every theme. The same for what is
// engraved on a tile; and at the tables themselves, how an engraved tile is drawn at the size
// it has on the screen, and that a relic lights up once, when it is played.
//
// TILE_SHOTS_DIR names a folder to also write the page's pictures to.

const shots = process.env.TILE_SHOTS_DIR;

const MATERIALS = ["Walnut", "Obsidian", "Jade", "Marble", "Crystal", "Forged Gold"] as const;
const THEMES = ["default", "twilight", "rain", "pop-out", "confetti", "bubbles", "luminous"] as const;
const ROOMS = ["sp", "mp"] as const;

/** Text a player reads; a hand that waits is a little quieter; a tile that may not be played is only counted, like a drawing. */
const leastContrast = (name: string): number => (name.endsWith("off") ? 3 : name.endsWith("wait") ? 4 : 4.5);

// As sharp as a phone's screen: a pip there is 4 px wide, and its edge would be all that is measured.
// The page comes whole from the server; without its scripts nothing is drawn over it and nothing puts back what a test changes.
test.use({ deviceScaleFactor: 3, javaScriptEnabled: false });

async function open(page: Page, theme: string = "default", room: string = "sp", game: string = "poker", show: string = "looks"): Promise<void> {
  await page.goto(`/dev/tile-looks?theme=${theme}&room=${room}&game=${game}&show=${show}`);
  await painted(page);
}

/** The tiles' pictures are there and drawn. A part that was put aside asks for its own again when it is shown. */
async function painted(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const layers = [...document.querySelectorAll("[data-mat], [data-vault]")].flatMap((tile) => [getComputedStyle(tile), getComputedStyle(tile, "::before")]);
    const pictures = layers.flatMap(({ backgroundImage }) => [...backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map(([, src]) => src!));
    await Promise.all([...new Set(pictures)].map((src) => Object.assign(new Image(), { src }).decode()));
  });
}

interface Measured {
  /** Where the tile is on the page: its material, size and state. */
  readonly name: string;
  /** The pip that is the hardest to see, against the place beside it that is the most like it. */
  readonly contrast: number;
  /** The middle colours of the pips, the edge and the face, in CIE Lab. */
  readonly pip: Lab;
  readonly edge: Lab;
  readonly face: Lab;
  /** A trump's or an ace's line inside the edge, against the face beside it: half of the line is better seen than this. */
  readonly line: number;
}
type Lab = readonly [number, number, number];

const difference = (a: Lab, b: Lab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Measures the tiles of the looks chosen, Domino Poker's or Classic's, in one screenshot of the page. */
async function measure(page: Page, looks: string, kind: ".dominoTile" | ".classicTile" = ".dominoTile"): Promise<Measured[]> {
  const tiles = page.locator(`${looks} [data-state] ${kind}`);
  // A picture of the whole page takes a computer without a graphics card many seconds: what is not measured is put aside.
  await tiles.evaluateAll((all) => {
    for (const part of document.querySelectorAll<HTMLElement>("[data-look], [data-size], [data-state]")) part.hidden = !all.some((tile) => part.contains(tile));
    document.head.insertAdjacentHTML("beforeend", "<style>[hidden] { display: none !important }</style>");
  });
  await painted(page);
  const picture = (await page.screenshot({ animations: "disabled", fullPage: true })).toString("base64");
  return tiles.evaluateAll(async (tiles, data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    type Pixel = readonly [number, number, number];
    const light = ([r, g, b]: Pixel) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lab = (found: readonly Pixel[]): [number, number, number] => {
      const [r, g, b] = [0, 1, 2].map((channel) => mean(found.map((pixel) => pixel[channel]!))) as [number, number, number];
      const root = (value: number) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
      const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, light([r, g, b]), (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089].map(root) as [number, number, number];
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    return tiles.map((tile) => {
      const box = tile.getBoundingClientRect();
      const [left, top] = [Math.floor((box.left + scrollX) * devicePixelRatio), Math.floor((box.top + scrollY) * devicePixelRatio)];
      const [width, height] = [Math.ceil(box.width * devicePixelRatio), Math.ceil(box.height * devicePixelRatio)];
      const { data: bytes } = context.getImageData(left, top, width, height);
      const pixel = (x: number, y: number) => [0, 1, 2].map((channel) => linear(bytes[(y * width + x) * 4 + channel]! / 255)) as unknown as Pixel;
      const pips = [...tile.querySelectorAll(".pip, .classicHalf i.on")].map((pip) => {
        const at = pip.getBoundingClientRect();
        const r = (at.width / 2) * devicePixelRatio;
        return { x: (at.left + scrollX) * devicePixelRatio - left + r, y: (at.top + scrollY) * devicePixelRatio - top + r, r };
      });
      type Pip = (typeof pips)[number];
      const away = (pip: Pip, x: number, y: number) => Math.hypot(x + 0.5 - pip.x, y + 0.5 - pip.y) / pip.r;
      /** Every pixel from `from` to `to` radii away from the pip's middle, but not of another pip. */
      const around = (pip: Pip, from: number, to: number): Pixel[] => {
        const found: Pixel[] = [];
        for (let y = Math.floor(pip.y - to * pip.r); y <= pip.y + to * pip.r; y++)
          for (let x = Math.floor(pip.x - to * pip.r); x <= pip.x + to * pip.r; x++)
            if (away(pip, x, y) >= from && away(pip, x, y) <= to && !pips.some((other) => other !== pip && away(other, x, y) < 1.6)) found.push(pixel(x, y));
        return found;
      };
      const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const contrasts = pips.map((pip) => {
        const own = mean(around(pip, 0, 0.5).map(light));
        return Math.min(...around(pip, 1.6, 2.4).map((face) => contrast(own, light(face))));
      });
      const middle = Math.round(height / 4);
      const across = (from: number) => Math.floor((from * box.width * devicePixelRatio) / 80);
      const line = Array.from({ length: middle }, (_, at) => contrast(light(pixel(across(4), middle + at)), light(pixel(across(6.5), middle + at)))).sort((a, b) => a - b);
      const place = (name: string) => tile.closest<HTMLElement>(`[data-${name}]`)?.dataset[name] ?? "";
      return {
        name: `${place("look")}, ${place("size")}, ${place("state")}`,
        contrast: Math.min(...contrasts),
        pip: lab(pips.flatMap((pip) => around(pip, 0, 0.5))),
        edge: lab(Array.from({ length: middle }, (_, at) => pixel(across(1), middle + at))),
        face: lab(pips.flatMap((pip) => around(pip, 1.6, 2.4))),
        line: line[Math.floor(line.length / 2)]!
      };
    });
  }, picture);
}

for (const look of MATERIALS) {
  test(`${look}: the pips are read in every state and size`, async ({ page }) => {
    await open(page);
    const measured = await measure(page, `[data-look="${look}"]`);
    expect(measured).toHaveLength(12);
    if (shots !== undefined) for (const { name, contrast, pip, edge, face } of measured) console.log(name, contrast.toFixed(2), ...[pip, edge, face].map((lab) => lab.map(Math.round).join("/")));
    for (const { name, contrast } of measured) expect.soft(contrast, name).toBeGreaterThanOrEqual(leastContrast(name));
    // The same tile open and off, both without the theme's accent.
    for (const size of ["computer", "phone"]) {
      const [open, off] = ["plain", "off"].map((state) => measured.find(({ name }) => name === `${look}, ${size}, ${state}`)!) as [Measured, Measured];
      expect.soft(Math.max(difference(open.pip, off.pip), difference(open.face, off.face)), `${look}, ${size}: off beside open`).toBeGreaterThan(25);
    }
  });

  // On a phone a full line is of tiles 12 px wide: their pips are 2 px.
  test(`${look}: the pips are read on Classic's tiles, in the hand and at every size of the line`, async ({ page }) => {
    await open(page, "default", "sp", "classic");
    const measured = await measure(page, `[data-look="${look}"]`, ".classicTile");
    expect(measured).toHaveLength(2 * 4 + 4 * 3);
    if (shots !== undefined) for (const { name, contrast } of measured) console.log(name, contrast.toFixed(2));
    for (const { name, contrast } of measured) expect.soft(contrast, name).toBeGreaterThanOrEqual(leastContrast(name));
  });

  // Each tile shows another part of the picture, with other veins and lights in it.
  test(`${look}: the pips are read on each of the 28 tiles`, async ({ page }) => {
    await open(page);
    await page.locator(`[data-look="${look}"] [data-size="computer"] .dominoTile`).first().evaluate((_, { shifts, look: name }) => {
      const states = ["plain", "ace", "off", "wait"].map((state) => document.querySelector(`[data-look="${name}"] [data-size="computer"] [data-state="${state}"]`)!);
      const sheet = document.createElement("div");
      sheet.dataset.look = `every ${name}`;
      sheet.dataset.size = "computer";
      sheet.style.cssText = "display: grid; grid-template-columns: repeat(14, 80px); gap: 8px";
      for (const state of states)
        for (const { x, y } of shifts) {
          const copy = state.cloneNode(true) as HTMLElement;
          copy.querySelector("figcaption")!.remove();
          copy.style.margin = "0";
          copy.querySelector<HTMLElement>(".dominoTile")!.style.cssText = `--m-x: ${x}px; --m-y: ${y}px`;
          sheet.append(copy);
        }
      document.querySelector("main")!.replaceChildren(sheet);
    }, { look, shifts: getFullSet().map((tile) => tileLook(tile, "open", { material: `mat.${look === "Forged Gold" ? "gold" : look.toLowerCase()}` }).material!.shift) });
    const measured = await measure(page, `[data-look="every ${look}"]`);
    expect(measured).toHaveLength(4 * 28);
    for (const state of ["plain", "ace", "off", "wait"]) {
      const worst = Math.min(...measured.filter(({ name }) => name.endsWith(state)).map(({ contrast }) => contrast));
      if (shots !== undefined) console.log("every", look, state, worst.toFixed(2));
      expect.soft(worst, state).toBeGreaterThanOrEqual(leastContrast(state));
    }
  });
}

test("a trump is seen to be one on every material, in every theme's room", async ({ page }) => {
  test.setTimeout(360_000);
  for (const theme of THEMES)
    for (const room of ROOMS) {
      await open(page, theme, room);
      const trumps = (await measure(page, '[data-look]:not([data-look="Standard"]) [data-size="computer"]')).filter(({ name }) => name.endsWith("computer, trump"));
      expect(trumps).toHaveLength(MATERIALS.length);
      if (shots !== undefined) console.log("line", theme, room, trumps.map(({ line }) => line.toFixed(1)).join(" "));
      for (const { name, line } of trumps) expect.soft(line, `${theme} ${room}: ${name}`).toBeGreaterThanOrEqual(3);
    }
});

// ---- what the vault engraves on a tile ----

/** Every tile of the page of engravings. It is higher than one picture can be: one part of it after another. */
async function measureEngraved(page: Page, game: "poker" | "classic"): Promise<Measured[]> {
  await open(page, "default", "sp", game, "engravings");
  // Two tiles can be compared where they lie on whole pixels, which the words under them are not of, and on one colour: the standard tile is seen through in part.
  await page.evaluate(() => {
    const plain = document.createElement("style");
    plain.textContent = "figcaption { display: none } .gameShell { background: #14201c !important } .gameShell::before, .gameShell::after { display: none !important }";
    document.head.append(plain);
  });
  const parts = page.locator("main > section");
  const measured: Measured[] = [];
  for (let at = 0; at < (await parts.count()); at++) {
    await parts.evaluateAll((all, shown) => all.forEach((part, index) => ((part as HTMLElement).style.display = index === shown ? "" : "none")), at);
    measured.push(...(await measure(page, `main > section:nth-child(${at + 1})`, game === "poker" ? ".dominoTile" : ".classicTile")));
  }
  return measured;
}

for (const game of ["poker", "classic"] as const)
  test(`the pips are read through every engraving, and each is told from the others and from none (${game})`, async ({ page }) => {
    test.setTimeout(120_000);
    const measured = await measureEngraved(page, game);
    const of = (material: string, engraving: string, size: string, state: string) => measured.find(({ name }) => name === `${material}, ${engraving}, ${size}, ${state}`);
    expect(measured).toHaveLength(game === "poker" ? 3 * 12 + 7 * 3 * 4 * 4 : 3 * 20 + 7 * 3 * 4 * 3);
    for (const { name, contrast } of measured) {
      const [material, , size, state] = name.split(", ") as [string, string, string, string];
      // On the standard tile, and where a pip is under 3 px, it is not all as clear without one either: an engraving takes nothing from it.
      const own = of(material, "none", size, state)?.contrast ?? 0;
      expect.soft(contrast, name).toBeGreaterThanOrEqual(material === "Standard" || size === "small" ? own * 0.95 : leastContrast(name));
    }
    const plain = game === "poker" ? "plain" : "lying";
    for (const material of ["Standard", ...MATERIALS])
      for (const size of game === "poker" ? ["computer", "phone", "small"] : ["line 53", "line 32", "line 20"]) {
        const [none, silver, gold, relic] = ["none", "silver", "gold", "relic"].map((engraving) => of(material, engraving, size, plain)!.edge) as [Lab, Lab, Lab, Lab];
        for (const [a, b, pair] of [[silver, gold, "silver, gold"], [gold, relic, "gold, relic"], [relic, silver, "relic, silver"], [none, silver, "none, silver"], [none, relic, "none, relic"]] as const) expect.soft(difference(a, b), `${material}, ${size}: ${pair}`).toBeGreaterThan(20);
      }
  });

test("an engraving loses its colour on a tile that may not be played, and keeps it on one that waits", async ({ page }) => {
  const measured = await measureEngraved(page, "poker");
  const colour = ([, a, b]: Lab) => Math.hypot(a, b);
  for (const { name, edge } of measured.filter((tile) => tile.name.endsWith("off") && !tile.name.includes("none"))) expect.soft(colour(edge), name).toBeLessThan(5);
  const waiting = measured.filter(({ name }) => /^Standard, (gold|relic), computer, wait$/.test(name));
  expect(waiting).toHaveLength(2);
  for (const { name, edge } of waiting) expect(colour(edge), name).toBeGreaterThan(15);
});

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
const NOW = Date.UTC(2026, 11, 22, 12);
const NAMES = ["Marta", "Janis", "Aleks77", "Cids"] as const;
const RELIC = "3".repeat(28);
const GOLD = "2".repeat(28);
const MIXED = getFullSet().map((_, at) => at % 4).join("");
/** The viewer, then all relic, all gold, and one with every fourth tile not engraved. */
const VAULTS: readonly PublicLoadout[] = [{ vault: RELIC, material: "mat.walnut" }, { vault: RELIC }, { vault: GOLD, material: "mat.marble" }, { vault: MIXED }];

/** Answers a client's socket as the game server would; `greet` sends what the table needs. */
async function serve(page: Page, on: string, greet: (send: (event: object) => void) => void): Promise<(event: object) => void> {
  let socket: WebSocketRoute | undefined;
  const send = (event: object) => socket!.send(JSON.stringify(event));
  await page.route((url) => Number(url.port) === serverPort, (route) => route.fulfill({ status: 404, headers: CORS, body: "{}" }));
  await page.routeWebSocket(
    (url) => Number(url.port) === serverPort && url.pathname === "/ws",
    (ws) => {
      socket = ws;
      ws.onMessage((data) => {
        const { type, clientTime } = JSON.parse(String(data)) as { type: string; clientTime?: number };
        if (type === "PING") send({ type: "PONG", clientTime, serverNow: NOW });
        if (type === "HELLO") send({ type: "WELCOME", sessionId: "e2e", playerId: "p0", displayId: "Marta", reconnectToken: "e2e", serverNow: NOW });
        if (type === on) greet(send);
      });
    }
  );
  return send;
}

const TRICK = [[1, [5, 2]], [2, [1, 1]], [3, [5, 5]], [0, [5, 4]]] as const;
const HAND = [[6, 6], [5, 3], [4, 0], [2, 0], [3, 3], [6, 1], [5, 0]] as const;
const tileOf = ([side1, side2]: readonly [number, number]) => ({ side1, side2 });

/** Domino Poker's table with `played` tiles in the trick, and `score` points for everyone. */
function pokerAt(played: number, seq: number, score = 0): object {
  const snapshot = {
    gameId: "r1", phase: "playing", currentRound: 1, totalRounds: 7, dealerIndex: 0, currentPlayerIndex: played % 4 === 3 ? 0 : (played + 1) % 4, trickLeaderIndex: 1,
    isTrumpLead: false, isAceLead: false, leadTile: tileOf([5, 2]), requiredNumber: 5,
    currentTrick: TRICK.slice(0, played).map(([playerIndex, tile], at) => ({ playerIndex, tile: tileOf(tile), ...(at === 0 ? { declaredNumber: 5 } : {}) })),
    completedTricks: [], trickWinners: [], trickValidations: [],
    players: NAMES.map((_, index) => ({ playerId: `p${index}`, name: NAMES[index], seatIndex: index, isAI: false, status: "active", connectionState: "connected", inactiveScore: 0, autoPlayEnabled: false, bid: 2, tricksWon: 0, totalScore: score, handCount: 7 })),
    eventSeq: seq, deadlineAt: NOW + 24_000, turnId: `t${seq}`, viewerPlayerId: "p0", hand: HAND.map(tileOf)
  };
  return { type: "STATE_SNAPSHOT", roomId: "r1", seq, serverNow: NOW, snapshot };
}

async function openPoker(page: Page, size: { width: number; height: number }, played = 3, looks: readonly PublicLoadout[] = VAULTS): Promise<(event: object) => void> {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  const send = await serve(page, "HELLO", (say) => {
    say({ type: "LOBBY_STATE", rooms: [], onlineCount: 4 });
    const seats = NAMES.map((displayId, index) => ({ index, kind: "human", displayId, isHost: index === 0, isAI: false, avatar: `avatar-0${index + 1}`, loadout: looks[index] }));
    say({ type: "ROOM_VIEW", room: { id: "r1", code: "ABC123", visibility: "public", isPrivate: false, status: "IN_GAME", seatsFilled: 4, seatsTotal: 4, hostDisplayId: "Marta", createdAt: NOW, expiresAt: NOW + 600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats } });
    say(pokerAt(played, 1));
  });
  await page.goto("/");
  await expect(page.locator(TRICK_TILES)).toHaveCount(played);
  return send;
}

const TRICK_TILES = ".playedTileWithLabel .dominoTile, .mpmTrickTile .dominoTile";

/** Classic's table with the first `count` tiles of a full line; the last one was just played. */
async function openClassic(page: Page, size: { width: number; height: number }, count: number, looks: readonly PublicLoadout[] = VAULTS): Promise<(count: number) => void> {
  const seats = NAMES.map((name, seat) => human(name, { avatar: `avatar-0${seat + 1}`, loadout: looks[seat]! }));
  const lineOf = (tiles: number) => ({ tiles: fullLine().slice(0, tiles).map((tile, index) => ({ ...tile, seat: (index % 4) as Seat })) as PlacedTile[], first: 0 });
  const at = (tiles: number) => playingTable({ turnClock: { opensAt: NOW - 1_000, endsAt: NOW + 17_000 } }, { line: lineOf(tiles), turn: 1, handCounts: [7, 5, 4, 6], hand: HAND.map(tileOf) } as never);
  await page.setViewportSize(size);
  await page.clock.setFixedTime(NOW);
  const send = await serve(page, "CLASSIC_LIST_SUBSCRIBE", (say) => {
    say(listFrame([], NOW));
    say(roomFrame({ state: "PLAYING", seats: seats as never, pot: 0 }, 0, NOW));
    say(stateFrame(at(count), 0, NOW));
  });
  await page.goto("/#classic-rooms");
  await expect(page.locator(".classicLine .classicTile")).toHaveCount(count);
  return (tiles) => {
    const { left, right, seat } = lineOf(tiles).tiles.at(-1)!;
    send(eventFrame([{ type: "PLAYED", seat: seat!, tile: { side1: left, side2: right }, end: "right", source: "player" }], at(tiles), 0, NOW));
  };
}

/** For every engraved tile on the page: its short side on the screen, how much of it the ornament covers, and whether it has the plain metal edge. */
const engraved = (page: Page) =>
  page.locator("[data-vault]").evaluateAll((tiles) =>
    tiles.map((tile) => {
      const { width, height } = tile.getBoundingClientRect();
      const drawn = getComputedStyle(tile, "::before");
      // How wide the drawing is: the browser tells it only as a sum, so something in the tile is made as wide.
      const probe = tile.appendChild(document.createElement("i"));
      probe.style.cssText = `position: absolute; width: ${drawn.getPropertyValue("--v-drawing")}`;
      const share = probe.offsetWidth / (tile as HTMLElement).offsetWidth;
      probe.remove();
      return { side: Math.min(width, height), ornament: Math.round(share * 10) / 10, edge: !/^[^)]+\) 0px 0px 0px 0px inset/.test(drawn.boxShadow) };
    })
  );

test.describe("at a table", () => {
  test.use({ javaScriptEnabled: true, contextOptions: { reducedMotion: "reduce" } });

  // Around where the tiles become smaller than 40 px, on a computer and on a phone.
  // None so near it that a scrollbar shown for a moment would decide.
  for (const [width, height] of [[1920, 1080], [1366, 768], [1000, 900], [940, 900], [1366, 530], [390, 844], [340, 760], [325, 760], [390, 700], [320, 568]] as const) {
    test(`a tile of 40 px or more on the screen has the ornament, a smaller one the metal's edge (${width}x${height})`, async ({ page }) => {
      await openPoker(page, { width, height });
      const tiles = await engraved(page);
      expect(tiles).toHaveLength(7 + 3);
      for (const { side, ornament, edge } of tiles) expect({ side, ornament, edge }).toEqual({ side, ornament: side >= 40 ? 1 : 0, edge: side < 40 });
    });

    test(`the same in Classic Domino (${width}x${height})`, async ({ page }) => {
      test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
      for (const count of [5, 28]) {
        await page.goto("about:blank");
        await openClassic(page, { width, height }, count);
        const tiles = await engraved(page);
        expect(tiles.length).toBeGreaterThan(count - 2);
        for (const { side, ornament, edge } of tiles) expect({ side, ornament, edge }).toEqual({ side, ornament: side >= 40 ? 1 : 0, edge: side < 40 });
      }
    });
  }

  // The viewer holds one trump, 6-1. The third player's is on the table, and is of who has gold.
  for (const [width, height] of [[1920, 1080], [1366, 768], [390, 844], [320, 568]] as const) {
    test(`the trumps of who has all eight in relic have a star, clear of the pips and inside the tile (${width}x${height})`, async ({ page }) => {
      await openPoker(page, { width, height });
      await expect(page.locator(".trumpSpark")).toHaveCount(1);
      await page.goto("about:blank");
      await openPoker(page, { width, height }, 3, [VAULTS[0]!, {}, { vault: RELIC, material: "mat.marble" }, { vault: RELIC }]);
      const stars = await page.locator(".dominoTile:has(> .trumpSpark)").evaluateAll((tiles) =>
        tiles.map((tile) => {
          const [box, star] = [tile.getBoundingClientRect(), tile.querySelector(".trumpSpark")!.getBoundingClientRect()];
          const clear = [...tile.querySelectorAll(".pip")].every((pip) => {
            const at = pip.getBoundingClientRect();
            return at.left >= star.right || at.top >= star.bottom;
          });
          return {
            pips: [...tile.querySelectorAll(".tileHalf")].map((half) => half.querySelectorAll(".pip").length).join("-"),
            inside: star.left > box.left && star.top > box.top && star.right < box.right && star.bottom < box.bottom,
            clear,
            group: star.width < tile.querySelector(".pips")!.getBoundingClientRect().width / 2,
            still: tile.getAnimations({ subtree: true }).length
          };
        })
      );
      expect(stars.map(({ pips }) => pips).sort()).toEqual(["1-1", "6-1"]);
      for (const { pips, ...star } of stars) expect(star, pips).toEqual({ inside: true, clear: true, group: true, still: 0 });
    });
  }

  test("the title that is a reward is written whole inside a phone's round avatars", async ({ page }) => {
    const lord = { title: "reward.title.lord-of-doubles" };
    await openPoker(page, { width: 390, height: 844 }, 3, NAMES.map(() => lord));
    const titles = page.locator(".mpmProfileTitle");
    await expect(titles).toHaveText(NAMES.map(() => "Lord of Doubles"));
    const outside = await titles.evaluateAll((all) =>
      all.map((title) => {
        const circle = title.closest(".mpmProfile")!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(title);
        const words = range.getBoundingClientRect();
        // The letters stand on a line a fifth of its height above the box's foot.
        const foot = words.bottom - words.height / 5;
        return Math.max(...[words.left, words.right].map((x) => Math.hypot(x - circle.left - circle.width / 2, foot - circle.top - circle.height / 2))) - circle.width / 2;
      })
    );
    for (const past of outside) expect(past).toBeLessThanOrEqual(0);
  });

  test("with less motion a relic does not light up", async ({ page }) => {
    const send = await openPoker(page, { width: 1366, height: 768 });
    send(pokerAt(4, 2));
    await expect(page.locator(TRICK_TILES)).toHaveCount(4);
    expect(await lit(page)).toEqual([]);
  });
});

/** The tiles a relic's light passes over now. */
const lit = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    document.getAnimations().flatMap((animation) => {
      const effect = animation.effect as KeyframeEffect;
      return (animation as CSSAnimation).animationName === "vaultShimmer" ? [[...effect.target!.querySelectorAll(".tileHalf, .classicHalf")].map((half) => half.querySelectorAll(".pip, i.on").length).join("-")] : [];
    })
  );

/**
 * Every light that starts, ends or is cut short from now on, with its tile. The browser starts a light
 * only once it has drawn the tile, on a busy machine more than half a second after the tile is there: so
 * a test waits for the light's own end, and not for a time.
 */
async function watchLights(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { lights: string[] }).lights = []);
    for (const type of ["animationstart", "animationend", "animationcancel"] as const) {
      document.addEventListener(type, ({ animationName, target }) => {
        if (animationName === "vaultShimmer") seen.push(`${type} ${[...(target as Element).querySelectorAll(".tileHalf, .classicHalf")].map((half) => half.querySelectorAll(".pip, i.on").length).join("-")}`);
      });
    }
  });
  return () => page.evaluate(() => (window as unknown as { lights: string[] }).lights);
}

test.describe("a relic that is played", () => {
  test.use({ javaScriptEnabled: true, contextOptions: { reducedMotion: "no-preference" } });

  for (const [width, height] of [[1366, 768], [390, 844]] as const) {
    test(`lights up once, by itself, and once it is over nothing of it runs (${width}px)`, async ({ page }) => {
      // The first tile is a relic too; so are the seven in the hand.
      const send = await openPoker(page, { width, height }, 3);
      expect(await lit(page)).toEqual([]);
      const lights = await watchLights(page);
      send(pokerAt(4, 2));
      await expect.poll(lights).toEqual(["animationstart 5-4", "animationend 5-4"]);
      expect(await lit(page)).toEqual([]);
      // The same table told once more, as after a lost connection. The score says when it is drawn.
      send(pokerAt(4, 3, 87));
      await expect(page.getByText("87").filter({ visible: true }).first()).toBeVisible();
      expect(await lit(page)).toEqual([]);
      expect(await lights()).toHaveLength(2);
    });

    test(`is the only one lit when a line of 27 relics grows (Classic, ${width}px)`, async ({ page }) => {
      test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
      const grow = await openClassic(page, { width, height }, 27, NAMES.map(() => ({ vault: RELIC })));
      expect((await lit(page)).length).toBeLessThanOrEqual(1);
      await expect.poll(() => lit(page)).toEqual([]);
      const lights = await watchLights(page);
      grow(28);
      const { left, right } = fullLine()[27]!;
      await expect.poll(lights).toEqual([`animationstart ${left}-${right}`, `animationend ${left}-${right}`]);
      expect(await lit(page)).toEqual([]);
    });
  }
});

test.describe("pictures of the tables", () => {
  test.use({ javaScriptEnabled: true, contextOptions: { reducedMotion: "reduce" } });

  for (const [width, height, language] of [[1920, 1080, "lv"], [1366, 768, "en"], [390, 844, "lv"]] as const) {
    const size = { width, height };
    const shoot = async (page: Page, name: string) => {
      for (const theme of ["default", "rain"]) {
        await page.evaluate((id) => {
          document.documentElement.dataset.theme = id;
          document.querySelector("nextjs-portal")?.remove();
          return Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
        }, theme);
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${shots}/${name}-${width}-${language}-${theme}.png` });
      }
    };
    const prepare = async (page: Page) => {
      test.skip(shots === undefined, "TILE_SHOTS_DIR names no folder");
      test.setTimeout(90_000);
      await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    };

    test(`Domino Poker with others (${width}px)`, async ({ page }) => {
      await prepare(page);
      for (const played of [3, 4]) {
        await page.goto("about:blank");
        await openPoker(page, size, played);
        await shoot(page, played === 3 ? "poker-turn" : "poker-wait");
      }
    });

    // Everyone has the whole vault in relic, and what it gives.
    test(`Domino Poker with sparkling trumps (${width}px)`, async ({ page }) => {
      await prepare(page);
      const master = { vault: RELIC, back: "reward.back.master-vault", title: "reward.title.lord-of-doubles" };
      const send = await openPoker(page, size, 3, [{ ...master, material: "mat.walnut" }, master, { ...master, material: "mat.marble" }, { ...master, material: "mat.gold" }]);
      for (const [name, turn, seq] of [["turn", 0, 2], ["wait", 2, 3]] as const) {
        const table = pokerAt(3, seq) as { readonly snapshot: object };
        const played = ([[1, 2], [1, 1], [4, 1]] as const).slice(0, turn === 0 ? 3 : 1);
        const currentTrick = played.map((tile, at) => ({ playerIndex: at + 1, tile: tileOf(tile), ...(at === 0 ? { declaredNumber: 1 } : {}) }));
        const hand = ([[1, 6], [6, 5], [0, 0], [6, 6], [5, 1], [3, 1], [3, 0]] as const).map(tileOf);
        send({ ...table, snapshot: { ...table.snapshot, requiredNumber: 1, isTrumpLead: true, leadTile: tileOf([1, 2]), currentPlayerIndex: turn, currentTrick, hand } });
        await expect(page.locator(TRICK_TILES)).toHaveCount(played.length);
        await shoot(page, `sparkle-${name}`);
      }
    });

    test(`Classic Domino (${width}px)`, async ({ page }) => {
      test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
      await prepare(page);
      for (const count of [6, 28]) {
        await page.goto("about:blank");
        await openClassic(page, size, count);
        await shoot(page, `classic-${count}`);
      }
    });

    // The bots have no engravings: here only the player's own tiles do.
    test(`Domino Poker against bots (${width}px)`, async ({ page }) => {
      await prepare(page);
      const answers: Readonly<Record<string, unknown>> = {
        "/auth/me": { user: { id: "table-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language },
        "/store/owned": { owned: ["mat.walnut"] },
        "/store/loadout": { loadout: { material: "mat.walnut" }, public: { vault: MIXED, material: "mat.walnut" }, saved: true }
      };
      await page.setViewportSize(size);
      await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "table-e2e-token"));
      await page.route((url) => Number(url.port) === serverPort, (route) => {
        const answer = answers[new URL(route.request().url()).pathname];
        return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? {}) });
      });
      await page.goto("/");
      await expect(page.locator(".lobbyProfile")).toContainText("Marta");
      await page.locator(".playButton:not(.multiplayerButton):visible, .compactPlayButton:visible").first().click();
      const question = page.locator(".bidDialog .bidButton:enabled").first();
      await expect(async () => {
        if ((await question.count()) > 0) await question.click({ timeout: 300 }).catch(() => undefined);
        await expect(page.locator(".humanTileButton.valid, .mpmHandTile.valid").first()).toBeVisible({ timeout: 200 });
      }).toPass({ timeout: 60_000 });
      await shoot(page, "bots");
    });
  }
});

test("pictures of the page", async ({ browser }) => {
  test.skip(shots === undefined, "TILE_SHOTS_DIR names no folder");
  test.setTimeout(240_000);
  for (const [width, height] of [[1920, 1080], [1366, 768], [390, 844]] as const) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width === 390 ? 3 : 1, reducedMotion: "reduce", javaScriptEnabled: false });
    for (const theme of width === 1366 ? ["default"] : THEMES)
      for (const room of ROOMS)
        for (const game of ["poker", "classic"]) {
          for (const show of ["looks", "engravings"]) {
            await open(page, theme, room, game, show);
            await page.screenshot({ path: `${shots}/${width}-${theme}-${room}-${game}-${show}.png`, fullPage: true });
          }
        }
    await page.close();
  }
});
