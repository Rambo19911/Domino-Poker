import { readFileSync } from "node:fs";

import { DAILY_TASKS, TEAM_CONFIG, type social } from "@domino-poker/shared";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { PUBLIC_PAGES } from "../../apps/web/lib/publicPages";
import { PUBLIC_ROUTES } from "../../apps/web/lib/site";
import { SCENE_LOOKS, THEME_IDS, type SceneLook } from "../../apps/web/lib/theme";
import { weeklyTasks, type TaskChanges } from "../../apps/web/test/boss/weeklyTasks";
import { keyOf } from "../../apps/web/test/publicKey";
import { asLeader } from "../../apps/web/test/teams/answers";
import { coveredBy, NOTHING } from "./covered";
import { CUP_RUN, mockCup, STATES } from "./cup-mocks";
import { isOver, LAPTOP, linesIn, OWNERS, PHONE, playServer, SMALL, wear as putOn } from "./decor-parts";
import { crestOf, friendsOf, giveLeague, giveTeam, leagueOf, overlapsOf, wideWeek } from "./lobby-parts";
import { pressUntil } from "./press-until";
import { readings } from "./readable";
import { mockSocial } from "./social-mocks";
import { MP_ROOM, mockUpdate, openAt } from "./update-mocks";

type ViewportCase = {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly lobbyMode: "desktop" | "compact";
};

const layoutViewports: readonly ViewportCase[] = [
  { name: "full-hd", width: 1920, height: 1080, lobbyMode: "desktop" },
  { name: "laptop", width: 1366, height: 768, lobbyMode: "desktop" },
  { name: "hd", width: 1280, height: 720, lobbyMode: "desktop" },
  { name: "tablet-landscape", width: 1024, height: 768, lobbyMode: "desktop" },
  { name: "compact-tablet", width: 900, height: 650, lobbyMode: "compact" }
];

// "Multiplayer" is one word of 19 letters in Ukrainian.
for (const language of ["uk", "it", "lt", "en"] as const)
  test(`the title of a room that waits ends before the buttons beside it on a phone (${language})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    await mockUpdate(page, { place: "mp-room", signedIn: true, language });
    await openAt(page, "mp-room");
    await expect(page.locator(".mpWaitingTop")).toBeVisible();
    const buttons = (await page.locator(".mpLobbyHeaderActions").boundingBox())!;
    const lines = await linesIn(page, ".mpLobbyTitle");
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((line) => isOver(line, buttons)).map(({ words }) => words)).toEqual([]);
  });

test.describe("layout regression", () => {
  for (const viewport of layoutViewports) {
    test(`lobby key surfaces fit in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      await expect(page).toHaveTitle(/Domino Poker/);
      await expect(page.locator(".lobbyShell")).toBeVisible();
      await expectInsideViewport(page.locator(".lobbyTopBar"), viewport, "lobby top bar");
      await expectInsideViewport(page.locator(".lobbyContent"), viewport, "lobby content");

      if (viewport.lobbyMode === "compact") {
        await expect(page.locator(".modeWheel")).toBeHidden();
        await expect(page.locator(".compactLobbyPanel")).toBeVisible();
        await expectInsideViewport(page.locator(".compactLobbyPanel"), viewport, "compact lobby panel");
        await expectInsideViewport(page.locator(".compactPlayButton"), viewport, "compact play button");
      } else {
        await expect(page.locator(".modeWheel")).toBeVisible();
        await expect(page.locator(".compactLobbyPanel")).toBeHidden();
        await expectInsideViewport(page.locator(".modeWheel"), viewport, "desktop lobby wheel");
        await expectInsideViewport(page.locator(".playButton:not(.multiplayerButton)"), viewport, "desktop play button");
      }
    });

    test(`game table stage fits in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);

      await clickVisiblePlayButton(page, viewport.lobbyMode);
      await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible();

      await expectInsideViewport(page.locator(".fixedStage"), viewport, "fixed game stage");
      await expectInsideViewport(page.locator(".table"), viewport, "game table");
      await expectInsideViewport(page.locator(".infoPanel"), viewport, "score panel");

      await expect(page.locator(".playerProfile")).toHaveCount(4);
      await expect(page.locator(".humanTileButton")).toHaveCount(7);
      await expect(page.locator(".hiddenTile")).toHaveCount(21);

      await expectAllInsideViewport(page.locator(".playerProfile"), viewport, "player profile");
      await expectAllInsideViewport(page.locator(".humanTileButton"), viewport, "human tile");
      await expectAllInsideViewport(page.locator(".hiddenTile"), viewport, "opponent hidden tile");
    });
  }
});

// window-frame.css draws them over a panel that stays on the screen, larger with the window.
test.describe("the corners of a panel take no room, and lie on nothing that is in it", () => {
  for (const size of [OWNERS, LAPTOP, SMALL]) {
    const window = `${size.width}x${size.height}`;

    test(`the single-player panel at ${window}`, async ({ page }) => {
      await playServer(page, { size, guest: true, language: "be" }, () => []);
      await prepareLayoutPage(page);
      await clickVisiblePlayButton(page, "desktop");
      await expect(page.locator(".bidDialog")).toBeVisible();
      expect(await cornersOf(page, ".infoPanel")).toEqual({ drawn: 2, under: [], moved: [] });
    });

    test(`the layer of Teams at ${window}`, async ({ page }) => {
      await playServer(page, { size, language: "hu" }, () => [], { "/teams/mine": asLeader() });
      await page.goto("/#teams");
      await expect(page.locator(".teamsLayer h2")).toHaveText("Owls");
      expect(await cornersOf(page, ".teamsLayer .cupPanel")).toEqual({ drawn: 2, under: [], moved: [] });
    });

    // The last column is the chat's: it has one corner, and the longest words over it are French and Finnish. A list that
    // may come down to its corners has none.
    for (const [rooms, drawn] of [[0, 5], [3, 5], [4, 3]] as const)
      test(`the multiplayer lobby's columns with ${rooms} open rooms at ${window}`, async ({ page }) => {
        const now = Date.now();
        const open = Array.from({ length: rooms }, (_, index) => ({ id: `room-${index}`, code: "ABC234", visibility: "public", isPrivate: false, status: "WAITING", seatsFilled: 1, seatsTotal: 4, hostDisplayId: `Player ${index}`, createdAt: now, expiresAt: now + 3_000_000, numberOfRounds: 7, entryFee: 0 }));
        await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
        for (const language of ["fr", "fi"]) {
          await playServer(page, { size, language }, (type) => (type === "HELLO" ? [{ type: "LOBBY_STATE", rooms: open, onlineCount: 3 }] : []));
          await page.goto("/");
          await expect(page.locator(".mpColumnHead .mpChip")).toHaveText([`${rooms}`, "0", /3/]);
          expect(await cornersOf(page, ".mpColumn"), language).toEqual({ drawn, under: [], moved: [] });
        }
      });
  }
});

