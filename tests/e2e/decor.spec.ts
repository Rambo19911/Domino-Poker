import { DAILY_TASKS, SEASON_LOOKS, type BossTicketsAnswer, type PyramidDay, type RoomSummary } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";

import { BOSSES } from "../../apps/web/lib/boss/bosses";
import type { DailyTasksView } from "../../apps/web/lib/daily/dailyApi";
import type { Box } from "../../apps/web/lib/decor/places";
import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { bot, free, human, listFrame, summary } from "../../apps/web/test/classic/rooms/frames";
import { keyOf } from "../../apps/web/test/publicKey";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { at, expectBehind, expectInside, isOver, LAPTOP, linesIn, objectOf, openFrom, OWNERS, PHONE, playServer, readBadly, seenIn, SMALL, takeAway, type Size, type Visitor } from "./decor-parts";
import { readings } from "./readable";
import { samePicture } from "./same-picture";

// The decor of the screens that have it: it stands behind the content, in the place that is empty, and
// changes nothing of what was there. How each piece is drawn is tested by its component.

test.describe("the open rooms of Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);

  const SCREEN = ".classicRooms";
  const table = (page: Page) => objectOf(page, "classicList");
  const rooms = (count: number) =>
    Array.from({ length: count }, (_, index) => summary({ id: `room-${index}`, entryFee: index % 2 === 0 ? 0 : 50, seats: [human(`Player ${index}`), bot, free, free] }));

  /** The lobby of a signed-in player whose server has `count` rooms; `null`: it has not said yet. */
  async function open(page: Page, size: Size, count: number | null, language = "en"): Promise<void> {
    await playServer(page, { size, language }, (type, now) => (type === "CLASSIC_LIST_SUBSCRIBE" && count !== null ? [listFrame(rooms(count), now)] : []));
    await page.goto("/#classic-rooms");
    // The coins are known, and the "connection lost" beside them is gone.
    await expect(page.locator(".classicRoomsChip")).toHaveText([/500/]);
    if (count !== null) await expect(page.locator(count === 0 ? ".classicRoomsEmpty" : ".classicRoomRow").first()).toBeVisible();
  }

  for (const size of [OWNERS, LAPTOP])
    for (const count of [0, 2, 8])
      test(`a table stands behind ${count} rooms at ${size.width}x${size.height}, whole only while there are none`, async ({ page }) => {
        await open(page, size, count);
        await expect(table(page)).toHaveCSS("opacity", count === 0 ? "1" : "0.17");
        expectInside(await seenIn(page, "classicList"));
        await expectBehind(page, SCREEN);
      });

  // Italian has the longest line; in the smaller window every language's reaches over the table's gold rim.
  for (const size of [OWNERS, LAPTOP])
    test(`the words on the table are read well at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, size, 0, "it");
      // A season has a table of its own, and may have snow under the words.
      for (const look of ["base", ...SEASON_LOOKS]) {
        await page.evaluate((id) => (id === "base" ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = id)), look);
        await expect(page.locator(`${at("classicList")}[data-look="${look}"] .decorPicture[data-ready]`)).not.toHaveCount(0);
        await expect(page.locator(`${at("classicList")} .decorPicture:not([data-ready])`)).toHaveCount(0);
        const words = await readings(page, page.locator(".classicRoomsEmpty > :not(button)"));
        expect(words).toHaveLength(2);
        for (const { words: line, contrast } of words) expect.soft(contrast, `${look}: ${line}`).toBeGreaterThanOrEqual(4.5);
      }
    });

  test("a tab without rooms has the whole table, whatever the other tabs have", async ({ page }) => {
    await open(page, OWNERS, 1);
    await expect(table(page)).toHaveCSS("opacity", "0.17");
    await page.getByRole("tab", { name: /^For coins/ }).click();
    await expect(table(page)).toHaveCSS("opacity", "1");
  });

  // English is short; French and Dutch have the longest rules.
  for (const language of ["en", "fr", "nl"])
    test(`the fan stands under the rules, clear of their last button (${language})`, async ({ page }) => {
      await open(page, OWNERS, 0, language);
      const button = (await page.locator(".classicRoomsGuide").boundingBox())!;
      const side = await seenIn(page, "classicSide");
      expectInside(side);
      for (const { y } of side.seen) expect(y).toBeGreaterThanOrEqual(button.y + button.height);
    });

  test("where the rules leave no room under them, there is no fan", async ({ page }) => {
    await open(page, LAPTOP, 0, "fr");
    await expect(table(page)).toBeVisible();
    await expect(page.locator(at("classicSide"))).toBeHidden();
  });

  test("there is no decor before the rooms are known, nor on a phone", async ({ page }) => {
    await open(page, OWNERS, null);
    await expect(page.locator(".classicRoomsRules")).toBeVisible();
    await expect(page.locator(".decor")).toHaveCount(0);
    await page.goto("about:blank");
    await open(page, PHONE, 0);
    await expect(page.locator(".decor")).toHaveCount(0);
  });
});

test.describe("the multiplayer lobby", () => {
  const SCREEN = ".mpLobby";
  const FULL_SCREEN = { width: 1920, height: 1080 };
  const columns = (page: Page) => page.locator(".mpColumn");

  /** How many public and how many private rooms the server has. */
  type Rooms = readonly [open: number, locked: number];
  const room = (isPrivate: boolean) => (_: unknown, index: number): RoomSummary => {
    const now = Date.now();
    const visibility = isPrivate ? "private" : "public";
    return { id: `${visibility}-${index}`, code: "ABC234", visibility, isPrivate, status: index % 4 === 3 ? "IN_GAME" : "WAITING", seatsFilled: 1 + (index % 4), seatsTotal: 4, hostDisplayId: `Player ${index}`, createdAt: now, expiresAt: now + 3_000_000, numberOfRounds: 7, entryFee: index % 2 === 0 ? 0 : 5000 };
  };

  /** The lobby once the server has said which rooms it has; `null`: it has not said yet. */
  async function open(page: Page, visitor: Visitor, rooms: Rooms | null): Promise<void> {
    await page.addInitScript(() => sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
    await playServer(page, visitor, (type) => {
      if (type !== "HELLO" || rooms === null) return [];
      const [open, locked] = rooms.map((length, index) => Array.from({ length }, room(index === 1)));
      return [{ type: "LOBBY_STATE", rooms: [...open!, ...locked!], onlineCount: 3 }];
    });
    await page.goto("/");
    await expect(page.locator(SCREEN)).toBeVisible();
    if (rooms !== null && visitor.size !== PHONE) await expect(page.locator(".mpColumnHead .mpChip")).toHaveText([`${rooms[0]}`, `${rooms[1]}`, /3/]);
  }

  for (const size of [OWNERS, LAPTOP])
    for (const rooms of [[0, 0], [2, 2], [7, 0], [0, 7]] as const)
      test(`a table stands behind ${rooms[0]} open rooms and a lock behind ${rooms[1]} private ones at ${size.width}x${size.height}, each whole while its column has none`, async ({ page }) => {
        await open(page, { size, guest: rooms[0] === 2 }, rooms);
        await expect(objectOf(page, "mpPublic")).toHaveCSS("opacity", rooms[0] === 0 ? "0.82" : "0.18");
        await expect(objectOf(page, "mpPrivate")).toHaveCSS("opacity", rooms[1] === 0 ? "0.82" : "0.18");
        expectInside(await seenIn(page, "mpPublic"));
        expectInside(await seenIn(page, "mpPrivate"));
        await expectBehind(page, SCREEN);
      });

  for (const size of [OWNERS, FULL_SCREEN])
    test(`loose tiles stand beside the columns and a line under them at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size }, [0, 0]);
      const around = await seenIn(page, "mpShell");
      expect(around.seen).toHaveLength(3);
      expectInside(around);
      const [first, , last] = await Promise.all((await columns(page).all()).map(async (column) => (await column.boundingBox())!));
      const isClear = ({ x, y, width }: Box): boolean => x + width <= first!.x || x >= last!.x + last!.width || y >= first!.y + first!.height;
      expect(around.seen.filter((box) => !isClear(box))).toEqual([]);
    });

  // Ukrainian has the highest rows: in a narrow column their words take a line more.
  for (const size of [OWNERS, LAPTOP, { width: 1120, height: 900 }])
    test(`the line at the foot of a column goes through no room at ${size.width}x${size.height}`, async ({ page }) => {
      for (const count of [2, 3, 4, 5]) {
        await page.goto("about:blank");
        await open(page, { size, language: "uk" }, [count, count]);
        await expect(objectOf(page, "mpPublic")).toBeVisible();
        const struck = await columns(page).evaluateAll((all) =>
          all.flatMap((column) => {
            const line = column.querySelector('.decor > [data-kind="line"]')?.getBoundingClientRect();
            const words = [...column.querySelectorAll(".mpRoomRow, .mpHint")].map((element) => element.getBoundingClientRect());
            return line === undefined || line.height === 0 ? [] : words.filter(({ top, bottom }) => top < line.bottom && bottom > line.top);
          })
        );
        expect(struck, `${count} rooms`).toEqual([]);
        if (count === 2) await expect(page.locator(`${at("mpPublic")} > [data-kind="line"]`)).toBeVisible();
      }
    });

  // With two rooms the last words of the smaller window lie on
  // the table, with seven the rooms do. A room whose game is on is dimmed, with the decor and without.
  for (const [size, count] of [[OWNERS, 7], [LAPTOP, 2]] as const)
    test(`words are read well over the decor of ${count} rooms at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size, language: "lv" }, [count, count]);
      await expect(objectOf(page, "mpPublic")).toBeVisible();
      expect(await readBadly(page, ":is(.mpColumn:has(> .decor) .mpHint, .mpRoomRow:not(.isLocked) :is(.mpRoomName, .mpRoomSeats, .mpChip, .mpRoomButton))", count * 4)).toEqual([]);
    });

  test("a window without room beside the columns has no loose tiles", async ({ page }) => {
    await open(page, { size: LAPTOP }, [0, 0]);
    await expect(objectOf(page, "mpPublic")).toBeVisible();
    await expect(page.locator(at("mpShell"))).toHaveCount(0);
  });

  test("a window without room under the columns has nothing there, but its loose tiles", async ({ page }) => {
    await open(page, { size: { width: 1920, height: 800 } }, [0, 0]);
    await expect(page.locator(`${at("mpShell")} > [data-kind="tiles"]`)).toHaveCount(2);
    for (const kind of ["rays", "line"]) await expect(page.locator(`${at("mpShell")} > [data-kind="${kind}"]`)).toBeHidden();
  });

  // The rays rise from under the window's edge, higher than the columns' lower end.
  for (const size of [OWNERS, FULL_SCREEN])
    test(`the decor is seen in the rooms' columns and beside them, and nothing of it in the chat at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size }, [0, 0]);
      await expect(page.locator(`${at("mpShell")} > [data-kind="rays"]`)).toBeVisible();
      await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
      const boxes = await Promise.all((await columns(page).all()).map(async (column) => (await column.boundingBox())!));
      const shoot = async (): Promise<readonly Buffer[]> => {
        const pictures: Buffer[] = [];
        for (const clip of [{ x: 0, y: 200, width: 290, height: 600 }, ...boxes]) pictures.push(await page.screenshot({ clip }));
        return pictures;
      };
      const shown = await shoot();
      await takeAway(page);
      const bare = await shoot();
      expect(await Promise.all(shown.map((picture, index) => samePicture(picture, bare[index]!)))).toEqual([false, false, false, true]);
    });

  test("there is no decor before the rooms are known, nor on a phone", async ({ page }) => {
    await open(page, { size: OWNERS }, null);
    await expect(columns(page)).toHaveCount(3);
    await expect(page.locator(".decor")).toHaveCount(0);
    await page.goto("about:blank");
    await open(page, { size: PHONE }, [0, 0]);
    await expect(page.locator(".decor")).toHaveCount(0);
  });

  // It steps back behind the rooms that can be joined, and is read as well in a season as without it.
  for (const size of [FULL_SCREEN, LAPTOP, SMALL])
    test(`what a room in play costs is read no worse in any season (${size.width}x${size.height})`, async ({ page }) => {
      await open(page, { size }, [4, 4]);
      const fees = page.locator(".mpRoomRow.isLocked .mpRoomFee");
      const worst = async (look: string): Promise<number> => {
        await page.evaluate((id) => (document.documentElement.dataset.theme = id), look);
        await page.waitForLoadState("networkidle");
        const read = await readings(page, fees);
        expect(read).toHaveLength(2);
        return Math.min(...read.map(({ contrast }) => contrast));
      };
      const standard = await worst("");
      for (const season of SEASON_LOOKS) expect(await worst(season), season).toBeGreaterThanOrEqual(standard);
    });

  // The scene of a season is behind them, such as the wisteria and the cherry of spring, as light as the words. A phone has the rooms alone, and two buttons.
  for (const [size, parts, count] of [
    [OWNERS, ":is(.mpLobbyTitle, .mpLobbyActionRow > *, .mpColumnHead *, .mpColumnBody *)", 25],
    [LAPTOP, ":is(.mpLobbyTitle, .mpLobbyActionRow > *, .mpColumnHead *, .mpColumnBody *)", 25],
    [PHONE, ".mplActions > button", 2]
  ] as const)
    for (const season of SEASON_LOOKS)
      test(`the words of the multiplayer lobby are read over the scene of ${season} (${size.width}x${size.height})`, async ({ page }) => {
        await open(page, { size, language: "lv" }, [2, 1]);
        await page.evaluate((id) => (document.documentElement.dataset.theme = id), season);
        // Without its scene everything is read.
        await page.locator(".mpLobby").evaluate(async (screen) => {
          const scene = new Image();
          scene.src = /url\("([^"]+)"\)/u.exec(getComputedStyle(screen).backgroundImage)![1]!;
          await scene.decode();
        });
        await page.waitForTimeout(300);
        const words = await readings(page, page.locator(parts));
        expect(words.length).toBeGreaterThanOrEqual(count);
        expect(words.filter(({ contrast, easy }) => contrast < (easy ? 3 : 4.5))).toEqual([]);
      });
});

