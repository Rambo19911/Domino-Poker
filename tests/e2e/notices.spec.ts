import type { social } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

import { playBoth } from "../../apps/web/test/review/randomGames";
import { asMember, person } from "../../apps/web/test/teams/answers";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, PLAYER, STATES } from "./cup-mocks";
import { LAPTOP, PHONE, type Size } from "./decor-parts";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { friendsOf, giveTeam } from "./lobby-parts";
import { pressUntil } from "./press-until";
import { NAMES, openRoomTable } from "./room-table";
import { SCREENS, type Screen } from "./screens";
import { mockSocial, type SocialMock } from "./social-mocks";
import { countdown, mockUpdate, openAt } from "./update-mocks";

// The short notice of what has just happened in the player's team, over whatever screen they are on: always in one place
// and of one size, in nobody's way, and after whatever has to be pressed there. The server is the test. What it says, and
// when it comes at all, is in apps/web/test/notices.

const SIZES = [LAPTOP, { width: 1920, height: 1080 }, PHONE, { width: 360, height: 640 }] as const;
const isPhone = ({ width }: Size): boolean => width < 768;

/** Opens the game at this address, for an account. */
const at = (address: string) => async (page: Page) => {
  await mockUpdate(page, { signedIn: true });
  await page.goto(address);
};

/** `shell`: what is there once the screen is. */
const PLACES: Readonly<Record<string, Screen & { readonly isForComputers?: true }>> = {
  ...SCREENS,
  "the lobby of the Weekly Challenge": {
    shell: ".cupYou",
    missing: !CUP_RUN && CUP_RUN_NOTE,
    open: async (page) => {
      await mockCup(page, STATES.registered);
      await page.goto("/#cup");
    }
  },
  "the rooms of Classic Domino": {
    shell: ".classicRooms",
    missing: !CLASSIC_RUN && CLASSIC_RUN_NOTE,
    open: async (page) => {
      await mockUpdate(page, { place: "classic-rooms", signedIn: true });
      await openAt(page, "classic-rooms");
    }
  },
  "a table of All Fives": {
    shell: ".classicHandTile",
    missing: !FIVES_RUN && FIVES_RUN_NOTE,
    open: async (page) => {
      await at("/#fives")(page);
      await page.getByRole("dialog", { name: "All Fives" }).getByRole("button", { name: "Play", exact: true }).click();
    }
  },
  "the Daily Pyramid": { shell: ".pyramidLayer", open: at("/#daily-pyramid") },
  "a table of the Daily Pyramid": {
    shell: ".pyrTile",
    open: async (page) => {
      await at("/#daily-pyramid")(page);
      await pressUntil(page.locator(".pyramidLayer").getByRole("button", { name: /^Easy/u }), page.locator(".pyrTile").first());
    }
  },
  "the Boss Arena": { shell: ".bossArena", open: at("/#boss-arena") },
  "the slots": {
    shell: ".slotsGameRoot canvas",
    isForComputers: true,
    open: async (page) => {
      await at("/")(page);
      await pressUntil(page.locator(".lobbySlotsButton"), page.locator(".slotsGameRoot canvas"));
    }
  }
};

const notice = (page: Page) => page.locator(".notice");
const standsAt = ({ width }: Size, y = 8) => ({ x: (width - 300) / 2, y, width: 300, height: 52 });

let seq = 0;
const joined = (): social.ServerMessage => ({
  type: "SOCIAL_TEAM_LINE",
  line: { seq: (seq += 1), at: Date.now(), kind: "joined", player: person("Ann") },
  notice: true,
  unread: { team: 1, teamRequests: 0 }
});

const letterOf = (name: string): social.ServerMessage => {
  const last = { at: Date.now(), mine: false, text: "Nobody else may read this" };
  return { type: "SOCIAL_LETTER", letter: { seq: (seq += 1), ...last }, thread: { id: `talk-${name}`, with: person(name), state: "asks", last, unread: 1, readSeq: 0 }, notice: true, unread: { letters: 0, requests: 1 } };
};

/** It is there until the test is done with it. */
const STAYS = ".notice { animation: none !important }";
/** It stands at the beginning of its time, which goes on by the test alone. */
const NO_TIME_GOES_BY = ".notice { animation-play-state: paused !important }";

/** A page of somebody who is in a team; whatever opens it comes after this. */
async function inTeam(page: Page, size: Size): Promise<SocialMock> {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "e2e"));
  await giveTeam(page, asMember().name);
  return mockSocial(page);
}