/** How many corners some panels have, what in the panels lies under one, and what stands elsewhere once they are gone. */
async function cornersOf(page: Page, panels: string): Promise<{ readonly drawn: number; readonly under: readonly string[]; readonly moved: readonly string[] }> {
  const corners = await page.locator(panels).evaluateAll((all) => {
    // How far in from the edge a corner is drawn, and how far along it, as parts of its size: a step, and the ends of its lines.
    const ink = [[0.38, 0.38], [0.5, 0.17], [0.17, 0.5], [0.56, 0.1], [0.1, 0.56]] as const;
    return all.flatMap((panel) => {
      const lines = getComputedStyle(panel, "::before");
      if (lines.content === "none") return [];
      const { left, right, top, bottom, width } = panel.getBoundingClientRect();
      // The size may be a part of the window's width: something of that size says how much it is.
      const ruler = panel.appendChild(document.createElement("i"));
      ruler.style.cssText = "position: absolute; width: var(--frame-size)";
      const size = (Number.parseFloat(getComputedStyle(ruler).width) * width) / (panel as HTMLElement).offsetWidth;
      ruler.remove();
      return ["tl", "tr", "bl", "br"]
        .filter((at) => lines.getPropertyValue(`--frame-${at}`) !== "none")
        .map((at) => ink.map(([along, down]) => ({ x: at.endsWith("l") ? left : right - along * size, y: at.startsWith("t") ? top : bottom - down * size, width: along * size, height: down * size })));
    });
  });
  const boxes = (parts: string) => page.locator(parts).evaluateAll((all) => all.map((part) => ({ ...(part.getBoundingClientRect().toJSON() as DOMRect), words: part.className })));
  const inside = [...(await linesIn(page, panels)), ...(await boxes(`${panels} :is(button, input, .mpRoomRow)`))];
  expect(inside.length).toBeGreaterThan(5);
  const under = inside.filter((part) => corners.flat().some((corner) => isOver(part, corner))).map(({ words }) => words);

  const withThem = await boxes(`${panels}, ${panels} *`);
  await page.locator(panels).evaluateAll((all) => all.forEach((panel) => panel.removeAttribute("data-frame")));
  const without = await boxes(`${panels}, ${panels} *`);
  const moved = withThem.filter((box, index) => JSON.stringify(box) !== JSON.stringify(without[index])).map(({ words }) => words);
  return { drawn: corners.length, under, moved };
}

// The Dealer sign and a turn's clock stand under a seat's numbers, between its circle and its tiles.
test.describe("the numbers beside an avatar", () => {
  for (const viewport of layoutViewports.slice(0, 2)) {
    test(`stay clear of the circles and the tiles in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);
      await clickVisiblePlayButton(page, viewport.lobbyMode);
      await expect(page.locator(".hiddenTile")).toHaveCount(21);
      await expect(page.locator(".playerStats .dealerBadge")).toHaveCount(1);

      // From the lowest line written on an avatar to the ring's inner edge: the ring of a seat that deals or
      // plays is thicker. In a frame, as the bots', the line stands where it does inside the usual ring.
      const lines = await page.locator(".playerProfileWrap").evaluateAll((avatars) =>
        avatars.map((avatar) => {
          const circle = avatar.querySelector<HTMLElement>(".playerProfile")!;
          const scale = avatar.getBoundingClientRect().height / (avatar as HTMLElement).offsetHeight;
          const ring = (avatar.classList.contains("avatarFramed") ? 2 : circle.clientTop) * scale;
          const lowest = Math.max(...[...avatar.querySelectorAll(".profileName, .profileTitle")].map((line) => line.getBoundingClientRect().bottom));
          return avatar.getBoundingClientRect().bottom - ring - lowest;
        })
      );
      expect(lines).toHaveLength(4);
      for (const line of lines) expect(line, "the place of an avatar's lowest line").toBeCloseTo(lines[0]!, 0);
      expect(await seatNumbersOver(page), "as dealt").toEqual([]);

      // The longest words of any language, and in every seat both the sign and the multiplayer clock.
      await page.locator(".playerStats").evaluateAll((blocks) => {
        const row = document.querySelector(".dealerBadge")!.parentElement!.cloneNode(true) as HTMLElement;
        row.querySelector(".dealerBadge")!.textContent = "Раздавальнік";
        row.insertAdjacentHTML("beforeend", '<div class="mpSeatTimer">30s</div>');
        for (const block of blocks) {
          block.querySelectorAll(".statsLabel").forEach((label) => (label.textContent = "Vyhlásené zdvihy"));
          block.querySelector(".dealerBadge")?.parentElement?.remove();
          block.append(row.cloneNode(true));
        }
      });
      expect(await seatNumbersOver(page), "the longest words").toEqual([]);
      // The number is whole inside its block, after a label that was shortened where it had to be.
      const cut = await page.locator(".playerStats").evaluateAll((blocks) =>
        blocks.map((block) => {
          const label = block.querySelector(".statsLabel")!;
          const number = document.createRange();
          number.selectNodeContents(label.parentElement!);
          number.setStartAfter(label);
          const box = number.getBoundingClientRect();
          const inside = box.width > 0 && box.left >= label.getBoundingClientRect().right - 0.5 && box.right <= block.getBoundingClientRect().right + 0.5;
          return { inside, shortened: label.scrollWidth > label.clientWidth };
        })
      );
      // Drawn in the order left, top, right, bottom.
      expect(cut).toEqual([false, true, false, true].map((shortened) => ({ inside: true, shortened })));
    });
  }
});

/** What of the seats' numbers, signs and clocks lies over a tile, or over a circle as round as it is drawn. */
function seatNumbersOver(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const others = [...document.querySelectorAll(".humanTileButton, .hiddenTile, .playerProfile")];
    return [...document.querySelectorAll(".statsLine, .dealerBadge, .mpSeatTimer")].flatMap((part) => {
      const a = part.getBoundingClientRect();
      return others
        .filter((other) => {
          const b = other.getBoundingClientRect();
          if (other.matches(".playerProfile")) {
            const [x, y] = [b.left + b.width / 2, b.top + b.height / 2];
            const nearest = Math.hypot(Math.max(a.left - x, 0, x - a.right), Math.max(a.top - y, 0, y - a.bottom));
            return nearest < b.width / 2 - 0.5;
          }
          return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        })
        .map((other) => `${part.className} over ${other.className}`);
    });
  });
}

// The game's own screen has no links and no words about the site (the owner, 2026-12-26): they
// are in Settings, under About. Two sizes, for the lobby is laid out in two ways.
const publicNavViewports: readonly ViewportCase[] = [
  { name: "hd", width: 1280, height: 720, lobbyMode: "desktop" },
  { name: "mobile-portrait", width: 390, height: 844, lobbyMode: "compact" }
];

test.describe("the public pages, from the lobby", () => {
  for (const viewport of publicNavViewports) {
    test(`are not on the game's screen, and are one press away in Settings, in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);
      await visiblePlayButton(page);
      await expect(page.locator("main a:visible")).toHaveCount(0);

      const settings = await openFromLobby(page, ".lobbySettingsButton", ".settingsDialog");
      await settings.getByRole("button", { name: "About", exact: true }).click();
      const links = settings.getByRole("navigation", { name: "Learn more" }).getByRole("link");
      expect(await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")))).toEqual(PUBLIC_PAGES.map((item) => PUBLIC_ROUTES.en[item]));
      for (const link of await links.all()) {
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeInViewport({ ratio: 0.99 });
      }
      await links.filter({ hasText: "Strategy" }).click();
      await expect(page).toHaveURL(new RegExp(`${PUBLIC_ROUTES.en.strategy}$`, "u"));
    });

    test(`the multiplayer lobby opens in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);
      await page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first().click();
      await expect(page.getByRole("button", { name: /Create room/ }).first()).toBeVisible();
    });

    test(`a game against bots opens in ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await prepareLayoutPage(page);
      await (await visiblePlayButton(page)).click();
      await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible();
    });
  }

  for (const [width, height] of [[1280, 720], [1366, 768], [390, 844], [360, 640]] as const) {
    test(`leave the lobby room to fit in its window at ${width}x${height}`, async ({ page }) => {
      test.skip(CUP_RUN, "beside a plate of the cup a phone's lobby is taller");
      await page.setViewportSize({ width, height });
      await prepareLayoutPage(page);
      await visiblePlayButton(page);
      expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
    });
  }
});