test.describe("the Daily Pyramid", () => {
  const SCREEN = ".pyramidLayer";
  const NARROW = { width: 1120, height: 700 };
  const cup = (page: Page) => objectOf(page, "pyramidBest");
  const CLEARED = { status: "cleared", parks: 5, undos: 3, timeMs: 154_000, place: 2 } as const;

  const dayWith = (best: number, run: PyramidDay["run"]): PyramidDay => {
    const now = Date.now();
    const top = Array.from({ length: best }, (_, index) => ({ place: index + 1, publicKey: keyOf(`p${index}`), username: `Player ${index}`, avatar: "avatar-01", parks: 5 + index, timeMs: 134_000 + index * 11_000 }));
    return { day: "20261224", par: 4, pockets: 2, serverNow: now, endsAt: now + 44_427_000, run, top, me: null };
  };

  /** The layer once the server has said who is the best of the day; `null`: it has not said yet. */
  async function open(page: Page, visitor: Visitor, best: number | null, run: PyramidDay["run"] = null): Promise<void> {
    await playServer(page, visitor, () => [], best === null ? {} : { "/daily/pyramid": dayWith(best, run) });
    await openFrom(page, visitor.size === PHONE ? ".lobbyPlate[data-pyramid-branch]" : ".pyrBranchWheel", SCREEN);
    if (best !== null) await expect(page.locator(best === 0 ? ".pyrEmpty" : ".pyrList li")).toHaveCount(Math.max(1, best));
  }

  for (const size of [OWNERS, LAPTOP, SMALL])
    for (const [best, guest] of [[0, false], [0, true], [10, false], [10, true]] as const)
      test(`a cup stands behind ${best} of the best at ${size.width}x${size.height} for ${guest ? "a guest" : "a player"}, whole only while there are none`, async ({ page }) => {
        await open(page, { size, guest }, best);
        await expect(cup(page)).toHaveCSS("opacity", best === 0 ? "0.82" : "0.17");
        // Tile rows on both sides: the right one steps back once the list reaches it.
        expect(await objectOf(page, "pyramidLobby").evaluateAll((all) => all.map((row) => getComputedStyle(row).opacity))).toEqual(["0.69", best === 0 ? "0.69" : "0.17"]);
        for (const place of ["pyramidLobby", "pyramidBest"] as const) expectInside(await seenIn(page, place));
        await expectBehind(page, SCREEN);
      });

  // French and Ukrainian break most lines of the narrow columns, and Belarusian has the widest line under the button.
  for (const size of [OWNERS, LAPTOP, SMALL, NARROW, { width: 2560, height: 1300 }])
    for (const [language, guest] of [["fr", false], ["uk", true], ["be", false]] as const)
      test(`nothing that is whole stands behind words at ${size.width}x${size.height} (${language})`, async ({ page }) => {
        await open(page, { size, language, guest }, 0);
        const words = await linesIn(page, SCREEN);
        const seen = [...(await seenIn(page, "pyramidLobby")).seen, ...(await seenIn(page, "pyramidBest")).seen];
        // A narrow window has no room for the rows of tiles beside the middle column.
        expect(seen).toHaveLength(size === NARROW ? 1 : 3);
        const withAir = ({ x, y, width, height }: Box): Box => ({ x: x - 8, y, width: width + 16, height });
        for (const box of seen) expect(words.filter((line) => isOver(line, withAir(box)))).toEqual([]);
      });

  test("the right row of tiles is whole until the list comes near it", async ({ page }) => {
    for (const [size, best, guest] of [[OWNERS, 6, true], [LAPTOP, 6, true], [SMALL, 6, true]] as const) {
      await open(page, { size, guest, language: "uk" }, best);
      await expect(objectOf(page, "pyramidLobby").last()).toHaveCSS("opacity", "0.69");
      const [, right] = (await seenIn(page, "pyramidLobby")).seen;
      expect((await linesIn(page, ".pyrBest")).filter((line) => isOver(line, right!))).toEqual([]);
      await page.goto("about:blank");
    }
  });

  for (const size of [OWNERS, LAPTOP, SMALL, NARROW])
    for (const language of ["lv", "fr", "sv"])
      test(`a line over each level and one under the tiles go through nothing at ${size.width}x${size.height} (${language})`, async ({ page }) => {
        for (const run of [null, CLEARED]) {
          await open(page, { size, language }, 0, run);
          const level = page.locator(`${at("pyramidLevel")} > .decorPiece`);
          await expect(level).toHaveCount(3);
          const lines = await level.evaluateAll((all) => all.map((line) => line.getBoundingClientRect().toJSON() as Box));
          const words = await linesIn(page, ".pyrPracticeColumn");
          // Its small domino is 14 px high, in the middle of the 24 px of a line.
          const inked = ({ x, y, width, height }: Box): Box => ({ x, y: y + (height * 5) / 24, width, height: (height * 14) / 24 });
          for (const line of lines) expect(words.filter((word) => isOver(word, inked(line)))).toEqual([]);
          const under = inked((await page.locator(`${at("pyramidToday")} > .decorPiece`).boundingBox())!);
          const hero = (await page.locator(".pyrHero > :first-child").boundingBox())!;
          expect(under.y).toBeGreaterThanOrEqual(hero.y + hero.height);
          const numbers = (await page.locator(".pyrPar").boundingBox())!;
          expect(under.y + under.height).toBeLessThanOrEqual(numbers.y + 0.5);
          await page.goto("about:blank");
        }
      });

  for (const [size, best] of [[OWNERS, 0], [OWNERS, 10], [LAPTOP, 10], [SMALL, 10]] as const)
    test(`words are read well over the decor of ${best} of the best at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size, language: "uk" }, best);
      await expect(cup(page)).toBeVisible();
      // The layer has come in: before that its words are not there to be read.
      await expect(page.locator(".pyramidLayer .cupHead")).toHaveCSS("opacity", "1");
      expect(await readBadly(page, `${SCREEN} :is(h2, h3, p, b, small, .pyrPar > span, .pyrNext > span, .pyrListHead span, .pyrList li > span, .lbName, .lbName *)`, 15)).toEqual([]);
    });

  test("there is no cup and no tiles before the day is known, and nothing at all on a phone", async ({ page }) => {
    await open(page, { size: OWNERS }, null);
    await expect(page.locator(`${at("pyramidLevel")} > .decorPiece`)).toHaveCount(3);
    await expect(page.locator(":is(.decorPicture, .decorRays)")).toHaveCount(0);
    await page.goto("about:blank");
    await open(page, { size: PHONE }, 0);
    await expect(page.locator(".decor")).toHaveCount(0);
  });
});

test.describe("the Boss Arena", () => {
  const SCREEN = ".bossArena";
  const NARROW = { width: 1101, height: 681 };
  const middle = ({ x, y, width, height }: Box) => [x + width / 2, y + height / 2] as const;

  async function open(page: Page, visitor: Visitor, tickets: BossTicketsAnswer = { open: { id: "11111111-1111-4111-8111-111111111111", tier: "obsidian", starts: 0 }, points: 4 }): Promise<void> {
    await playServer(page, visitor, () => [], { "/weekly/tasks": weeklyTasks({ boss30: { progress: 1, claimable: true } }), "/sp/boss-ticket": tickets });
    await page.goto("/#boss-arena");
    await expect(page.locator(".bossTicket")).toHaveCount(2);
    // The layer has come in.
    await expect(page.locator(`${SCREEN} .cupBody`)).toHaveCSS("opacity", "1");
  }

  // 1840 px is the narrowest window that has them.
  for (const [size, language] of [[OWNERS, "lv"], [{ width: 1920, height: 1080 }, "be"], [{ width: 1840, height: 700 }, "uk"]] as const)
    test(`a monolith stands on each side of the page at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      await open(page, { size, language });
      await expect(objectOf(page, "bossArena")).toHaveCount(2);
      const arena = await seenIn(page, "bossArena");
      expectInside(arena);
      const [left, right] = arena.seen;
      const content = (await page.locator(".bossCards").boundingBox())!;
      expect(left!.x + left!.width).toBeLessThan(content.x - 8);
      expect(right!.x).toBeGreaterThan(content.x + content.width + 8);
      await expectBehind(page, SCREEN);
    });

  for (const size of [LAPTOP, SMALL, NARROW, { width: 1839, height: 910 }])
    test(`only light stands behind the page at ${size.width}x${size.height}, and goes along with the portraits`, async ({ page }) => {
      await open(page, { size });
      for (const { id } of BOSSES) await expect(page.locator(`${at(id)} > [data-kind="glow"]`)).toHaveCount(1);
      await expect(page.locator(at("bossArena"))).toHaveCount(0);
      for (const down of [0, 60]) {
        await page.locator(".bossBody").evaluate((body, top) => body.scrollTo({ top, behavior: "instant" }), down);
        for (const [nth, { id }] of BOSSES.entries()) {
          const [x, y] = middle((await page.locator(`${at(id)} > .decorPiece`).boundingBox())!);
          const portrait = middle((await page.locator(".bossFigure").nth(nth).boundingBox())!);
          expect(Math.hypot(x - portrait[0], y - portrait[1])).toBeLessThan(1.5);
        }
      }
      await expectBehind(page, SCREEN);
    });

  for (const [size, language] of [[OWNERS, "lv"], [LAPTOP, "be"], [NARROW, "fr"]] as const)
    test(`the line under the portraits goes through nothing at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      await open(page, { size, language });
      const line = page.locator(`${at("bossLine")} > .decorPiece`);
      await expect(line).toBeVisible();
      const { x, y, width, height } = (await line.boundingBox())!;
      const inked = { x, y: y + (height * 5) / 24, width, height: (height * 14) / 24 };
      const around = await page.locator(".bossCard, .bossFigure, .bossChallengesHead > *").evaluateAll((all) => all.map((part) => part.getBoundingClientRect().toJSON() as Box));
      expect(around.filter((part) => isOver(part, inked))).toEqual([]);
    });

  for (const size of [OWNERS, LAPTOP])
    test(`words are read well over the light at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size, language: "uk" });
      await expect(page.locator(`${at("boss.raider")} > .decorPiece`)).toBeVisible();
      expect(await readBadly(page, ".bossPage :is(h3, h4, p, span, strong, b, button)", 20)).toEqual([]);
    });

  test("there is none of it on a phone", async ({ page }) => {
    await open(page, { size: PHONE });
    await expect(page.locator(".decor")).toHaveCount(0);
  });
});