/** Something happens, in the team if nothing else is said, until the page tells it: before it knows whose it is, it tells nobody. */
const tellUntilSeen = (page: Page, { tell }: SocialMock, news: () => social.ServerMessage = joined): Promise<void> =>
  expect(async () => {
    tell(news());
    await expect(notice(page)).toBeVisible({ timeout: 1_500 });
  }).toPass();

interface Pressed {
  readonly buttons: number;
  /** Where a press has met something else than it would without the notice. */
  readonly missed: readonly string[];
}

/** Presses the middle of the notice, and each button that lies under it. The screen hears nothing of that, and stays as it is. */
async function pressUnder(page: Page): Promise<Pressed> {
  const places = await notice(page).evaluate((bar: HTMLElement) => {
    const { left, right, top, bottom } = bar.getBoundingClientRect();
    const whatIsAt = (x: number, y: number): Element => {
      const what = document.elementFromPoint(x, y)!;
      return what.closest("button, a, input") ?? what;
    };
    const buttons = new Map<Element, (readonly [number, number])[]>();
    bar.style.visibility = "hidden";
    const middle = [(left + right) / 2, (top + bottom) / 2] as const;
    const inTheMiddle = whatIsAt(...middle);
    for (let x = left + 1; x < right; x += 6)
      for (let y = top + 1; y < bottom; y += 6) {
        const what = whatIsAt(x, y);
        if (what.matches("button, a, input")) buttons.set(what, [...(buttons.get(what) ?? []), [x, y]]);
      }
    bar.style.visibility = "";
    const wanted = [inTheMiddle, ...buttons.keys()];
    const met: Element[] = [];
    const over = new AbortController();
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"])
      window.addEventListener(
        type,
        (event) => {
          event.stopImmediatePropagation();
          event.preventDefault();
          if (type === "click") met.push((event.target as Element).closest("button, a, input") ?? (event.target as Element));
        },
        { capture: true, signal: over.signal }
      );
    const nameOf = (what: Element | undefined): string => `${what?.className} ${what?.getAttribute("aria-label") ?? ""}`;
    Object.assign(window, {
      whatWasMet: () => {
        over.abort();
        return { buttons: buttons.size, missed: wanted.flatMap((what, nth) => (met[nth] === what ? [] : [`${nameOf(met[nth])} instead of ${nameOf(what)}`])) };
      }
    });
    return [middle, ...[...buttons.values()].map((all) => all[all.length >> 1]!)];
  });
  for (const place of places) await page.mouse.click(...place);
  return page.evaluate(() => (window as unknown as { whatWasMet: () => Pressed }).whatWasMet());
}

test.describe("over every screen it stands in one place, and a press goes through it", () => {
  for (const [name, { open, shell, missing, isForComputers }] of Object.entries(PLACES))
    test(name, async ({ page }) => {
      test.skip(Boolean(missing), missing || "");
      const social = await inTeam(page, LAPTOP);
      await open(page);
      await expect(page.locator(shell).first()).toBeVisible({ timeout: 40_000 });
      await page.addStyleTag({ content: STAYS });
      await tellUntilSeen(page, social);
      for (const size of SIZES.filter((each) => !(isForComputers && isPhone(each)))) {
        await page.setViewportSize(size);
        const where = `${size.width}x${size.height}`;
        await expect.poll(() => notice(page).boundingBox(), { message: where }).toEqual(standsAt(size));
        // Asked again: a phone's screen comes a moment after its size.
        await expect(async () => {
          const { buttons, missed } = await pressUnder(page);
          expect(missed, where).toEqual([]);
          if (isPhone(size)) expect(buttons, `${where}: the top of a phone has buttons`).toBeGreaterThan(0);
        }).toPass({ timeout: 10_000 });
      }
    });
});

test("a button that lies under it does its work", async ({ page }) => {
  const social = await inTeam(page, PHONE);
  await at("/")(page);
  await page.addStyleTag({ content: STAYS });
  await tellUntilSeen(page, social);
  await page.locator(".lobbyNewsButton").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(notice(page)).toBeVisible();
});

