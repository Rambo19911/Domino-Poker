import { expect, test, type Locator, type Page } from "@playwright/test";

import { PLACES, seenOf, type PlaceName } from "../../apps/web/lib/decor/places";
import { playedFrames } from "../../apps/web/test/cup/played";
import { viewOf, type ViewInput } from "../../apps/web/test/cup/views";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, mockLive, OPENS, START, STATES, WEDNESDAY, type CupSetup, type CupWorld, type StateName } from "./cup-mocks";
import { readings } from "./readable";

// The Weekly Cup in the lobby: the branch on the wheel and the cup's own layer.
// The cup's server is played by `cup-mocks.ts`; no request reaches a real one.

test.use({ timezoneId: "Europe/Riga", locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });
test.skip(!CUP_RUN, CUP_RUN_NOTE);

interface Size {
  readonly width: number;
  readonly height: number;
}

const DESKTOP: Size = { width: 1280, height: 720 };
const PHONE: Size = { width: 390, height: 844 };
/** The sizes every state is opened at. */
const SIZES: readonly Size[] = [DESKTOP, { width: 1920, height: 1080 }, { width: 820, height: 1180 }, PHONE, { width: 320, height: 568 }];
/** More sizes for the lobby itself: every layout the branch has, and the edges between them. */
const LOBBY_SIZES: readonly Size[] = [
  ...SIZES,
  { width: 2560, height: 1440 },
  { width: 1080, height: 800 },
  { width: 1079, height: 800 },
  { width: 1000, height: 756 },
  { width: 900, height: 700 },
  { width: 899, height: 700 },
  { width: 875, height: 700 },
  { width: 850, height: 700 },
  { width: 821, height: 681 },
  { width: 1280, height: 560 },
  { width: 820, height: 560 },
  { width: 320, height: 560 }
];

/** What the status bar says in each state, and the one thing it offers. */
const BAR: Record<StateName, { readonly title: string; readonly action: string | null }> = {
  guest: { title: "Join this week's challenge", action: "Log in to register" },
  notRegistered: { title: "You're not in this week's challenge yet", action: "Register for 20,000" },
  noCoins: { title: "Not enough coins. Missing: 15,000", action: "Open the store" },
  registered: { title: "You're registered", action: "Withdraw" },
  checkInOpen: { title: "Check-in is open: confirm you're here", action: "I'm here" },
  checkedIn: { title: "You're checked in", action: null },
  playing: { title: "Your match is on", action: null },
  eliminated: { title: "You're out of this week's challenge", action: null },
  finalist: { title: "You finished 2nd in the final", action: null },
  noShow: { title: "You didn't check in", action: null },
  watching: { title: "Registration is closed", action: null },
  finished: { title: "This week's challenge is over", action: null },
  cancelled: { title: "This week's challenge was cancelled", action: null },
  afterFinal: { title: "You're not in this week's challenge yet", action: "Register for 20,000" },
  afterCancelled: { title: "You're not in this week's challenge yet", action: "Register for 20,000" }
};

/** What the bar keeps on a phone beside the picture, the clock, the table and the button: a short word, or none. */
const SHORT: Record<StateName, string | null> = {
  guest: null,
  notRegistered: null,
  noCoins: "Missing 15,000",
  registered: null,
  checkInOpen: null,
  checkedIn: "Checked in",
  playing: null,
  eliminated: "Out",
  finalist: "2nd place",
  noShow: "Not checked in",
  watching: "Registration closed",
  finished: "Finished",
  cancelled: "Cancelled",
  afterFinal: null,
  afterCancelled: null
};

const label = (size: Size): string => `${size.width}x${size.height}`;
const branch = (page: Page) => page.locator("[data-cup-branch]:visible");
const arena = (page: Page) => page.locator(".cupArena");
const barTitle = (page: Page) => page.locator(".cupYouWords b");

async function openLobby(page: Page, setup: CupSetup, size: Size = DESKTOP): Promise<CupWorld> {
  await page.setViewportSize(size);
  const world = await mockCup(page, setup);
  await page.goto("/");
  if (setup.view !== null) {
    await expect(branch(page)).toBeVisible();
  }
  return world;
}

async function openArena(page: Page, setup: CupSetup, size: Size = DESKTOP): Promise<CupWorld> {
  const world = await openLobby(page, setup, size);
  await branch(page).click();
  await expect(arena(page)).toBeVisible();
  await expect(page.locator(".cupYou")).toBeVisible();
  return world;
}

/** Escape for an open dialog, once it listens: it takes the focus as it starts to, a moment after it is drawn. */
async function escape(page: Page, dialog: Locator): Promise<void> {
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
}

