import { expect, type Page } from "@playwright/test";

import { seatFrame } from "../../apps/web/test/cup/table/messages";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { test } from "./strong-computer";
import { mockUpdate, openAt } from "./update-mocks";

// What falls on a screen in its season falls over the screen's background and behind everything else there:
// no button is moved, covered or robbed of its click. What falls when is tested by its component.

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const LAPTOP = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };

interface Screen {
  readonly shell: string;
  /** How many pieces fall on it with a season's look worn. On a phone nothing falls at a table. */
  readonly computer: number;
  readonly phone?: number;
  readonly open: (page: Page) => Promise<unknown>;
  /** Why this run does not have the screen. */
  readonly missing?: string | false;
}

const SCREENS: Readonly<Record<string, Screen>> = {
  "the lobby": {
    shell: ".lobbyShell",
    computer: 24,
    phone: 12,
    open: async (page) => {
      await mockUpdate(page, { signedIn: true });
      await openAt(page, "lobby");
    }
  },
  "the multiplayer lobby": {
    shell: ".mpLobby",
    computer: 24,
    phone: 12,
    open: async (page) => {
      await mockUpdate(page, { place: "mp-room", signedIn: true });
      await openAt(page, "mp-room");
    }
  },
  "the table against bots": {
    shell: ".spRoomBg",
    computer: 12,
    open: async (page) => {
      await mockUpdate(page, { signedIn: true });
      await openAt(page, "lobby");
      // A busy development server shows the page a while before its buttons work.
      await expect(async () => {
        if (!(await page.locator(".spRoomBg").isVisible())) await page.locator(".playButton:not(.multiplayerButton)").click({ timeout: 1_000 });
        await expect(page.locator(".spRoomBg")).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 60_000 });
    }
  },
  "a multiplayer room's table": {
    shell: ".mpRoomBg",
    computer: 12,
    open: async (page) => {
      await mockUpdate(page, { place: "mp-table", signedIn: true });
      await openAt(page, "mp-table");
    }
  },
  "a table of Classic Domino": {
    shell: ".classicScreen",
    computer: 12,
    missing: !CLASSIC_RUN && CLASSIC_RUN_NOTE,
    open: async (page) => {
      await mockUpdate(page, { place: "classic-table", signedIn: true });
      await openAt(page, "classic-table");
    }
  },
  "a table of the Weekly Challenge": {
    shell: ".cupTableShell",
    computer: 12,
    missing: !CUP_RUN && CUP_RUN_NOTE,
    open: async (page) => {
      await mockCup(page, STATES.playing);
      const world = await mockUpdate(page, { over: "cup" });
      world.answers.set("CUP_SUBSCRIBE", [seatFrame({ serverNow: Date.now() })]);
      await openAt(page, "lobby");
    }
  }
};

/** Opens a screen in winter's look. The server of these tests does not say what the account wears, so the page keeps the look it began with. */
async function openInWinter(page: Page, { shell, open }: Screen, ready: readonly "winter"[] = ["winter"]): Promise<void> {
  await page.addInitScript((seasons) => {
    Object.assign(window, { __atmosphere: "on", __seasons: seasons });
    localStorage.setItem("domino-poker-theme", "winter");
  }, ready);
  await open(page);
  await expect(page.locator(`${shell} button`).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
}

/** What is wrong with a screen on which something falls. Read in one go, for the game goes on meanwhile. */
const faultsOf = (page: Page, shell: string): Promise<string[]> =>
  page.locator(`${shell} > .atmosphere`).evaluate((layer) => {
    const faults: string[] = [];
    const main = layer.parentElement!;
    const boxOf = (element: Element): string => Object.values(element.getBoundingClientRect().toJSON() as object).join(" ");
    if (boxOf(layer) !== boxOf(main)) faults.push(`it lies at ${boxOf(layer)}, the screen at ${boxOf(main)}`);

    const buttons = [...main.querySelectorAll("button, a, input")].filter((button) => button.getBoundingClientRect().width > 0);
    /** Where each stands, and what a click on it meets. */
    const stand = (): string[] =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const met = document.elementFromPoint(x + width / 2, y + height / 2);
        return `${button.outerHTML.slice(0, 80)} at ${boxOf(button)} meets ${met?.outerHTML.slice(0, 80)}`;
      });
    const now = stand();
    (layer as HTMLElement).style.display = "none";
    const before = stand();
    (layer as HTMLElement).style.display = "";
    faults.push(...now.filter((line, nth) => line !== before[nth]).map((line) => `changed: ${line}`));

    // When everything takes clicks, the browser tells what lies over what.
    let cutOut = 0;
    const all = document.createElement("style");
    all.textContent = "* { pointer-events: auto !important }";
    document.head.append(all);
    for (let x = 5; x < innerWidth; x += innerWidth / 40)
      for (let y = 5; y < innerHeight; y += innerHeight / 40) {
        const stack = document.elementsFromPoint(x, y).filter((element) => element.closest("nextjs-portal") === null);
        // Cut out there: it falls beside the columns of the multiplayer lobby and under them, never behind their words.
        if (!stack.includes(layer)) {
          cutOut += 1;
          continue;
        }
        const under = stack.slice(stack.indexOf(layer) + 1);
        if (under[0] !== main || under.some((element) => main.contains(element) && element !== main)) faults.push(`at ${Math.round(x)}, ${Math.round(y)} it lies over ${under[0]?.outerHTML.slice(0, 80)}`);
      }
    all.remove();
    if (cutOut > 0 !== main.matches(".mpLobby")) faults.push(`it is cut out at ${cutOut} points`);

    if ((layer as HTMLElement).dataset.place === "table") {
      const side = innerWidth * 0.107 + 1;
      const inTheMiddle = [...layer.querySelectorAll(".driftPiece")].map((piece) => piece.getBoundingClientRect()).filter(({ left, right }) => right > side && left < innerWidth - side);
      faults.push(...inTheMiddle.map(({ left }) => `a piece falls in the middle of the table, at ${left}`));
    }
    return faults;
  });

for (const [name, screen] of Object.entries(SCREENS)) {
  for (const [size, pieces] of [[LAPTOP, screen.computer], [PHONE, screen.phone]] as const) {
    if (pieces === undefined) continue;
    test(`what falls in ${name} falls behind everything (${size.width}px)`, async ({ page }) => {
      test.skip(Boolean(screen.missing), screen.missing || undefined);
      await page.setViewportSize(size);
      await openInWinter(page, screen);
      // On a slow computer, as GitHub's, what falls goes away after 3.5 s, here or in the lobby on the way: then it is let fall again.
      await expect(async () => {
        await page.evaluate(() => delete document.documentElement.dataset.drift);
        await expect(page.locator(".atmosphere .driftPiece")).toHaveCount(pieces, { timeout: 2_000 });
        expect(await faultsOf(page, screen.shell)).toEqual([]);
      }).toPass({ timeout: 15_000 });
    });
  }
}

test("while no season is ready nothing falls", async ({ page }) => {
  await openInWinter(page, SCREENS["the lobby"]!, []);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "winter");
  await expect(page.locator(".atmosphere")).toHaveCount(0);
});