test.describe("the tasks of the day and the week", () => {
  const SCREEN = ".dailyWindow";

  const today = (claimed: boolean): DailyTasksView => ({
    serverDay: "20261224",
    secondsUntilReset: 44_427,
    anyClaimable: false,
    tasks: DAILY_TASKS.map((task, index) => ({ ...task, progress: claimed ? 1 : 0, claimed, unlocked: claimed || index === 0, claimable: false }))
  });

  /** The window with both lists; `null`: the server has not said yet what there is to do today. */
  async function open(page: Page, visitor: Visitor, tasks: DailyTasksView | null = today(false)): Promise<void> {
    await playServer(page, visitor, () => [], { "/weekly/tasks": weeklyTasks({ mp_finish_20: { progress: 1 } }), ...(tasks === null ? {} : { "/daily/tasks": tasks }) });
    await openFrom(page, ".lobbyDailyButton", SCREEN);
    // The window has come in: before that its words are not there to be read.
    await expect(page.locator(".modalBackdrop")).toHaveCSS("opacity", "1");
    if (tasks !== null && visitor.size !== PHONE) await expect(page.locator(".dailyCard")).toHaveCount(7);
  }

  /** The coins are whole, inside the window, and behind no card and no word. */
  async function expectFree(page: Page, coins: Box): Promise<void> {
    expectInside({ region: (await page.locator(SCREEN).boundingBox())!, seen: [coins] });
    const content = [...(await page.locator(".dailyCard").evaluateAll((all) => all.map((card) => card.getBoundingClientRect().toJSON() as Box))), ...(await linesIn(page, SCREEN))];
    expect(content.length).toBeGreaterThan(20);
    expect(content.filter((part) => isOver(part, coins))).toEqual([]);
  }

  for (const [size, language] of [[OWNERS, "lv"], [OWNERS, "be"], [{ width: 1920, height: 1080 }, "fr"]] as const)
    test(`coins as wide as the window stand under both lists at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      await open(page, { size, language });
      await expect(objectOf(page, "dailyCoins")).toBeVisible();
      const { seen } = await seenIn(page, "dailyCoins");
      const edge = (await page.locator(SCREEN).boundingBox())!;
      expect(seen[0]!.width).toBeGreaterThan(edge.width * 0.85);
      await expectFree(page, seen[0]!);
      await expect(page.locator(at("dailyCoinsAside"))).toHaveCount(0);
      await expectBehind(page, SCREEN, ".tasksRest");
    });

  // French and Belarusian have the highest lists.
  for (const [size, language] of [[LAPTOP, "lv"], [LAPTOP, "be"], [SMALL, "fr"], [SMALL, "uk"], [{ width: 1536, height: 730 }, "de"], [{ width: 1101, height: 681 }, "be"]] as const)
    test(`where the lists leave less, the coins stand under the shorter one at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      await open(page, { size, language });
      await expect(objectOf(page, "dailyCoinsAside")).toBeVisible();
      await expectFree(page, (await seenIn(page, "dailyCoinsAside")).seen[0]!);
      await expect(page.locator(at("dailyCoins"))).toHaveCount(0);
      await expectBehind(page, SCREEN, ".tasksRest");
    });

  for (const [size, claimed] of [[OWNERS, false], [LAPTOP, false], [LAPTOP, true]] as const)
    test(`words are read well over the light at ${size.width}x${size.height}${claimed ? " with every reward collected" : ""}`, async ({ page }) => {
      await open(page, { size, language: "uk" }, today(claimed));
      await expect(page.locator(at("dailyTasks"))).toBeVisible();
      // What is collected or locked is dimmed, with the decor and without.
      expect(await readBadly(page, '.dailyWindow :is(h3, .dailyTasksNote, .dailyReset), .dailyCard[data-status="open"] :is(h3, span, button)', 8)).toEqual([]);
    });

  // The cards let through what is behind them, most of all in the standard look, and what is locked is dimmed besides.
  for (const size of [OWNERS, LAPTOP, SMALL])
    test(`the light takes nothing from the words on the cards at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size, language: "be" });
      await expect(page.locator(at("dailyTasks"))).toBeVisible();
      await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
      const words = page.locator(".dailyCard :is(h3, span, button)");
      const withLight = await readings(page, words);
      await takeAway(page, ".tasksRest");
      const without = await readings(page, words);
      expect(withLight.length).toBeGreaterThan(15);
      expect(withLight.filter(({ contrast }, nth) => contrast < without[nth]!.contrast - 0.1).map(({ words: line, contrast }) => `${line}: ${contrast}`)).toEqual([]);
    });

  test("there is none of it before the tasks are known, nor on a phone", async ({ page }) => {
    await open(page, { size: OWNERS }, null);
    await expect(page.locator(".decor")).toHaveCount(0);
    await page.goto("about:blank");
    await open(page, { size: PHONE });
    await expect(page.locator(".dailyCard").first()).toBeVisible();
    await expect(page.locator(".decor")).toHaveCount(0);
  });
});