interface Box {
  readonly name: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The boxes, in the window, of everything the selectors match that is drawn. */
function boxesOf(page: Page, selectors: readonly string[]): Promise<Box[]> {
  return page.evaluate((list) => {
    const boxes: Box[] = [];
    for (const selector of list) {
      for (const element of document.querySelectorAll(selector)) {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || getComputedStyle(element).visibility === "hidden") continue;
        boxes.push({ name: selector, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
      }
    }
    return boxes;
  }, selectors);
}

const overlap = (a: Box, b: Box): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

function expectApart(ours: readonly Box[], theirs: readonly Box[]): void {
  for (const a of ours) {
    for (const b of theirs) {
      expect(overlap(a, b), `${a.name} ${JSON.stringify(a)} overlaps ${b.name} ${JSON.stringify(b)}`).toBe(false);
    }
  }
}

/** The lobby's own furniture the cup must keep clear of. */
const LOBBY_FURNITURE = [
  ".lobbyTopBar > *",
  ".lobbyProfile",
  ".lobbyAbout",
  ".installBanner",
  ".playButton",
  ".roundArcStep",
  ".compactRoundSelector",
  ".compactPlayButton",
  ".compactMultiplayerButton"
];

test.describe("a server without the cup, and a client told the cup is on", () => {
  test("the lobby has nothing of the cup, and the cup's address opens nothing", async ({ page }) => {
    await openLobby(page, { view: null, signedIn: true });
    await expect(page.locator(".modeWheel")).toBeVisible();
    await expect(page.locator("[data-cup-branch], .cupBranchArt, .cupArena")).toHaveCount(0);
    await expect(page.locator(".lobbyShell")).not.toHaveAttribute("data-cup-open", /.*/u);
    // Without a branch the compact panel is as it always was: the logo is its own child, not wrapped.
    // Classic Domino, when the client has it, has a branch of its own there.
    await expect(page.locator(".cupCompactHub")).toHaveCount(CLASSIC_RUN ? 1 : 0);
    await expect(page.locator(".compactLobbyPanel > img.compactLobbyLogo")).toHaveCount(CLASSIC_RUN ? 0 : 1);

    await page.goto("/#cup");
    await expect(page.locator(".modeWheel")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe("");
    await expect(arena(page)).toHaveCount(0);
    await expect(page.locator(".lobbyContent")).not.toHaveAttribute("inert", /.*/u);
  });
});

test.describe("the branch on the wheel", () => {
  for (const size of LOBBY_SIZES) {
    for (const who of ["guest", "registered"] as const) {
      test(`stands clear of the lobby at ${label(size)} for ${who}`, async ({ page }) => {
        await openLobby(page, STATES[who], size);
        // The install banner, as a browser that offers installing shows it.
        await page.evaluate(() => window.dispatchEvent(new Event("domino:installprompt")));
        await expect(page.locator(".installBanner")).toBeVisible();

        await expect(branch(page)).toHaveCount(1);
        await branch(page).scrollIntoViewIfNeeded();
        const ours = await boxesOf(page, ["[data-cup-branch]", "[data-cup-branch] .cupBranchText"]);
        expect(ours.length).toBeGreaterThanOrEqual(2);
        for (const box of ours) {
          expect(box.left, `${box.name} is cut at the left`).toBeGreaterThanOrEqual(0);
          expect(box.right, `${box.name} is cut at the right`).toBeLessThanOrEqual(size.width);
        }
        expectApart(ours, await boxesOf(page, LOBBY_FURNITURE));
        expect(await page.evaluate(() => document.documentElement.scrollWidth), "the page scrolls sideways").toBeLessThanOrEqual(size.width);

        const target = await branch(page).boundingBox();
        expect(Math.min(target?.width ?? 0, target?.height ?? 0)).toBeGreaterThanOrEqual(44);
      });
    }
  }

  test("shows only the time over its emblem, says the rest, and counts by itself", async ({ page }) => {
    await openLobby(page, STATES.guest);
    await expect(branch(page)).toHaveAccessibleName("Weekly Challenge. Starts Saturday 19 December at 10:00");
    // The emblem says what the branch is; the plate carries the countdown and nothing else.
    await expect(branch(page)).toHaveText(/^2d (1\d|20):\d\d:\d\d$/u);
    const value = branch(page).locator(".cupBranchValue");
    await expect(value).toHaveText(/^2d (1\d|20):\d\d:\d\d$/u);
    const before = await value.textContent();
    await page.clock.runFor(2_000);
    await expect(value).not.toHaveText(before ?? "");
  });

  test("pulses while check-in is open for the account", async ({ page }) => {
    await openLobby(page, STATES.checkInOpen);
    await expect(branch(page)).toHaveAccessibleName("Weekly Challenge. Check-in is open");
    await expect(branch(page).locator(".cupLiveDot")).toBeVisible();
  });

  test("asks for the cup again while the lobby is shown", async ({ page }) => {
    const world = await openLobby(page, STATES.guest);
    const asked = world.asked;
    await page.clock.runFor(31_000);
    await expect.poll(() => world.asked).toBeGreaterThan(asked);
  });
});

test.describe("the cup's layer", () => {
  for (const size of SIZES) {
    for (const state of Object.keys(STATES) as StateName[]) {
      test(`${state} at ${label(size)}`, async ({ page }) => {
        await openArena(page, STATES[state], size);
        const expected = BAR[state];
        await expect(barTitle(page)).toHaveText(expected.title);
        const actions = page.locator(".cupYou .cupAction");
        if (expected.action === null) {
          await expect(actions).toHaveCount(0);
        } else {
          await expect(actions).toHaveCount(1);
          await expect(actions).toHaveText(expected.action);
          const box = await actions.boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
          expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width);
        }

        // Nothing scrolls sideways: not the page, not the layer.
        const sideways = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll(".cupPanel, .cupHead, .cupBody, .cupPane, .cupYou, .cupCol")]
            .filter((element) => element.scrollWidth > element.clientWidth + 1)
            .map((element) => element.className || "html")
        );
        expect(sideways).toEqual([]);

        // The header keeps clear of the lobby's top bar and of the dock.
        const header = await boxesOf(page, [".cupHead h2", ".cupWeek", ".cupChip", ".cupTabs .uiTab", ".cupYou > *"]);
        expectApart(header, await boxesOf(page, [".lobbyTopBar > *", ".cupDock"]));
        const dock = await page.locator(".cupDock").boundingBox();
        expect(Math.min(dock?.width ?? 0, dock?.height ?? 0)).toBeGreaterThanOrEqual(44);

        // The page behind does not scroll; the layer does.
        await page.mouse.move(size.width / 2, size.height - 80);
        await page.mouse.wheel(0, 600);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      });
    }
  }

  for (const size of [PHONE, { width: 360, height: 740 }]) {
    for (const state of Object.keys(STATES) as StateName[]) {
      test(`on a ${label(size)} phone the bar is one row without the words: ${state}`, async ({ page }) => {
        await openArena(page, STATES[state], size);
        // The words are still there to be read out, and drawn nowhere.
        await expect(page.locator(".cupYou [role=status] b")).not.toBeEmpty();
        const words = await page.locator(".cupYouWords").boundingBox();
        expect(Math.max(words?.width ?? 0, words?.height ?? 0)).toBeLessThanOrEqual(1);

        const short = page.locator(".cupYouShort");
        const expected = SHORT[state];
        if (expected === null) await expect(short).toHaveCount(0);
        else await expect(short).toHaveText(expected);

        // The picture, the word, the clock, the table and the button share one row.
        const row = await boxesOf(page, [".cupYou > .cupAvatar", ".cupYouShort", ".cupYouTimer", ".cupYouFact", ".cupYou > .cupAction"]);
        expect(row.length).toBeGreaterThan(0);
        const top = Math.max(...row.map((box) => box.top));
        const bottom = Math.min(...row.map((box) => box.bottom));
        expect(top, JSON.stringify(row)).toBeLessThan(bottom);
        const bar = await page.locator(".cupYou").boundingBox();
        expect(bar?.height ?? 0).toBeLessThanOrEqual(72);
      });
    }
  }

  test("a desktop keeps the bar's words and draws no short word", async ({ page }) => {
    await openArena(page, STATES.checkedIn, DESKTOP);
    await expect(barTitle(page)).toBeVisible();
    await expect(page.locator(".cupYouWords span")).toBeVisible();
    await expect(page.locator(".cupYouShort")).toBeHidden();
  });

  test("on a phone a problem with a command still shows in full", async ({ page }) => {
    const world = await openArena(page, STATES.checkInOpen, PHONE);
    world.onCommand = () => ({ refuse: "CUP_CHECK_IN_CLOSED" });
    await page.locator(".cupYou .cupAction").click();
    const alert = page.locator(".cupYou").getByRole("alert");
    await expect(alert).toHaveText("Check-in has closed: the challenge has started.");
    expect((await alert.boundingBox())?.width ?? 0).toBeGreaterThan(200);
  });

  test("a playing account sees its table and gets no button", async ({ page }) => {
    await openArena(page, STATES.playing);
    await expect(page.locator(".cupYouFact")).toHaveText("Table5");
    await expect(page.locator(".cupYou button")).toHaveCount(0);
    await expect(page.locator(".cupYouWords span")).toContainText("Heats, table 5.");
  });

  test("a cancelled cup says so, shows no prizes and no path, and tells the account its fee comes back", async ({ page }) => {
    await openArena(page, STATES.cancelled);
    await expect(page.locator(".cupChip")).toHaveText("Cancelled");
    await expect(page.locator(".cupYouWords span")).toHaveText("Your entry fee of 20,000 comes back to your wallet within seconds.");
    await expect(page.locator(".cupPool, .cupPath")).toHaveCount(0);
    await expect(page.locator(".cupPhase")).toContainText("A challenge is played only when enough players check in. Minimum: 9.");
  });

  test("all week the last cup is told: its final with names and prizes, and the account's own place", async ({ page }) => {
    await openArena(page, STATES.afterFinal);
    const last = page.getByRole("region", { name: /Last challenge/u });
    await expect(last).toContainText("Week 50");
    await expect(last.locator(".cupPlaces .cupPlaceName")).toHaveText(["domino_wolf", "Ilze", "Marta", "kauls77"]);
    await expect(last.locator(".cupPlaces dd:last-child")).toHaveText(["280,000", "140,000", "84,000", "56,000"]);
    await expect(last.locator(".cupPlaces [data-mine]")).toContainText("Marta");
    await expect(last).toContainText("Your place");
    await expect(last).toContainText("Your prize");
    // The next cup is the one the layer is about: its own pool, and registration open.
    await expect(page.locator(".cupChip")).toHaveText("Registration open");
    await expect(page.locator(".cupPool")).toHaveText("640,000");
  });

  test("a last cup that was cancelled says why and that the fee came back", async ({ page }) => {
    await openArena(page, STATES.afterCancelled);
    const last = page.getByRole("region", { name: /Last challenge/u });
    await expect(last).toContainText("The challenge was cancelled");
    await expect(last).toContainText("Minimum: 9.");
    await expect(last).toContainText("Your entry fee of 20,000 came back to your wallet.");
    await expect(last.locator(".cupPlaces")).toHaveCount(0);
  });

  for (const size of [PHONE, { width: 320, height: 568 }, { width: 1000, height: 756 }]) {
    test(`at ${size.width} px a long name in the last final is cut, never pushing the prizes out`, async ({ page }) => {
      const world = await mockCup(page, STATES.afterFinal);
      const view = STATES.afterFinal.view;
      world.view = {
        ...view,
        last: { ...view.last, places: view.last.places.map((row) => (row.place === 1 ? { ...row, name: "W".repeat(40) } : row)) }
      };
      await page.setViewportSize(size);
      await page.goto("/#cup");
      const places = page.locator(".cupPlaces");
      await expect(places).toBeVisible();
      await places.scrollIntoViewIfNeeded();
      const box = await places.boundingBox();
      for (const prize of await places.locator("dd:last-child").all()) {
        const cell = await prize.boundingBox();
        expect((cell?.x ?? 0) + (cell?.width ?? 0)).toBeLessThanOrEqual((box?.x ?? 0) + (box?.width ?? 0) + 0.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }

  for (const [name, state, size] of [
    ["a column as wide as the window", "afterFinal", { width: 1000, height: 756 }],
    ["the room the cancelled cup's path left", "cancelled", { width: 1280, height: 720 }]
  ] as const) {
    test(`in ${name} the last final keeps every name near its prize`, async ({ page }) => {
      await openArena(page, STATES[state], size);
      const places = page.locator(".cupPlaces");
      await places.scrollIntoViewIfNeeded();
      const box = await places.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(250);
      expect(box?.width ?? Infinity).toBeLessThanOrEqual(520);
      // The facts under the places end at the same edge as the prizes.
      const facts = await page.locator(".cupLastFacts").boundingBox();
      expect(facts?.width).toBe(box?.width);
    });
  }

  test("the last cup draws nothing until a cup has been settled", async ({ page }) => {
    await openArena(page, STATES.notRegistered);
    await expect(page.locator(".cupKnow")).toBeVisible();
    await expect(page.locator(".cupLast")).toHaveCount(0);
  });

  test("the overview shows the pool the server reports, the split and the path", async ({ page }) => {
    await openArena(page, STATES.notRegistered);
    await expect(page.locator(".cupPool")).toHaveText("640,000");
    await expect(page.locator(".cupPay dd:last-child")).toHaveText(["320,000", "160,000", "96,000", "64,000"]);
    await expect(page.locator(".cupPathName")).toHaveText(["Heats", "Semifinals", "Final"]);
    await expect(page.locator(".cupWhen")).toContainText("Saturday 19 December at 10:00");
  });

  test("rules are a page of their own, reached by the keyboard", async ({ page }) => {
    await openArena(page, STATES.registered);
    const overview = page.getByRole("tab", { name: "Overview" });
    const rules = page.getByRole("tab", { name: "Rules" });
    await expect(overview).toBeFocused();
    await expect(overview).toHaveAttribute("aria-selected", "true");
    // The tabs of the cup that is played lie between; Rules is the last one.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Tables" })).toBeFocused();
    await page.keyboard.press("End");
    await expect(rules).toBeFocused();
    await expect(rules).toHaveAttribute("aria-selected", "true");
    const panel = page.getByRole("tabpanel", { name: "Rules" });
    await expect(panel).toContainText("Time for a move: 30 secs, with no reserve.");
    await expect(panel).toContainText("Watching needs an account.");
    await expect(panel).toContainText("The result stays on your screen for 15 secs with a countdown.");
    await page.keyboard.press("Home");
    await expect(overview).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Overview" })).toBeVisible();
  });

  test("a countdown redraws only itself", async ({ page }) => {
    await openArena(page, STATES.registered);
    // The header says the link is being made until it is: that is not the countdown's.
    await expect(page.locator(".cupLink")).toHaveCount(0);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { cupSeen: string[] }).cupSeen = seen;
      new MutationObserver((records) => {
        for (const record of records) {
          const element = record.target instanceof Element ? record.target : record.target.parentElement;
          seen.push(element?.closest('[role="timer"]') ? "timer" : `${element?.tagName}.${element?.className}`);
        }
      }).observe(document.querySelector(".cupArena") as Element, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await page.clock.runFor(3_000);
    const seen = await page.evaluate(() => (window as unknown as { cupSeen: string[] }).cupSeen);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((where) => where !== "timer")).toEqual([]);
  });
});

test.describe("what stands behind the overview", () => {
  const OWNERS: Size = { width: 1920, height: 910 };
  const LAPTOP: Size = { width: 1366, height: 768 };
  const WORDS = { path: ".cupCol:nth-child(2)", know: ".cupCol:nth-child(3)" } as const;
  const decor = (page: Page, place: PlaceName) => page.locator(`.decor[data-place="${place}"]`);
  const objectOf = (page: Page, place: PlaceName) => decor(page, place).locator('> [data-kind="object"]');

  /** The overview of a cup with so many players, as the account that plays in it sees it. Nine to sixteen make two stages, 256 make four. */
  async function openOverview(page: Page, size: Size, entries: number, language = "en", state: StateName = "registered"): Promise<void> {
    await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
    await openArena(page, { ...STATES[state], view: { ...STATES[state].view, entries } }, size);
  }

  /** The lines of words in a column, each as wide as its words are. */
  const linesIn = (page: Page, column: string): Promise<Box[]> =>
    page.locator(column).evaluate((root) => {
      const lines: Box[] = [];
      const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        const range = document.createRange();
        range.selectNode(words.currentNode);
        for (const { left, top, right, bottom, width } of range.getClientRects()) if (width > 0) lines.push({ name: words.currentNode.textContent!, left, top, right, bottom });
      }
      return lines;
    });

  /** What is seen of a place's pictures and lines, on the screen. */
  async function seenIn(page: Page, place: PlaceName): Promise<Box[]> {
    const { pieces } = PLACES[place];
    const drawn = decor(page, place).locator("> .decorPiece");
    await expect(drawn).toHaveCount(pieces.length);
    const boxes = await drawn.evaluateAll((all) => all.map((piece) => piece.getBoundingClientRect().toJSON() as DOMRect));
    return pieces.flatMap((piece, index) => {
      if (piece.kind !== "object" && piece.kind !== "line") return [];
      const { x, y, width, height } = seenOf(piece, boxes[index]!);
      return [{ name: piece.kind, left: x, top: y, right: x + width, bottom: y + height }];
    });
  }

  function expectInside(seen: readonly Box[], column: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): void {
    for (const box of seen) {
      expect(box.left).toBeGreaterThanOrEqual(column.x);
      expect(box.top).toBeGreaterThanOrEqual(column.y);
      expect(box.right).toBeLessThanOrEqual(column.x + column.width);
      expect(box.bottom).toBeLessThanOrEqual(column.y + column.height);
    }
  }

  // The words above the cup end lowest in French; in Polish and Belarusian on a laptop.
  for (const [size, language] of [[OWNERS, "en"], [OWNERS, "uk"], [LAPTOP, "pl"], [{ width: 1536, height: 730 }, "be"], [DESKTOP, "fr"]] as const)
    test(`with two stages the whole cup stands under the last line at ${label(size)} (${language})`, async ({ page }) => {
      await openOverview(page, size, 1, language);
      await expect(page.locator(".cupPath li")).toHaveCount(2);
      await expect(objectOf(page, "cupPodium")).toHaveCSS("opacity", "0.91");
      const cup = await seenIn(page, "cupPodium");
      expect(cup).toHaveLength(1);
      expectInside(cup, (await page.locator(WORDS.path).boundingBox())!);
      expectApart(cup, await linesIn(page, WORDS.path));
      // No shadow of it behind the words besides.
      await expect(objectOf(page, "cupPath")).toHaveCSS("opacity", "0");
    });

  for (const size of [OWNERS, LAPTOP, DESKTOP])
    test(`from three stages on the cup is a shadow behind them at ${label(size)}`, async ({ page }) => {
      for (const [entries, stages] of [[22, 3], [256, 4]] as const) {
        await openOverview(page, size, entries);
        await expect(page.locator(".cupPath li")).toHaveCount(stages);
        await expect(objectOf(page, "cupPath")).toHaveCSS("opacity", "0.2");
        await expect(decor(page, "cupPodium")).toHaveCount(0);
        expectInside(await seenIn(page, "cupPath"), (await page.locator(WORDS.path).boundingBox())!);
        await page.goto("about:blank");
      }
    });

  for (const size of [OWNERS, LAPTOP, DESKTOP])
    for (const entries of [1, 256])
      test(`moves nothing and takes no click at ${label(size)} for ${entries} registered`, async ({ page }) => {
        await openOverview(page, size, entries);
        await expect(decor(page, "cupPath")).toBeVisible();
        for (const button of await page.locator(".cupArena button:enabled:visible").all()) await button.click({ trial: true });
        const content = (): Promise<string[]> =>
          page.locator(".cupArena :is(button, h2, h3, p, b, li, dt, dd, .cupCol, .cupSep, .cupClock)").evaluateAll((all) =>
            all.map((element) => `${element.className} ${JSON.stringify(element.getBoundingClientRect())} ${element.scrollWidth} ${element.scrollHeight}`)
          );
        const withDecor = await content();
        await page.locator(".decor, .cupCorners, .cupRest").evaluateAll((all) => all.forEach((element) => element.remove()));
        expect(await content()).toEqual(withDecor);
      });

  // Without a cup before this one the column has room for the fan; the last cup takes most of it.
  for (const [size, state, language] of [[OWNERS, "notRegistered", "et"], [OWNERS, "registered", "lv"], [LAPTOP, "notRegistered", "fr"], [DESKTOP, "notRegistered", "be"]] as const)
    test(`the fan stands under what is good to know at ${label(size)}: ${state} (${language})`, async ({ page }) => {
      await openOverview(page, size, 1, language, state);
      await expect(objectOf(page, "cupKnow")).toBeVisible();
      const fan = await seenIn(page, "cupKnow");
      expect(fan).toHaveLength(2);
      expectInside(fan, (await page.locator(WORDS.know).boundingBox())!);
      expectApart(fan, await linesIn(page, WORDS.know));
    });

  test("where the words leave no room, there is no fan", async ({ page }) => {
    await openOverview(page, DESKTOP, 1);
    await expect(objectOf(page, "cupPodium")).toBeVisible();
    await expect(decor(page, "cupKnow")).toBeHidden();
  });

  // Bubbles has the least contrast of all looks.
  for (const [size, entries] of [[OWNERS, 1], [OWNERS, 256], [LAPTOP, 22], [LAPTOP, 256], [DESKTOP, 256]] as const)
    test(`the path is read well over it at ${label(size)} for ${entries} registered`, async ({ page }) => {
      await openOverview(page, size, entries, "lv");
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "bubbles"));
      await expect(decor(page, "cupPath")).toBeVisible();
      // The layer has come in: before that its words are not there to be read.
      await expect(page.locator(".cupHead")).toHaveCSS("opacity", "1");
      await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
      const words = await readings(page, page.locator(`:is(${WORDS.path}, ${WORDS.know}) :is(h3, h3 small, p, b, span, dt, dd, .cupKnow div)`));
      expect(words.length).toBeGreaterThan(15);
      for (const { words: line, contrast } of words) expect.soft(contrast, line).toBeGreaterThanOrEqual(4.5);
    });

  test("a cancelled cup has none of it, nor has a phone", async ({ page }) => {
    await openArena(page, STATES.cancelled, OWNERS);
    await expect(page.locator(".cupKnow")).toBeVisible();
    await expect(page.locator(".decor, .cupCorners:visible")).toHaveCount(0);
    await page.goto("about:blank");
    await openArena(page, STATES.registered, PHONE);
    await expect(page.locator(".cupKnow")).toBeVisible();
    await expect(page.locator(".decor, .cupCorners:visible")).toHaveCount(0);
  });
});