// The owner's rule for the lobby: no part of it lies over another, at any size.
//
// It is held where the page is first shown AND where it is scrolled to its end: the
// compact lobby is taller than a phone's window (about 830 px in a 640 px one), and a
// top bar that stays in the window while the page scrolls under it ends up over the coin
// and the two plates beside it. The sizes are phones from the smallest up, one held
// sideways, a tablet held upright (the mobile version in a window wider than its
// column), the two commonest laptops' windows, and 1280x720.
//
// The languages: English, Latvian and Belarusian, whose words under the plates and on the
// buttons are the longest.
const lobbySizes: readonly (readonly [number, number])[] = [
  [320, 568],
  [320, 640],
  [360, 640],
  [375, 667],
  [375, 812],
  [390, 844],
  [414, 896],
  [844, 390],
  [768, 1024],
  [1280, 720],
  [1366, 768],
  [1920, 1080]
];
const lobbyLanguages = ["en", "lv", "be"] as const;

test.describe("no part of the lobby lies over another", () => {
  for (const [width, height] of lobbySizes) {
    test(`at ${width}x${height}, first shown and scrolled to the end`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      // In a run with the cup the lobby has its plate and a signed-in profile: the fullest lobby.
      if (CUP_RUN) await mockCup(page, STATES.registered);

      for (const language of lobbyLanguages) {
        await page.addInitScript((code) => window.localStorage.setItem("domino-poker-locale", code), language);
        await page.goto("/");
        await visiblePlayButton(page);
        if (CUP_RUN) await expect(page.locator("[data-cup-branch]:visible")).toHaveCount(1);
        await expect(friendsOf(page)).toHaveCount(1);
        await expect(crestOf(page)).toHaveCount(1);
        const where = `${language} ${width}x${height}`;

        // Measured once the lobby has settled: beside a signed-in profile the other game's
        // plate is drawn at the wheel's right for a moment (about 150 ms, under the profile)
        // before it takes its place above it.
        await expect.poll(() => overlapsOf(page), { message: `${where}, first shown` }).toEqual([]);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        expect(await overlapsOf(page), `${where}, scrolled to the end`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${where} scrolls sideways`).toBe(0);
      }
    });
  }
});

// The longest words of all languages are the Belarusian ones.
for (const language of ["be", "en"] as const)
  test(`a seat to choose has its name whole and its button on one line on a phone (${language})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    const world = await mockUpdate(page);
    await openAt(page, "mp-room");
    const seat = page.locator(".mpSeatCard.isEmpty");
    const seats = ["human", "empty", "bot", "empty"].map((kind, index) => ({ index, kind, displayId: kind === "empty" ? undefined : `Player_${index}`, isHost: index === 0, isAI: kind === "bot" }));
    await expect(async () => {
      world.tell({ type: "ROOM_VIEW", room: { id: MP_ROOM, code: "K7QM2XWD", visibility: "public", isPrivate: false, status: "WAITING", seatsFilled: 2, seatsTotal: 4, hostDisplayId: "Player_0", createdAt: Date.now(), expiresAt: Date.now() + 3_600_000, numberOfRounds: 7, entryFee: 0, pot: 0, seats } });
      await expect(seat).toHaveCount(2, { timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    const name = seat.first().locator("strong");
    await expect(name).toBeVisible();
    expect(await name.evaluate((words) => words.scrollWidth - words.clientWidth)).toBeLessThanOrEqual(0);
    expect(await linesIn(page, ".mpSeatCard.isEmpty button")).toHaveLength(2);
    const button = (await seat.first().getByRole("button").boundingBox())!;
    expect(button.height).toBeGreaterThanOrEqual(44);
  });

// The scene is right behind them, and is not dark in every look.
test("the names under a phone's small plates are read in every look", async ({ page }) => {
  await playServer(page, { size: PHONE, language: "en" }, () => []);
  await page.goto("/");
  const plates = page.locator(".lobbyPlates > button");
  await expect(plates.and(page.locator(":enabled"))).toHaveCount(4);
  for (const look of THEME_IDS) {
    await putOn(page, look);
    const names = await readings(page, plates.locator("> span:last-child"));
    expect(names, look).toHaveLength(4);
    expect.soft(names.filter(({ contrast }) => contrast < 3).map(({ words, contrast }) => `${words}: ${contrast.toFixed(2)}`), look).toEqual([]);
  }
});

/** Where everything in the lobby is but for `except`, and how large the page is. */
const placesOf = (page: Page, except: string) =>
  page.evaluate((except) => {
    const { scrollWidth, scrollHeight } = document.documentElement;
    const parts = [...document.querySelectorAll("main.lobbyShell *")].filter((part) => part.getClientRects().length > 0 && !part.matches(except));
    return [
      `the page ${scrollWidth}x${scrollHeight}`,
      ...parts.map((part) => {
        const { x, y, width, height } = part.getBoundingClientRect();
        return `${part.tagName} ${part.getAttribute("class")} ${[x, y, width, height].map((px) => px.toFixed(1)).join()}`;
      })
    ];
  }, except);

// The way to one's friends stands first of the top row's buttons, and on a phone last of the small plates. What is said on
// it comes from the server while the player looks: how many friends are online, and a dot when somebody asks.
test.describe("Friends in the lobby", () => {
  const people = (count: number, isOnline = true): social.PersonState[] =>
    Array.from({ length: count }, (_, nth) => (isOnline ? { u: keyOf(`friend-${nth}`), friend: true, online: true, place: null } : { u: keyOf(`friend-${nth}`), friend: true, online: false, seenAt: null }));
  const unread = { letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 1 };
  const ASKS = "Friends: somebody wants to be your friend";
  /** Friends and its sign are among the places, but not the words on it; nor the league, which comes in its own time. */
  const WORDS = ".friendsOnline, .lobbyFriendsPlate > span:last-child, .lobbyLeague, .lobbyLeague *";

  for (const [width, height] of lobbySizes)
    test(`with a dot and a number of three digits it lies over nothing at ${width}x${height}, and the page is no higher for it`, async ({ page }) => {
      await mockSocial(page, { online: people(128), unread });
      for (const language of lobbyLanguages) {
        await playServer(page, { size: { width, height }, language }, () => []);
        await page.goto("/");
        const where = `${language} ${width}x${height}`;
        await expect(page.locator(".lobbyDailyButton"), where).toBeVisible();
        await expect(friendsOf(page).locator(".friendsOnline"), where).toHaveText("128");
        await expect(friendsOf(page), where).toHaveAttribute("data-dot", "true");
        await expect.poll(() => overlapsOf(page), { message: where }).toEqual([]);
        const high = () => page.evaluate(() => document.documentElement.scrollHeight);
        const withIt = await high();
        await page.addStyleTag({ content: ".lobbyFriendsPlate, .lobbyFriendsButton { display: none !important }" });
        expect(await high(), where).toBe(withIt);
      }
    });

  // Beside a layer's head the narrowest window with the wheel has no room for it: the pyramid's name went out of sight.
  for (const width of [821, 1024, 1100])
    test(`a layer has its name beside the bar at ${width}x768`, async ({ page }) => {
      await playServer(page, { size: { width, height: 768 } }, () => []);
      await page.goto("/");
      await expect(friendsOf(page)).toHaveCount(1);
      for (const plate of [".pyrBranchWheel", ".bossBranchWheel"]) {
        await pressUntil(page.locator(plate), page.locator(".cupHead"));
        const head = (await page.locator(".cupHead").boundingBox())!;
        const name = (await page.locator(".cupHead h2").boundingBox())!;
        const bar = await page.locator(".lobbyTopBar > button:visible").evaluateAll((buttons) => Math.min(...buttons.map((button) => button.getBoundingClientRect().left)));
        expect(name.y + name.height, `${plate}: its name is in the head`).toBeLessThanOrEqual(head.y + head.height);
        expect(name.x + name.width, `${plate}: its name ends before the bar`).toBeLessThanOrEqual(bar);
        await page.keyboard.press("Escape");
        await expect(page.locator(".cupHead")).toHaveCount(0);
        await expect(friendsOf(page)).toHaveCount(1);
      }
    });

  for (const size of [LAPTOP, PHONE])
    test(`its place is there from the beginning at ${size.width}x${size.height}, and nothing moves with what comes later`, async ({ page }) => {
      const social = await mockSocial(page);
      await playServer(page, { size }, () => []);
      // The words of friends come in a file of their own, behind the lobby's first load. Here it comes last of all.
      let letIn = (): void => undefined;
      const isLetIn = new Promise<void>((resolve) => (letIn = resolve));
      await page.route(/\/_next\/static\/.+\.js/u, async (route) => {
        const response = await route.fetch();
        if ((await response.text()).includes(ASKS)) await isLetIn;
        await route.fulfill({ response });
      });
      await page.goto("/");
      await expect(page.locator(".lobbyDailyButton")).toBeVisible();
      await page.locator(".lobbyProfileBalance").evaluate((purse) => Promise.all(purse.getAnimations().map(({ finished }) => finished)));
      await expect(page.locator(":is(.lobbyFriendsButton, .lobbyFriendsPlate):visible")).toHaveCount(0);
      const before = await placesOf(page, WORDS);

      letIn();
      const friends = friendsOf(page);
      await expect(friends).toHaveAccessibleName("Friends and letters");
      await expect(friends.locator(".friendsOnline")).toHaveCount(0);
      expect(await placesOf(page, WORDS), "once it is there").toEqual(before);
      for (const count of [1, 12, 128]) {
        social.tell({ type: "SOCIAL_PRESENCE", changes: people(count) });
        await expect(friends).toHaveAccessibleName(`Friends and letters, ${count} online`);
        await expect(friends.locator(".friendsOnline")).toHaveText(String(count));
        expect(await placesOf(page, WORDS), `${count} online`).toEqual(before);
      }

      // The dot grows once, and rests.
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const growing = () => friends.evaluate((button) => button.getAnimations({ subtree: true }).map(({ effect, playState }) => [(effect as KeyframeEffect).pseudoElement, effect!.getComputedTiming().endTime, playState]));
      const asks = (waiting: number): void => social.tell({ type: "SOCIAL_FRIEND", kind: "asked", player: { u: keyOf("carl"), name: "Carl", avatar: "avatar-01" }, waiting });
      asks(1);
      await expect(friends).toHaveAccessibleName(`${ASKS}, 128 online`);
      expect(await growing()).toEqual([["::after", 200, "running"]]);
      await expect.poll(growing).toEqual([]);
      asks(2);
      social.tell({ type: "SOCIAL_PRESENCE", changes: people(128, false) });
      await expect(friends).toHaveAccessibleName(ASKS);
      expect(await growing(), "a second one asks").toEqual([]);
      await expect(friends.locator(".friendsOnline")).toHaveCount(0);
      expect(await placesOf(page, WORDS), "with a dot, and nobody online").toEqual(before);
    });
});

// The way to the weekly league stands first of the top row's buttons, and on a phone to the right of the coins.
test.describe("the weekly league in the lobby", () => {
  const LEAGUE = ".lobbyLeague, .lobbyLeague *";
  const purseRests = (page: Page) => page.locator(".lobbyProfileBalance").evaluate((purse) => Promise.all(purse.getAnimations().map(({ finished }) => finished)));
  const isAccounts = async (page: Page): Promise<void> => {
    await expect(page.locator(".lobbyDailyButton")).toBeVisible();
    await expect(friendsOf(page)).toHaveCount(1);
    await expect(crestOf(page)).toHaveCount(1);
    await purseRests(page);
  };
  /** An account with so many coins. */
  const withCoins = (page: Page, balance: number, language = "en") =>
    page.route("**/auth/me", (route) =>
      route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: { user: { id: "u-marta", publicKey: keyOf("marta"), username: "Marta", avatar: "avatar-02" }, stats: { wins: 214, losses: 187, gamesPlayed: 401 }, rankBadge: null, balance, language } })
    );

  for (const [width, height] of [...lobbySizes, [821, 768], [960, 768], [1024, 700], [1100, 800]] as const)
    test(`lies over nothing at ${width}x${height}, and every other part is where it is without the league`, async ({ page }) => {
      for (const language of [...lobbyLanguages, "de"]) {
        const where = `${language} ${width}x${height}`;
        await playServer(page, { size: { width, height }, language }, () => []);
        await withCoins(page, 1_284_500, language);
        await giveLeague(page, wideWeek());
        await page.goto("/");
        await isAccounts(page);
        await expect(leagueOf(page), where).toHaveAttribute("data-dot", "true");
        // In the narrowest windows with the wheel the player's picture lies on that, with the league and without it.
        await expect.poll(async () => (await overlapsOf(page)).filter((pair) => /League|top bar/u.test(pair)), { message: where }).toEqual([]);
        const [box, now] = [(await leagueOf(page).boundingBox())!, await placesOf(page, LEAGUE)];
        expect(box.x, where).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, where).toBeLessThanOrEqual(width);
        await giveLeague(page, null);
        await page.reload();
        await isAccounts(page);
        await expect(page.locator(".lobbyLeague"), where).toHaveCount(0);
        expect(now.length).toBeGreaterThan(50);
        expect(now, where).toEqual(await placesOf(page, LEAGUE));
      }
    });

  for (const size of [LAPTOP, SMALL])
    test(`its place in the bar at ${size.width}x${size.height} is there before the answer, and the gifts stay where they are`, async ({ page }) => {
      await playServer(page, { size }, () => [], { "/weekly/tasks": weeklyTasks({ boss50: { progress: 1, claimable: true } }), "/switches": { off: [] }, "/league/me": {} });
      let letIn = (): void => undefined;
      const isLetIn = new Promise<void>((resolve) => (letIn = resolve));
      await page.route("**/league/me", async (route) => {
        await isLetIn;
        await route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" }, json: wideWeek() });
      });
      await page.goto("/");
      await isAccounts(page);
      await expect(page.locator('.parcel[data-state="waiting"]')).toHaveCount(1);
      await expect(leagueOf(page)).toHaveCount(0);
      const [before, place] = [await placesOf(page, `${LEAGUE}, .parcel *`), await page.locator(".lobbyLeagueBar").boundingBox()];
      letIn();
      await expect(leagueOf(page).locator("b")).toHaveText("25th");
      expect(await placesOf(page, `${LEAGUE}, .parcel *`)).toEqual(before);
      expect(await page.locator(".lobbyLeagueBar").boundingBox()).toEqual(place);
    });

  test("on a phone the words are left out where the window ends before them, and the medal stays", async ({ page }) => {
    await playServer(page, { size: { width: 320, height: 640 } }, () => []);
    await giveLeague(page, wideWeek());
    for (const [coins, isSaid] of [[500, true], [1_234_567_890, false]] as const) {
      await withCoins(page, coins);
      await page.goto("/");
      await isAccounts(page);
      await expect(leagueOf(page).locator("img")).toBeVisible();
      const sign = (await leagueOf(page).boundingBox())!;
      const words = (await leagueOf(page).locator(".lobbyLeagueWords").boundingBox())!;
      expect(words.y < sign.y + sign.height, `${coins} coins`).toBe(isSaid);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
  });

  test("a press opens the league, and Back closes it", async ({ page }) => {
    for (const size of [LAPTOP, PHONE]) {
      await playServer(page, { size }, () => []);
      await giveLeague(page, wideWeek());
      await page.goto("/");
      await pressUntil(leagueOf(page), page.locator(".leagueDialog .lgStairs"));
      expect(new URL(page.url()).hash).toBe("#league");
      await page.goBack();
      await expect(page.locator(".leagueDialog")).toHaveCount(0);
      await expect(leagueOf(page)).toHaveCount(1);
    }
  });

  test("a guest has it in the bar, and is asked to register first", async ({ page }) => {
    await playServer(page, { size: LAPTOP, guest: true }, () => []);
    await page.goto("/");
    await expect(leagueOf(page)).toHaveText("League");
    await expect.poll(() => overlapsOf(page)).toEqual([]);
    await pressUntil(leagueOf(page), page.locator(".authDialog"));
    await expect(page.locator(".authDialog")).toContainText("Create an account to play in the league");
    await page.keyboard.press("Escape");
    await expect(page.locator(".authDialog")).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe("");
  });

  for (const size of [LAPTOP, PHONE])
    test(`its words are read in every look at ${size.width}x${size.height}`, async ({ page }) => {
      await playServer(page, { size }, () => []);
      await giveLeague(page, wideWeek());
      await page.goto("/");
      await expect(leagueOf(page)).toHaveCount(1);
      for (const look of THEME_IDS) {
        await putOn(page, look);
        const read = await readings(page, leagueOf(page).locator("b, small"));
        expect(read, look).toHaveLength(2);
        expect.soft(read.filter(({ contrast }) => contrast < 3).map(({ words, contrast }) => `${words}: ${contrast.toFixed(2)}`), look).toEqual([]);
      }
    });

  for (const [width, height] of [[821, 768], [1024, 768], [1100, 800], [1366, 650], [1366, 768], [1599, 900], [1600, 900], [1920, 1080]] as const)
    test(`a friend's call gives way to it and to an open layer at ${width}x${height}`, async ({ page }) => {
      const social = await mockSocial(page);
      const call = page.locator('.callNotice[data-state="open"]');
      for (const gifts of [0, 8]) {
        await playServer(page, { size: { width, height } }, () => [], {
          "/parcels": { parcels: Array.from({ length: gifts }, (_, nth) => ({ ref: `gift-${nth}`, kind: "club", coins: 25_000, item: null, why: { of: "bonusCame", name: `Friend_${nth}` } })) }
        });
        await giveLeague(page, wideWeek());
        await page.goto("/");
        await isAccounts(page);
        await expect(leagueOf(page)).toHaveCount(1);
        if (gifts > 0) await expect(page.locator('.parcel[data-state="waiting"]').first()).toBeVisible();
        const sign = await leagueOf(page).boundingBox();
        social.tell({ type: "SOCIAL_CALL", player: { u: keyOf("Anna"), name: "Anna", avatar: "avatar-01" }, code: "ABCD2345", over: false });
        await expect(call).toBeVisible();
        expect(await coveredBy(call), `${gifts} gifts`).toEqual(NOTHING);
        expect(await leagueOf(page).boundingBox()).toEqual(sign);
        await pressUntil(page.locator("[data-pyramid-branch]:visible"), page.locator(".cupArena"));
        await expect.poll(() => coveredBy(call), `${gifts} gifts, over a layer`).toEqual(NOTHING);
      }
    });

  // The cup's name, its week and its state stand beside the bar: with less room the state goes into a line of its own.
  for (const [width, height] of [[821, 768], [1024, 700], [1100, 800], [1101, 800], [1240, 800], [1241, 800], [1366, 768]] as const)
    test(`the cup's head has the room it needs beside it at ${width}x${height}`, async ({ page }) => {
      test.skip(!CUP_RUN, "the layer is the Weekly Cup's: a run with CUP_E2E=1");
      await page.setViewportSize({ width, height });
      await mockCup(page, { ...STATES.registered, signedIn: true });
      const headWith = async (me: Parameters<typeof giveLeague>[1]) => {
        await giveLeague(page, me);
        await page.goto("/");
        await isAccounts(page);
        await expect(leagueOf(page)).toHaveCount(me === null ? 0 : 1);
        const cup = page.locator("[data-cup-branch]:visible");
        await pressUntil(cup, page.locator(".cupHead"));
        const [head, bar] = [(await page.locator(".cupHead").boundingBox())!, page.locator(".lobbyTopBar > button:visible")];
        const words = await page.locator(".cupHead").evaluate((part) => {
          const range = document.createRange();
          range.selectNodeContents(part);
          // The tabs stand under the bar.
          return Math.max(...[...range.getClientRects()].filter(({ top }) => top < 68).map(({ right }) => right));
        });
        expect(words, "its words end before the bar").toBeLessThanOrEqual(await bar.evaluateAll((all) => Math.min(...all.map((button) => button.getBoundingClientRect().left))));
        await page.keyboard.press("Escape");
        await expect(page.locator(".cupHead")).toHaveCount(0);
        return head.height;
      };
      expect(await headWith(wideWeek())).toBe(await headWith(null));
    });
});

// The way to one's team sits on the rim of the player's picture, and on a phone first among the small plates. A number and
// a dot come and go while the player looks, and there may be no room for them but on the crest.
test.describe("the crest of one's team in the lobby", () => {
  /** As long as a name may be, in the widest letters: two words, either of them wider than a plate. */
  const LONGEST = `${"W".repeat(TEAM_CONFIG.nameLength.max - 11)} ${"W".repeat(10)}`;
  const waits = (team: number, teamRequests: number) => ({ letters: 0, requests: 0, friends: 0, team, teamRequests });

  for (const [width, height] of lobbySizes)
    test(`with the longest name and a number of three digits it lies over nothing at ${width}x${height}, and the page is no higher for it`, async ({ page }) => {
      await mockSocial(page, { unread: waits(200, 128) });
      for (const language of lobbyLanguages) {
        await playServer(page, { size: { width, height }, language }, () => []);
        await giveTeam(page, LONGEST);
        await page.goto("/");
        const where = `${language} ${width}x${height}`;
        await expect(page.locator(".lobbyDailyButton"), where).toBeVisible();
        await expect(crestOf(page).locator("img"), where).toHaveJSProperty("naturalWidth", 150);
        await expect(crestOf(page).locator(".crestCount"), where).toHaveText("128");
        await expect.poll(() => overlapsOf(page), { message: where }).toEqual([]);
        const high = () => page.evaluate(() => document.documentElement.scrollHeight);
        const withIt = await high();
        await page.addStyleTag({ content: ".lobbyCrest { display: none !important }" });
        expect(await high(), where).toBe(withIt);
      }
    });

  for (const [width, height] of [[1366, 768], [1920, 1080], [1100, 768], [1280, 640]] as const)
    test(`it has moved nothing on a computer at ${width}x${height}`, async ({ page }) => {
      await playServer(page, { size: { width, height } }, () => []);
      await page.goto("/");
      await expect(crestOf(page)).toHaveCount(1);
      await expect(leagueOf(page)).toHaveCount(1);
      await page.locator(".lobbyProfileBalance").evaluate((purse) => Promise.all(purse.getAnimations().map(({ finished }) => finished)));
      // Without the wheel it is in a row, and the other two still stand in its middle: Friends, whose button is in the bar there, has an empty place at the other end.
      const ends = ":is(.lobbyCrest, .lobbyFriendsPlate)";
      const now = await placesOf(page, `${ends}, ${ends} *`);
      await page.addStyleTag({ content: `${ends} { display: none !important }` });
      const before = await placesOf(page, `${ends}, ${ends} *`);
      expect(before.length).toBeGreaterThan(50);
      expect(now).toEqual(before);
    });

  test("its place on a phone is there before it is known who looks, and nothing moves with what comes later", async ({ page }) => {
    const social = await mockSocial(page);
    await playServer(page, { size: PHONE }, () => []);
    await giveTeam(page, "Night Owls");
    let letIn = (): void => undefined;
    const isLetIn = new Promise<void>((resolve) => (letIn = resolve));
    await page.route("**/auth/me", async (route) => {
      await isLetIn;
      await route.fallback();
    });
    await page.goto("/");
    const row = () => page.locator(".lobbyPlates > button, .lobbyPlates > button > span:first-child").evaluateAll((all) => all.map((part) => part.getBoundingClientRect().toJSON() as DOMRect).map(({ x, width, height }) => [x, width, height].map(Math.round)));
    await expect(page.locator(".lobbyPlate:visible")).toHaveCount(2);
    await expect(crestOf(page)).toHaveCount(0);
    const before = await row();
    expect(before).toHaveLength(8);
    letIn();
    const crest = crestOf(page);
    await expect(crest).toHaveAccessibleName("Night Owls");
    expect(await row()).toEqual(before);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    const growing = () => crest.evaluate((button) => button.getAnimations({ subtree: true }).map(({ effect }) => [(effect as KeyframeEffect).pseudoElement, effect!.getComputedTiming().endTime]));
    // It lasts 200 ms, and a look at the name may take longer: the page itself writes down what has begun.
    const begun = await crest.evaluateHandle((button) => {
      const all: unknown[] = [];
      button.addEventListener("animationstart", () => all.push(...button.getAnimations({ subtree: true }).map(({ effect }) => [(effect as KeyframeEffect).pseudoElement, effect!.getComputedTiming().endTime])));
      return all;
    });
    for (const [said, unread, growsIn] of [
      ["Night Owls: something new", waits(2, 0), "::after"],
      ["Night Owls: 128 requests", waits(2, 128), null],
      ["Night Owls: 127 requests", waits(2, 127), undefined]
    ] as const) {
      social.tell({ type: "SOCIAL_STATE", now: Date.now(), online: [], unread });
      await expect(crest).toHaveAccessibleName(said);
      await expect.poll(growing).toEqual([]);
      expect(await begun.evaluate((all) => all.splice(0)), said).toEqual(growsIn === undefined ? [] : [[growsIn, 200]]);
      expect(await row(), said).toEqual(before);
    }
  });

  test("its word and its number are read in every look beside the wheel", async ({ page }) => {
    await mockSocial(page, { unread: waits(0, 128) });
    await playServer(page, { size: LAPTOP }, () => []);
    await page.goto("/");
    await expect(crestOf(page).locator(".crestCount")).toHaveText("128");
    for (const look of THEME_IDS) {
      await putOn(page, look);
      const read = await readings(page, crestOf(page).locator(".crestName, .crestCount"));
      expect(read, look).toHaveLength(2);
      expect.soft(read.filter(({ contrast }) => contrast < 3).map(({ words, contrast }) => `${words}: ${contrast.toFixed(2)}`), look).toEqual([]);
    }
  });
});

// The rewards that wait stand first in the top row, and on a phone beside the purse, each in a box of its own. They come
// and go while the player looks, so nothing may move with them, and they lie on nothing.
test.describe("the rewards that wait in the lobby", () => {
  const won = { progress: 1, claimable: true };
  const day = (done: number) => ({
    serverDay: "20261227",
    secondsUntilReset: 3_600,
    anyClaimable: done > 0,
    tasks: DAILY_TASKS.map((task, nth) => ({ ...task, progress: nth < done ? 1 : 0, claimed: false, unlocked: nth === 0, claimable: nth === 0 && done > 0 }))
  });
  /** How many wait, and which: the day's tasks, and those of the week. The last are more than there are today. */
  const waiting: Readonly<Record<number, readonly [number, TaskChanges]>> = {
    0: [0, {}],
    1: [0, { boss50: won }],
    2: [1, { mp_finish_20: won }],
    3: [2, { boss50: won }],
    8: [4, { mp_finish_20: won, sp_epic50_x2: won, boss30: won, boss50: won }],
    11: [4, { mp_finish_20: won, sp_epic50_x2: won, boss30: won, boss50: won }]
  };
  const weekWith = (changes: TaskChanges, more: number) => {
    const week = weeklyTasks(changes);
    return { ...week, tasks: [...week.tasks, ...Array.from({ length: more }, (_, nth) => ({ ...week.tasks[0]!, ...won, id: `more${nth}` }))] };
  };
  /** Where every part of the lobby is, but the boxes; how the page scrolls; and what the boxes lie on. */
  const lobby = (page: Page) =>
    page.evaluate(() => {
      const row = document.querySelector(".lobbyParcels");
      const parts = [...document.querySelectorAll("main.lobbyShell *")].filter((part) => part.getClientRects().length > 0 && !row?.contains(part));
      const places = parts.map((part) => {
        const { x, y, width, height } = part.getBoundingClientRect();
        return `${part.tagName} ${part.getAttribute("class")} ${[x, y, width, height].map((px) => px.toFixed(1)).join()}`;
      });
      const all = row === null ? [] : [...row.querySelectorAll(".parcel")];
      const mine = row === null ? [] : [...row.querySelectorAll(".parcel, .parcel > b")].map((part) => part.getBoundingClientRect());
      const placed = all.map((box) => box.getBoundingClientRect());
      const words = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
      const others = parts.filter((part) => part.matches(".lobbyTopBar > button, .lobbyProfileAvatar, .lobbyProfileBalance, .lobbyPlate, .bossBranchWheel, .pyrBranchWheel, .playButton, .compactPlayButton")).map((part) => [part.className, part.getBoundingClientRect()] as const);
      for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
        if (row?.contains(node) || node.parentElement!.closest(".srOnly") !== null) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) others.push([node.textContent!, line]);
      }
      const shared = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      // The wheel and a phone's coin are round.
      const round = [...document.querySelectorAll(".modeWheel, .compactLobbyLogo")].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0);
      const nearest = (from: number, to: number, at: number): number => Math.max(from, Math.min(to, at)) - at;
      const onRound = mine.some((box) => round.some(({ x, y, width }) => Math.hypot(nearest(box.left, box.right, x + width / 2), nearest(box.top, box.bottom, y + width / 2)) < width / 2));
      const { scrollWidth, scrollHeight } = document.documentElement;
      return {
        places,
        page: [scrollWidth, scrollHeight],
        lies: [...others.filter(([, other]) => mine.some((box) => shared(box, other))).map(([name]) => name), ...(onRound ? ["the wheel"] : [])],
        inside: mine.every(({ left, top, right, bottom }) => left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight),
        tall: [...new Set(placed.map(({ height }) => height))],
        // From the left: they stand side by side on one line, with nothing between them.
        apart: placed.slice(1).map((box, nth) => [Math.round(box.x - placed[nth]!.right), Math.round(box.y - placed[nth]!.y)].join()),
        more: all.map(({ textContent }) => textContent)
      };
    });

  for (const [width, height, places] of [[1920, 1080, 8], [1366, 768, 8], [1100, 768, 7], [1024, 768, 6], [900, 768, 4], [390, 844, 2]] as const)
    for (const arena of [true, false])
      test(`move nothing and lie on nothing at ${width}x${height}, ${arena ? "with" : "without"} the Boss Arena`, async ({ page }) => {
        // Of the names under the numbers beside a phone's picture, these two are among the longest.
        for (const language of ["en", "lt"]) {
          let before: Awaited<ReturnType<typeof lobby>> | undefined;
          for (const [count, [done, tasks]] of Object.entries(waiting)) {
            const many = Number(count);
            const shown = Math.min(many, places);
            const where = `${many}, ${language}`;
            await page.unrouteAll();
            await playServer(page, { size: { width, height }, language }, () => [], { "/daily/tasks": day(done), "/weekly/tasks": weekWith(tasks, Math.max(0, many - 8)) });
            await page.goto("/");
            // The account's lobby, once its purse has come in: that slides.
            await expect(page.locator(".lobbyDailyButton"), where).toBeVisible();
            await expect(friendsOf(page), where).toHaveCount(1);
            await expect(leagueOf(page), where).toHaveCount(1);
            await page.locator(".lobbyProfileBalance").evaluate((purse) => Promise.all(purse.getAnimations().map(({ finished }) => finished)));
            if (!arena) await page.addStyleTag({ content: "[data-boss-branch], .bossBranchArt { display: none !important }" });
            if (many > 0) await expect(page.locator('.parcel[data-state="waiting"]'), where).toHaveCount(shown);
            else await expect(page.locator(".lobbyParcels"), where).toHaveCount(0);
            const now = await lobby(page);
            expect(now.lies, where).toEqual([]);
            before ??= now;
            expect(now.places, where).toEqual(before.places);
            expect(now.page, where).toEqual(before.page);
            if (many === 0) continue;
            expect([now.tall, now.inside], where).toEqual([[width === 390 ? 46 : 52], true]);
            expect(now.apart, where).toEqual(Array.from({ length: shown - 1 }, () => "0,0"));
            expect(now.more, where).toEqual(Array.from({ length: shown }, (_, nth) => (nth === 0 && many > shown ? `+${many - shown}` : "")));
          }
        }
      });
});

test("the top bar is in the window above the cup's layer, wherever the page was scrolled to", async ({ page }) => {
  test.skip(!CUP_RUN, "the layer is the Weekly Cup's: a run with CUP_E2E=1");
  // The lowest window with the wheel: the lobby is 23 px taller. The bar scrolls away with the
  // page; the layer holds to the window, and the bar above it must too.
  await page.setViewportSize({ width: 1280, height: 681 });
  await mockCup(page, STATES.registered);
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY), "the lobby is no taller than the window: nothing to prove").toBeGreaterThan(20);
  const settings = page.locator(".lobbyTopBar > :last-child");
  expect((await settings.boundingBox())?.y, "the bar scrolls away with the page").toBeLessThan(0);

  await page.locator("[data-cup-branch]:visible").click();
  await expect(page.locator(".cupArena")).toBeVisible();
  await expectAllInsideViewport(page.locator(".lobbyTopBar > *"), { name: "low", width: 1280, height: 681, lobbyMode: "desktop" }, "top bar button above the layer");
});

/** Lobijs pārslēdzas starp diviem izkārtojumiem; testam jāstrādā abos. */
async function visiblePlayButton(page: Page): Promise<Locator> {
  const compact = page.locator(".compactPlayButton");
  if (await compact.isVisible()) return compact;
  const desktop = page.locator(".playButton:not(.multiplayerButton)");
  await expect(desktop, "neither compact nor desktop play button is visible").toBeVisible();
  return desktop;
}

async function prepareLayoutPage(page: Page) {
  await page.goto("/");
}

async function clickVisiblePlayButton(page: Page, lobbyMode: ViewportCase["lobbyMode"]) {
  const playButton = lobbyMode === "compact" ? page.locator(".compactPlayButton") : page.locator(".playButton:not(.multiplayerButton)");
  await expect(playButton).toBeVisible();
  await playButton.click();
}

async function expectAllInsideViewport(locator: Locator, viewport: ViewportCase, label: string) {
  const count = await locator.count();
  for (let index = 0; index < count; index += 1) {
    await expectInsideViewport(locator.nth(index), viewport, `${label} ${index + 1}`);
  }
}

async function expectInsideViewport(locator: Locator, viewport: ViewportCase, label: string) {
  await expect(locator, `${label} should be visible`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} should have a bounding box`).not.toBeNull();
  if (!box) return;

  const tolerance = 1;
  expect(box.x, `${label} left edge should be inside viewport`).toBeGreaterThanOrEqual(-tolerance);
  expect(box.y, `${label} top edge should be inside viewport`).toBeGreaterThanOrEqual(-tolerance);
  expect(box.x + box.width, `${label} right edge should be inside viewport`).toBeLessThanOrEqual(viewport.width + tolerance);
  expect(box.y + box.height, `${label} bottom edge should be inside viewport`).toBeLessThanOrEqual(viewport.height + tolerance);
}

test("a dialog uses a phone's width: the new multiplayer room's, as the settings'", async ({ page }) => {
  const width = 390;
  await page.setViewportSize({ width, height: 844 });
  await page.goto("/");
  await page.locator(".compactMultiplayerButton").click();
  await page.getByRole("button", { name: /Create room/ }).first().click();
  const dialog = page.getByRole("dialog");
  // Once it has finished coming in: near the screen's edges, over neither of them.
  await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(width * 0.88);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
});

// What a season leaves on a window (snow on its top, leaves at its foot) stands out over its edge, and the
// window gives it that room. The season's own stylesheet says how much.
interface Room {
  /** How far it stands out, at its full size. */
  readonly top: number;
  readonly bottom: number;
  readonly side: number;
}
/** What the season's stylesheet says of it. */
function roomOf(season: string): Room {
  const css = readFileSync(new URL(`../../apps/web/styles/seasons/${season}.css`, import.meta.url), "utf8");
  const px = (side: keyof Room): number => Number(new RegExp(`--cap-${side}:\\s*(?:calc\\()?(\\d+)px`, "u").exec(css)![1]);
  return { top: px("top"), bottom: px("bottom"), side: px("side") };
}
const CAPS = Object.fromEntries(SCENE_LOOKS.map((season) => [season, roomOf(season)])) as Readonly<Record<SceneLook, Room>>;

/** Once a window is open: the page sets the theme of its own accord as it starts. */
const wear = (page: Page, season: SceneLook | null): Promise<unknown> =>
  page.evaluate((id) => (id === null ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = id)), season);

/** A window of the lobby, open and at rest. */
async function openFromLobby(page: Page, button: string, dialog: string): Promise<Locator> {
  const window = page.locator(dialog);
  await expect(async () => {
    if (!(await window.isVisible())) await page.locator(button).click({ timeout: 1_000 });
    await expect(window).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await window.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return window;
}

/**
 * Whether a window has a cap, how far that stands out over its edges, how much of it the screen cuts off, whether both
 * its ends fit (if not, the browser draws it smaller, and it hangs in the air), and what can not be read for it.
 */
const capOf = (window: Locator) =>
  window.evaluate(async (element) => {
    const box = element.getBoundingClientRect();
    const scale = box.width / (element as HTMLElement).offsetWidth;
    const { borderImageSource, borderImageSlice, borderImageOutset, borderImageWidth } = getComputedStyle(element);
    const sides = (told: string, times: number): readonly [number, number, number, number] => {
      const [top = 0, right = top, bottom = top, left = right] = told.split(" ").map((side) => Number.parseFloat(side) * times);
      return [top, right, bottom, left];
    };
    const out = sides(borderImageOutset, scale);
    const drawn = sides(borderImageWidth, scale);
    const room = [box.top, innerWidth - box.right, innerHeight - box.bottom, box.left];
    const worn = borderImageSource !== "none";
    const [width, height] = [box.width + out[1] + out[3], box.height + out[0] + out[2]];

    // The picture once more, corner by corner as the browser lays it, to be asked where it is opaque.
    const pen = Object.assign(document.createElement("canvas"), { width: Math.ceil(width), height: Math.ceil(height) }).getContext("2d", { willReadFrequently: true })!;
    if (worn) {
      const picture = new Image();
      picture.src = /url\("(.+)"\)/u.exec(borderImageSource)![1]!;
      await picture.decode();
      const slice = sides(borderImageSlice, 1);
      for (const [y, x] of [[0, 1], [0, 3], [2, 1], [2, 3]] as const) {
        if ([slice[x], slice[y], drawn[x], drawn[y]].includes(0)) continue;
        const from = [x === 3 ? 0 : picture.width - slice[x], y === 0 ? 0 : picture.height - slice[y]] as const;
        pen.drawImage(picture, ...from, slice[x], slice[y], x === 3 ? 0 : width - drawn[x], y === 0 ? 0 : height - drawn[y], drawn[x], drawn[y]);
      }
    }
    const { data } = pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height);
    /** How much of a part that is seen, not scrolled away, lies over what is opaque. */
    const over = (part: Element, rect: DOMRect): number => {
      let [left, top, right, bottom] = [rect.left, rect.top, rect.right, rect.bottom];
      for (let at: Element | null = part; at !== null && at !== element.parentElement; at = at.parentElement) {
        if (getComputedStyle(at).overflowY === "visible") continue;
        const clip = at.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, clip.left), Math.max(top, clip.top), Math.min(right, clip.right), Math.min(bottom, clip.bottom)];
      }
      // What only a screen reader is told is a point.
      if (right - left < 2 || bottom - top < 2) return 0;
      let [opaque, all] = [0, 0];
      for (let y = Math.round(top - box.top + out[0]); y < bottom - box.top + out[0]; y += 1)
        for (let x = Math.round(left - box.left + out[3]); x < right - box.left + out[3]; x += 1) {
          all += 1;
          if ((data[(y * pen.canvas.width + x) * 4 + 3] ?? 0) > 128) opaque += 1;
        }
      return opaque / Math.max(all, 1);
    };
    const parts: (readonly [string, number])[] = [...element.querySelectorAll("button, a, input")].map((button) => [`<${button.getAttribute("aria-label") ?? button.textContent}>`, over(button, button.getBoundingClientRect())]);
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode())
      for (const word of node.textContent!.matchAll(/\S+/gu)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        // The letters, without the air over and under them.
        for (const { x, y, width: wide, height: high } of range.getClientRects()) parts.push([word[0], over(node.parentElement!, new DOMRect(x, y + high * 0.2, wide, high * 0.6))]);
      }
    return {
      worn,
      out: Math.max(...out),
      cut: Math.max(...out.map((side, nth) => side - room[nth]!)),
      fits: drawn[1] + drawn[3] <= width + 0.5,
      // Up to a fifth is the tip of an icicle or of a leaf behind a letter: the word is still read.
      unread: parts.filter(([, share]) => share > 0.2).map(([what, share]) => `${what}: ${Math.round(share * 100)} %`)
    };
  });

test("on a phone the Store fills the screen and the settings use its width, in a season as without one", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const season of [null, "winter", "autumn"] as const) {
    await page.goto("/");
    const settings = await openFromLobby(page, ".lobbySettingsButton", ".settingsDialog");
    await wear(page, season);
    expect(Math.round((await settings.boundingBox())!.width), `the settings, ${season}`).toBe(352);
    expect((await capOf(settings)).worn, `the settings' cap, ${season}`).toBe(season !== null);
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    const store = await openFromLobby(page, ".lobbyStoreButton", ".storeDialog");
    expect(await store.boundingBox(), `the Store, ${season}`).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    expect((await capOf(store)).worn, `the Store's cap, ${season}`).toBe(false);
  }
});