test("who has sent a letter stands there beside their face, and the longest name is cut, not the words", async ({ page }) => {
  const social = await inTeam(page, LAPTOP);
  await at("/")(page);
  await page.addStyleTag({ content: STAYS });
  await tellUntilSeen(page, social, () => letterOf("W".repeat(20)));
  await expect(notice(page)).toContainText("sent you a letter");
  await expect(page.locator("body")).not.toContainText("Nobody else");
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect.poll(() => notice(page).boundingBox()).toEqual(standsAt(size));
    const face = (await notice(page).locator("img").boundingBox())!;
    const words = (await notice(page).locator("p").boundingBox())!;
    const { x, width, y, height } = standsAt(size);
    expect([face.width, face.height]).toEqual([40, 40]);
    expect(words.x).toBeGreaterThan(face.x + face.width);
    expect(words.x + words.width).toBeLessThan(x + width);
    expect([words.y > y, words.y + words.height < y + height]).toEqual([true, true]);
  }
});

test("while an update is told it stands as far under its bar", async ({ page }) => {
  const social = await inTeam(page, LAPTOP);
  const world = await mockUpdate(page, { signedIn: true });
  world.status = countdown(world, Date.now(), 9 * 60_000);
  await openAt(page, "lobby");
  await expect(page.locator(".updateBar")).toBeVisible();
  await page.addStyleTag({ content: STAYS });
  await tellUntilSeen(page, social);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect(async () => {
      const { height } = (await page.locator(".updateBar").boundingBox())!;
      expect(height).toBeGreaterThan(20);
      expect(await notice(page).boundingBox()).toEqual(standsAt(size, Math.round(height) + 8));
    }).toPass({ timeout: 10_000 });
  }
});

/** How high it stands and how much of it is seen, at these moments of its time; and how long that is. */
const seenAt = (page: Page, moments: readonly number[]) =>
  notice(page).evaluate((bar, all) => {
    const [time] = bar.getAnimations();
    const seen = all.map((moment) => {
      time!.currentTime = moment;
      return [bar.getBoundingClientRect().y, Math.round(Number(getComputedStyle(bar).opacity) * 100) / 100];
    });
    // Were its end still there in the next frame, it would be taken away.
    time!.currentTime = 0;
    return { seen, end: time!.effect!.getComputedTiming().endTime };
  }, moments);
/** The time of the one that is there is over, and that of whatever was told meanwhile: each of them goes. */
async function endAll(page: Page): Promise<void> {
  while ((await notice(page).count()) > 0) {
    await notice(page).evaluate((bar) => {
      bar.classList.add("over");
      bar.getAnimations().forEach((time) => time.finish());
    });
    await expect(page.locator(".notice.over")).toHaveCount(0);
  }
}

test("it is there for a second and a half, and with less motion it does not move", async ({ page }) => {
  const social = await inTeam(page, LAPTOP);
  await at("/")(page);
  await page.addStyleTag({ content: NO_TIME_GOES_BY });
  const MOMENTS = [0, 150, 1_250, 1_375, 1_500];
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await tellUntilSeen(page, social);
  expect(await seenAt(page, MOMENTS)).toEqual({ seen: [[-2, 0], [8, 1], [8, 1], [8, 0.5], [8, 0]], end: 1_500 });

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await seenAt(page, MOMENTS)).toEqual({ seen: [[8, 0], [8, 1], [8, 1], [8, 0.5], [8, 0]], end: 1_500 });

  await endAll(page);
});

/** Whose table that of `openRoomTable` is. */
const ACCOUNT = { "/auth/me": { user: PLAYER, stats: null, rankBadge: null, balance: 500, language: "en" } };