test.describe("opening and closing", () => {
  test("the layer takes the focus and the lobby behind is out of reach", async ({ page }) => {
    await openArena(page, STATES.registered);
    await expect(page.getByRole("tab", { name: "Overview" })).toBeFocused();
    await expect(page.locator(".lobbyContent")).toHaveAttribute("inert", "");
    await expect(page.locator(".lobbyAbout")).toHaveAttribute("inert", "");
    await expect(page.locator(".installBanner")).toHaveCount(0);
    await expect(page).toHaveURL(/#cup$/u);

    // Tab never leaves for the lobby's wheel.
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(() => {
        const active = document.activeElement;
        return active === null || active === document.body ? "page" : active.closest(".lobbyContent, .lobbyAbout") ? "lobby" : "ok";
      });
      expect(where).not.toBe("lobby");
    }
  });

  test("a focus ring is drawn for the keyboard and not for the mouse", async ({ page }) => {
    const ringed = (): boolean => document.activeElement?.matches(":focus-visible") ?? false;
    await openLobby(page, STATES.registered);

    await branch(page).click();
    await expect(page.getByRole("tab", { name: "Overview" })).toBeFocused();
    expect(await page.evaluate(ringed), "opened by the mouse").toBe(false);
    await page.locator(".cupDock").click();
    await expect(branch(page)).toBeFocused();
    expect(await page.evaluate(ringed), "closed by the mouse").toBe(false);

    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab", { name: "Overview" })).toBeFocused();
    expect(await page.evaluate(ringed), "opened by the keyboard").toBe(true);
    await page.keyboard.press("Escape");
    await expect(branch(page)).toBeFocused();
    expect(await page.evaluate(ringed), "closed by the keyboard").toBe(true);
  });

  for (const [how, close] of [
    ["Escape", (page: Page) => page.keyboard.press("Escape")],
    ["the docked wheel", (page: Page) => page.getByRole("button", { name: "Back to the lobby" }).click()],
    ["the browser's Back", (page: Page) => page.goBack()]
  ] as const) {
    test(`${how} closes it and the focus goes back to the branch`, async ({ page }) => {
      await openArena(page, STATES.registered);
      await close(page);
      await expect(arena(page)).toHaveCount(0);
      await expect(page).not.toHaveURL(/#cup/u);
      await expect(page.locator(".lobbyContent")).not.toHaveAttribute("inert", /.*/u);
      await expect(page.locator(".modeWheel")).toBeVisible();
      await expect(branch(page)).toBeFocused();
      // Back did not leave the game: the lobby is still the page.
      await expect(page.locator(".lobbyShell")).toBeVisible();
    });
  }

  test("closing by the wheel leaves nothing for Back to reopen", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await mockCup(page, STATES.registered);
    await page.goto("/");
    await branch(page).click();
    await page.getByRole("button", { name: "Back to the lobby" }).click();
    await expect(arena(page)).toHaveCount(0);
    await page.goForward();
    // Forward reopens it, as a browser's history should; Back closes it again.
    await expect(arena(page)).toBeVisible();
    await page.goBack();
    await expect(arena(page)).toHaveCount(0);
  });

  test("on a phone the layer fills the window and the wheel docks top right", async ({ page }) => {
    await openArena(page, STATES.registered, PHONE);
    const panel = await page.locator(".cupPanel").boundingBox();
    expect(panel).toEqual({ x: 0, y: 0, width: PHONE.width, height: PHONE.height });
    await expect(page.locator(".lobbyTopBar")).toBeHidden();
    const dock = await page.locator(".cupDock").boundingBox();
    expect((dock?.x ?? 0) + (dock?.width ?? 0)).toBeGreaterThan(PHONE.width - 20);
    await page.getByRole("button", { name: "Back to the lobby" }).click();
    await expect(arena(page)).toHaveCount(0);
    await expect(page.locator(".lobbyTopBar")).toBeVisible();
    await expect(branch(page)).toBeFocused();
  });

  test("opened by its address, it waits for the cup and then shows it", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const world = await mockCup(page, STATES.registered);
    world.viewDelayMs = 1_200;
    await page.goto("/#cup");
    await expect(page.locator(".cupSkeleton")).toBeVisible();
    await expect(page.locator(".cupSkeleton")).toHaveAttribute("aria-busy", "true");
    await expect(barTitle(page)).toHaveText("You're registered");
    await expect(page.locator(".cupSkeleton")).toHaveCount(0);
    // There was no entry of its own to go back over: closing stays in the game.
    await page.keyboard.press("Escape");
    await expect(arena(page)).toHaveCount(0);
    await expect(page.locator(".lobbyShell")).toBeVisible();
    await expect(page).not.toHaveURL(/#cup/u);
  });

  test("a cup that cannot be loaded says so and can be asked for again", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const world = await mockCup(page, STATES.registered);
    world.down = "server";
    await page.goto("/#cup");
    const failed = page.locator(".cupLoadFailed");
    await expect(failed).toContainText("The challenge couldn't be loaded");
    await expect(failed).toContainText("The server didn't answer. Try again in a moment.");
    world.down = null;
    await failed.getByRole("button", { name: "Retry" }).click();
    await expect(barTitle(page)).toHaveText("You're registered");
  });

  test("when the server stops answering, the cup stays, marked as possibly out of date", async ({ page }) => {
    const world = await openArena(page, STATES.registered);
    world.down = "offline";
    await page.clock.runFor(31_000);
    const stale = page.locator(".cupStale");
    await expect(stale).toContainText("No connection. What you see may be out of date.");
    await expect(barTitle(page)).toHaveText("You're registered");
    await expect(page.locator(".cupPool")).toHaveText("640,000");
    world.down = null;
    await stale.getByRole("button", { name: "Retry" }).click();
    await expect(stale).toHaveCount(0);
  });
});