for (const [width, height] of [[1920, 910], [1366, 768], [1366, 600], [844, 390], [390, 844]] as const) {
  test(`what a season leaves on a window is whole on the screen, and behind no word, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const season of SCENE_LOOKS) {
      await page.goto("/");
      await openFromLobby(page, ".lobbySettingsButton", ".settingsDialog");
      await wear(page, season);
      for (const [button, dialog] of [[".lobbySettingsButton", ".settingsDialog"], [".lobbyHelpButton", ".rulesDialog"], [".lobbyLoginButton", ".authDialog"], [".lobbyStoreButton", ".storeDialog"]] as const) {
        const window = await openFromLobby(page, button, dialog);
        const cap = await capOf(window);
        const fills = dialog === ".storeDialog" && width <= 480;
        expect(cap.worn, `${dialog} has it, ${season}`).toBe(!fills);
        if (!fills) expect(cap.out, `${dialog}: it stands out, ${season}`).toBeGreaterThan(10);
        // A phone held sideways is lower than the form to sign in, with a season and without one.
        if (dialog !== ".authDialog" || height > 480) expect(cap.cut, `${dialog}: cut off by the screen, px, ${season}`).toBeLessThanOrEqual(0);
        expect(cap.unread, `${dialog}: over the cap, ${season}`).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(window).toHaveCount(0);
      }
    }
  });
}

test("a small question stays where it is in every season, and what that leaves on it is smaller with it", async ({ page }) => {
  await page.goto("/");
  for (const height of [768, 600]) {
    await page.setViewportSize({ width: 1366, height });
    if (height === 768) await clickVisiblePlayButton(page, "desktop");
    const question = await openFromLobby(page, ".exitButton", ".exitDialog");
    const place = await question.boundingBox();
    for (const season of SCENE_LOOKS) {
      await wear(page, season);
      expect(await question.boundingBox(), `${season}, ${height}`).toEqual(place);
      const cap = await capOf(question);
      expect(cap, `${season}, ${height}`).toMatchObject({ worn: true, fits: true, unread: [] });
      expect(cap.out).toBeLessThan(Math.max(CAPS[season].top, CAPS[season].bottom, CAPS[season].side));
      expect(cap.cut).toBeLessThanOrEqual(0);
    }
    await wear(page, null);
  }
});

test("a window that is too high for a season gives up room on the side of what that leaves on it, and no more", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  await page.goto("/");
  const settings = await openFromLobby(page, ".lobbySettingsButton", ".settingsDialog");
  for (const season of SCENE_LOOKS) {
    await wear(page, season);
    const { y, height } = (await settings.boundingBox())!;
    const { top, bottom } = CAPS[season];
    expect({ above: Math.round(y), below: Math.round(600 - y - height) }, season).toEqual({ above: Math.max(20, top + 6), below: Math.max(20, bottom + 6) });
  }
});

test("all seven rows of the Vault are seen in winter, as without a season", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 910 });
  await page.goto("/");
  const store = await openFromLobby(page, ".lobbyStoreButton", ".storeDialog");
  await expect(store.locator(".vault")).toBeVisible();
  for (const season of [null, "winter"] as const) {
    await wear(page, season);
    expect(await store.locator(".shopScroll").evaluate((list) => list.scrollHeight - list.clientHeight), `scrolls, ${season}`).toBeLessThanOrEqual(0);
  }
});

test("with less motion a changed style is in place at once, not a frame later", async ({ page }) => {
  await page.goto("/");
  const top = await page.evaluate(() => {
    const box = document.body.appendChild(document.createElement("div"));
    box.style.cssText = "position: fixed; top: 10px";
    box.getBoundingClientRect();
    box.style.top = "90px";
    return box.getBoundingClientRect().top;
  });
  expect(top).toBe(90);
});