for (const [where, size, tile] of [["computer", LAPTOP, ".humanTileButton"], ["phone", PHONE, ".mpmHandTile"]] as const)
  test(`who is in the middle of their turn loses nothing by it, on a ${where}`, async ({ page }) => {
    const social = await inTeam(page, size);
    const table = await openRoomTable(page, { done: 0, trick: [], first: 0, hand: [[6, 5], [5, 3], [4, 1], [2, 0], [3, 3], [6, 1], [0, 0]], turn: 0 }, [], ACCOUNT);
    await page.addStyleTag({ content: NO_TIME_GOES_BY });
    // One comes between the two halves of a press.
    const { x, y, width, height } = (await page.locator(tile).first().boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await tellUntilSeen(page, social);
    await page.mouse.up();
    const question = page.locator(".numberDialog");
    await expect(question.locator(":focus")).toHaveCount(1);
    await question.evaluate((asked) => Promise.all(asked.getAnimations().map(({ finished }) => finished)));

    // Another one comes while the player is asked for the tile's number: nothing moves, and the focus stays.
    await endAll(page);
    const parts = page.locator(`${tile}, .numberDialog button, .playerStats, .mpmBadge, .exitButton, .mpmLeaveButton`);
    const asTheyAre = () => parts.evaluateAll((all) => all.map((part) => [part.className, part === document.activeElement, JSON.stringify(part.getBoundingClientRect())].join(" ")));
    const before = await asTheyAre();
    await tellUntilSeen(page, social);
    expect(await asTheyAre()).toEqual(before);
    await question.getByRole("button", { name: "5" }).click();
    await expect.poll(() => table.moves).toEqual([{ tile: { side1: 6, side2: 5 }, declaredNumber: 5 }]);
  });

test("it is seen over the review of a game", async ({ page }) => {
  const social = await inTeam(page, LAPTOP);
  const { single, rounds } = playBoth(0);
  const table = await openRoomTable(page, { done: 6, trick: [[6, 6], [6, 2], [6, 3]], first: 1, hand: [[6, 5]], turn: 0 }, [], {
    ...ACCOUNT,
    "/store/owned": { owned: ["bot.sage.match-analyst"], season: null, seasonEndsAt: null, serverNow: Date.now() },
    "/review/r1": { matchId: "r1", rounds, seat: 0, names: NAMES, decisions: single.decisions, playedRounds: single.playedRounds }
  });
  table.show({ done: 7, trick: [], hand: [], ended: true });
  await page.locator(".summaryDialog .reviewButton").click({ timeout: 20_000 });
  await expect(page.locator(".reviewDialog")).toBeVisible();
  // All of it is red: whatever lay over it would leave another colour there.
  await page.addStyleTag({ content: `${STAYS} .notice { background: red !important } .notice > * { visibility: hidden }` });
  await tellUntilSeen(page, social);
  const { x, y, width, height } = standsAt(LAPTOP);
  const { channels } = await sharp(await page.screenshot({ clip: { x: x + 16, y: y + 4, width: width - 32, height: height - 8 } })).stats();
  const [red, green, blue] = channels;
  expect(red!.min).toBeGreaterThan(240);
  expect(Math.max(green!.max, blue!.max)).toBeLessThan(15);
});

/** It is ready, and its time has not begun. */
async function expectItWaits(page: Page): Promise<void> {
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toBeHidden();
  expect(await notice(page).evaluate((bar) => bar.getAnimations().length)).toBe(0);
}

test.describe("it waits", () => {
  // A window hides the call: on a computer Friends, which has it as its first row, on a phone any.
  for (const [where, size, windowButton] of [["computer", LAPTOP, friendsOf], ["phone", PHONE, (page: Page) => page.locator(".lobbySettingsButton")]] as const)
    test(`while a friend's call is seen, on a ${where}`, async ({ page }) => {
      const social = await inTeam(page, size);
      await at("/")(page);
      await page.addStyleTag({ content: NO_TIME_GOES_BY });
      await tellUntilSeen(page, social);
      social.tell({ type: "SOCIAL_CALL", player: person("Luna"), code: "ABCD2345", over: false });
      const call = page.locator(".callNotice");
      await expect(call).toBeVisible();
      await expectItWaits(page);

      const opened = page.getByRole("dialog");
      await windowButton(page).click();
      await expect(opened).toBeVisible();
      await expect(call).toBeHidden();
      await expect(notice(page), "what is not seen holds nothing back").toBeVisible();
      // A window hears the key a moment after it is drawn.
      await expect(async () => {
        await page.keyboard.press("Escape");
        await expect(opened).toHaveCount(0, { timeout: 1_000 });
      }).toPass();
      await expect(call).toBeVisible();
      await expectItWaits(page);

      await page.getByRole("button", { name: "Decline Luna" }).click();
      await expect(notice(page)).toBeVisible();
      await expect(call).toHaveCount(0);
    });

  test("while the page is on its way to a friend's table", async ({ page }) => {
    const social = await inTeam(page, LAPTOP);
    const world = await mockUpdate(page, { signedIn: true });
    await page.goto("/#join=ABCD2345");
    await page.addStyleTag({ content: NO_TIME_GOES_BY });
    await expect(page.locator(".mpLobby")).toBeVisible();
    const line = page.locator(".onTheWay");
    await expect(line).toBeVisible();
    await expect(async () => {
      social.tell(joined());
      await expect(notice(page)).toHaveCount(1, { timeout: 1_500 });
    }).toPass();
    await expect(line).toBeVisible();
    await expectItWaits(page);
    // A window says why there is no such table: the line under it is not seen any more.
    world.tell({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "gone" });
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(line).toBeHidden();
    await expect(notice(page)).toBeVisible();
  });
});