test.describe("commands", () => {
  test("registering asks first, and only the paying button sends it, once", async ({ page }) => {
    const world = await openArena(page, STATES.notRegistered);
    world.commandDelayMs = 700;
    world.onCommand = () => ({ view: { entry: "registered", balance: 30_000, entries: 23 } });

    await page.getByRole("button", { name: "Register for 20,000" }).click();
    const dialog = page.getByRole("dialog", { name: "Register for the Weekly Challenge" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Entry fee");
    await expect(dialog.locator(".cupConfirmSums dd")).toHaveText(["20,000", "30,000"]);
    await expect(dialog).toContainText("Withdraw before check-in opens (Saturday 09:45) and the fee comes back in full.");
    await expect(dialog).toContainText("Check-in is open from 09:45 to 10:00. If you don't confirm you're here in that time, you lose the fee");
    expect(world.commands).toEqual([]);

    // Escape and Cancel close the question, not the layer, and send nothing.
    await escape(page, dialog);
    await expect(dialog).toHaveCount(0);
    await expect(arena(page)).toBeVisible();
    await page.getByRole("button", { name: "Register for 20,000" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    expect(world.commands).toEqual([]);

    await page.getByRole("button", { name: "Register for 20,000" }).click();
    const pay = dialog.getByRole("button", { name: "Register and pay 20,000" });
    await pay.click();
    await expect(pay).toBeDisabled();
    await expect(pay).toHaveAttribute("aria-busy", "true");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await pay.click({ force: true }).catch(() => undefined);

    await expect(barTitle(page)).toHaveText("You're registered");
    await expect(dialog).toHaveCount(0);
    expect(world.commands).toHaveLength(1);
    expect(world.commands[0]?.command).toBe("register");
    expect(String(world.commands[0]?.cupId)).toMatch(/^cup-\d{4}-W\d{2}$/u);
    // The fee is gone from the balance the lobby shows.
    await page.getByRole("button", { name: "Back to the lobby" }).click();
    await expect(page.locator(".lobbyProfile")).toContainText("30,000");
  });

  for (const size of [PHONE, { width: 320, height: 568 }]) {
    test(`on a ${size.width} px phone the question fits the window and its buttons are a full finger wide`, async ({ page }) => {
      await openArena(page, STATES.notRegistered, size);
      await page.getByRole("button", { name: "Register for 20,000" }).click();
      const dialog = page.getByRole("dialog", { name: "Register for the Weekly Challenge" });
      await expect(dialog).toBeVisible();
      // It uses the phone's width (once it has finished coming in): it is not a narrow column in the middle.
      await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(size.width - 40);
      const box = await dialog.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(8);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width - 8);
      expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.height);
      const pay = dialog.getByRole("button", { name: "Register and pay 20,000" });
      await pay.scrollIntoViewIfNeeded();
      for (const button of [pay, dialog.getByRole("button", { name: "Cancel" })]) {
        expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test("Escape answers the question with no, and never closes the layer under it", async ({ page }) => {
    const world = await openArena(page, STATES.notRegistered);
    world.commandDelayMs = 900;
    world.onCommand = () => ({ view: { entry: "registered", balance: 30_000, entries: 23 } });
    const dialog = page.getByRole("dialog", { name: "Register for the Weekly Challenge" });

    await page.getByRole("button", { name: "Register for 20,000" }).click();
    await expect(dialog).toBeVisible();
    await escape(page, dialog);
    await expect(dialog).toHaveCount(0);
    await expect(arena(page)).toBeVisible();
    expect(world.commands).toEqual([]);

    // While the registration is on its way, Escape neither takes it back nor leaves.
    await page.getByRole("button", { name: "Register for 20,000" }).click();
    await dialog.getByRole("button", { name: "Register and pay 20,000" }).click();
    await page.keyboard.press("Escape");
    await expect(arena(page)).toBeVisible();
    await expect(page).toHaveURL(/#cup$/u);
    await expect(page.locator(".cupYouWords b")).toHaveText("You're registered");
    await expect(arena(page)).toBeVisible();
  });

  test("inside the check-in window the question says the fee cannot come back", async ({ page }) => {
    await openArena(page, { view: { state: "check_in", now: OPENS + 60_000, checkedIn: 4 }, signedIn: true });
    await expect(barTitle(page)).toHaveText("There's still time to join");
    await page.getByRole("button", { name: "Register for 20,000" }).click();
    const dialog = page.getByRole("dialog", { name: "Register for the Weekly Challenge" });
    await expect(dialog).toContainText("Check-in is already open, so you're checked in at once. The fee can no longer be returned.");
    await expect(dialog).toContainText("The draw is at 10:00.");
    await expect(dialog).not.toContainText("comes back in full");
  });

  test("a registration that does not get through stays in the question, to be tried again", async ({ page }) => {
    const world = await openArena(page, STATES.notRegistered);
    world.onCommand = () => ({ fail: "offline" });
    await page.getByRole("button", { name: "Register for 20,000" }).click();
    const dialog = page.getByRole("dialog", { name: "Register for the Weekly Challenge" });
    await dialog.getByRole("button", { name: "Register and pay 20,000" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("No connection. Try again.");
    await expect(barTitle(page)).toHaveText("You're not in this week's challenge yet");

    world.onCommand = () => ({ view: { entry: "registered", balance: 30_000 } });
    world.commandDelayMs = 1_500;
    const pay = dialog.getByRole("button", { name: "Register and pay 20,000" });
    await pay.click();
    // The new attempt takes the old complaint away at once, not when the answer comes.
    await expect(pay).toBeDisabled();
    expect(await dialog.getByRole("alert").count()).toBe(0);
    await expect(barTitle(page)).toHaveText("You're registered");
    expect(world.commands.map((sent) => sent.command)).toEqual(["register", "register"]);
  });

  test("a refused registration closes the question and the bar says why", async ({ page }) => {
    const world = await openArena(page, STATES.notRegistered);
    world.onCommand = () => {
      world.view = { balance: 5_000 };
      return { refuse: "CUP_INSUFFICIENT_COINS" };
    };
    await page.getByRole("button", { name: "Register for 20,000" }).click();
    const dialog = page.getByRole("dialog", { name: "Register for the Weekly Challenge" });
    await dialog.getByRole("button", { name: "Register and pay 20,000" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".cupYou").getByRole("alert")).toHaveText("Not enough coins for the entry fee of 20,000.");
    // The cup was asked for again, and the bar now offers the store.
    await expect(barTitle(page)).toHaveText("Not enough coins. Missing: 15,000");
  });

  test("withdrawing asks first", async ({ page }) => {
    const world = await openArena(page, STATES.registered);
    world.onCommand = () => ({ view: { balance: 50_000, entries: 21 } });
    await page.getByRole("button", { name: "Withdraw" }).click();
    const dialog = page.getByRole("dialog", { name: "Withdraw from the challenge?" });
    await expect(dialog).toContainText("20,000");
    await dialog.getByRole("button", { name: "Stay in the challenge" }).click();
    await expect(dialog).toHaveCount(0);
    expect(world.commands).toEqual([]);

    await page.getByRole("button", { name: "Withdraw" }).click();
    await dialog.getByRole("button", { name: "Withdraw" }).click();
    await expect(barTitle(page)).toHaveText("You're not in this week's challenge yet");
    expect(world.commands.map((sent) => sent.command)).toEqual(["withdraw"]);
  });

  test("check-in is one tap, shows it is on its way, and cannot be sent twice", async ({ page }) => {
    const world = await openArena(page, STATES.checkInOpen);
    world.commandDelayMs = 700;
    world.onCommand = () => ({ view: { ...STATES.checkedIn.view } });
    const here = page.getByRole("button", { name: "I'm here" });
    await here.click();
    await expect(here).toBeDisabled();
    await expect(here).toHaveAttribute("aria-busy", "true");
    await here.click({ force: true }).catch(() => undefined);
    await expect(barTitle(page)).toHaveText("You're checked in");
    await expect(page.locator(".cupYou button")).toHaveCount(0);
    expect(world.commands.map((sent) => sent.command)).toEqual(["check-in"]);
  });

  test("a check-in that came too late is told so in words", async ({ page }) => {
    const world = await openArena(page, STATES.checkInOpen);
    world.onCommand = () => {
      world.view = { entry: "no_show", state: "running", now: START + 1_000, checkedIn: 21 };
      return { refuse: "CUP_CHECK_IN_CLOSED" };
    };
    await page.getByRole("button", { name: "I'm here" }).click();
    await expect(page.locator(".cupYou").getByRole("alert")).toHaveText("Check-in has closed: the challenge has started.");
    await expect(barTitle(page)).toHaveText("You didn't check in");
  });

  test("a check-in that does not get through can be tapped again", async ({ page }) => {
    const world = await openArena(page, STATES.checkInOpen);
    world.onCommand = () => ({ fail: "server" });
    const here = page.getByRole("button", { name: "I'm here" });
    await here.click();
    await expect(page.locator(".cupYou").getByRole("alert")).toHaveText("Something went wrong on our side. Try again.");
    await expect(here).toBeEnabled();
    world.onCommand = () => ({ fail: "rate_limited" });
    await here.click();
    await expect(page.locator(".cupYou").getByRole("alert")).toHaveText("Too many attempts. Try again in a few minutes.");

    // The attempt that gets through takes the complaint away with it.
    world.onCommand = () => ({ view: { ...STATES.checkedIn.view } });
    await here.click();
    await expect(barTitle(page)).toHaveText("You're checked in");
    await expect(page.locator(".cupYou").getByRole("alert")).toHaveCount(0);
  });

  test("a guest is led to the login the game already has", async ({ page }) => {
    const world = await openArena(page, STATES.guest);
    await page.getByRole("button", { name: "Log in to register" }).click();
    await expect(page.locator(".authDialog")).toBeVisible();
    expect(world.commands).toEqual([]);
    // Escape closes the dialog first; the layer stays under it.
    await escape(page, page.locator(".authDialog"));
    await expect(page.locator(".authDialog")).toHaveCount(0);
    await expect(arena(page)).toBeVisible();
  });

  test("an account short of coins is led to the store", async ({ page }) => {
    await openArena(page, STATES.noCoins);
    await page.getByRole("button", { name: "Open the store" }).click();
    await expect(page.locator(".storeDialog")).toBeVisible();
  });
});

test.describe("the cup as it is played, over the socket", () => {
  /** The heats of cup-2026-W53, 101 players at 26 tables, as the Docker server sent them to the account at table 9. */
  const HEATS_NOW = 1_797_653_902_431;

  /** Moves the page's clock a second at a time, so the socket's answers (PONG) arrive between, as they would. */
  async function wait(page: Page, ms: number): Promise<void> {
    for (let passed = 0; passed < ms; passed += 1_000) {
      await page.clock.runFor(1_000);
    }
  }

  async function openPlayed(page: Page, size: Size = DESKTOP) {
    const live = await mockLive(page, ["frames-heats.json", "frames-after-cup.json"]);
    const world = await openArena(page, { ...STATES.playing, at: HEATS_NOW }, size);
    return { live, world };
  }

  for (const size of [DESKTOP, { width: 1024, height: 768 }, PHONE]) {
    test(`every tab at ${label(size)}: the tables, the race, the players, the champions`, async ({ page }) => {
      const { live } = await openPlayed(page, size);
      await expect(page.locator(".cupYouWords span")).toContainText("Heats, table 9: round 1 of 7.");
      expect(live.sent[0]).toMatchObject({ type: "CUP_SUBSCRIBE" });

      await page.getByRole("tab", { name: "Tables", exact: true }).click();
      await expect(page.locator(".cupGridCard")).toHaveCount(39);
      await expect(page.locator(".cupGridCard[data-mine]")).toHaveAttribute("aria-label", /^Table 9\. Your table/u);
      await page.getByRole("button", { name: /^Heats/u }).click();
      await expect(page.locator(".cupCard")).toHaveCount(26);
      await expect(page.locator(".cupCard[data-mine]")).toContainText("Table 9");
      await expect(page.locator(".cupCardOpen")).toHaveCount(0);
      await expect(page.locator(".cupRaceCut")).toHaveText("through above this line");
      await expect(page.getByText("You: 17th")).toBeVisible();
      await page.getByRole("searchbox", { name: "Find a player or table" }).fill("12");
      await expect(page.locator(".cupCard")).toHaveCount(1);

      await page.getByRole("tab", { name: "Players", exact: true }).click();
      await expect(page.locator(".cupPerson").first()).toBeVisible();
      await expect(page.getByText("101 players, 101 still in")).toBeVisible();

      await page.getByRole("tab", { name: "Champions", exact: true }).click();
      await expect(page.locator(".cupChampionTable tbody tr")).toHaveCount(2);

      for (const tab of ["Overview", "Tables", "Players", "Champions"]) {
        await page.getByRole("tab", { name: tab, exact: true }).click();
        const sideways = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll(".cupPanel, .cupBody, .cupPane, .cupGridField, .cupPlayers, .cupChampions")]
            .filter((element) => element.scrollWidth > element.clientWidth + 1)
            .map((element) => element.className || "html")
        );
        expect(sideways, tab).toEqual([]);
      }
    });
  }

  /** A cup that is still open, half played, and over, small and as large as they come. */
  const GRIDS = [
    { field: 22, drawn: 0, tables: 9, faces: 0 },
    { field: 200, drawn: 2, done: 3, tables: 71, faces: 200 + 64 },
    { field: 64, drawn: 3, done: 1, tables: 21, faces: 64 + 16 + 4 }
  ] as const;
  for (const size of [DESKTOP, { width: 1024, height: 768 }, PHONE]) {
    for (const { tables, faces, ...upTo } of GRIDS) {
      test(`the grid at ${label(size)} for ${upTo.field} players, ${upTo.drawn} stages drawn: a card for every table, none over another`, async ({ page }) => {
        const open = upTo.drawn === 0;
        const view: ViewInput = { guest: true, entries: upTo.field, ...(open ? {} : { state: "running", now: START + 9 * 60_000, checkedIn: upTo.field }) };
        const now = view.now ?? WEDNESDAY;
        await mockLive(page, [playedFrames(upTo, viewOf(view).cup).filter((frame) => !open || frame.topic === "race").map((frame) => ({ ...frame, now }))]);
        await openArena(page, { view }, size);
        await page.getByRole("tab", { name: "Tables", exact: true }).click();
        await expect(page.locator(".cupGridCard")).toHaveCount(tables);
        await expect(page.locator(".cupGridCard .cupAvatar")).toHaveCount(faces);
        const wrong = await page.evaluate(() => {
          const field = document.querySelector(".cupGridField")!.getBoundingClientRect();
          // The place a card is given, not how large it is while it comes in.
          const boxes = [...document.querySelectorAll<HTMLElement>(".cupGridCard, .cupGridChampion")].map((card) => {
            const at = card.offsetParent!.getBoundingClientRect();
            return { x: at.left + card.offsetLeft, y: at.top + card.offsetTop, w: card.offsetWidth, h: card.offsetHeight };
          });
          const outside = boxes.filter((box) => box.x < field.left - 1 || box.x + box.w > field.right + 1);
          const over = boxes.filter((a, i) => boxes.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
          return { outside: outside.length, over: over.length };
        });
        expect(wrong).toEqual({ outside: 0, over: 0 });
      });
    }
  }

  test("the overview's path marks the stage being played", async ({ page }) => {
    await openPlayed(page);
    const heatsStep = page.locator(".cupPath li").first();
    await expect(heatsStep).toHaveAttribute("aria-current", "step");
    await expect(heatsStep).toContainText("0 of 26 tables done");
  });

  test("while the socket serves the cup, nobody asks for it over HTTP; when it drops, HTTP takes over and the arena says so", async ({ page }) => {
    const { live, world } = await openPlayed(page);
    await expect(page.locator(".cupYouWords span")).toContainText("Heats, table 9");
    // The ask made as the arena opened, before the socket told the cup, may still be on its way.
    await page.waitForLoadState("networkidle");
    const asked = world.asked;
    await wait(page, 60_000);
    expect(world.asked).toBe(asked);

    live.drop();
    await expect(page.locator(".cupLink")).toHaveText("Reconnecting…");
    await wait(page, 30_000);
    expect(world.asked).toBeGreaterThan(asked);

    live.restore();
    await wait(page, 30_000);
    await expect(page.locator(".cupLink")).toHaveCount(0);
    expect(live.sent.filter((frame) => frame.type === "CUP_SUBSCRIBE").at(-1)).toMatchObject({ have: expect.any(Object) as object });
  });
});