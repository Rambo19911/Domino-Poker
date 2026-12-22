import { expect, test, type Page } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";
import { mockUpdate, openAt, type Place } from "./update-mocks";

// The icon buttons in the top right corner stand in the same place on every
// screen: as far from the edges as the main lobby's, and as far from each other.

test.use({ contextOptions: { reducedMotion: "reduce" }, locale: "en-GB" });

const BUTTONS = ".lobbyTopBar button, .safeControls .uiIconButton, .mpLobbyHeaderActions button, .mplHeaderButtons button, .mpmLeaveButton";
const PLACES: readonly (Place | "mp-lobby")[] = ["lobby", "mp-lobby", "mp-room", "mp-table", ...(CLASSIC_RUN ? (["classic-room", "classic-table"] as const) : [])];

interface Corner {
  readonly top: number;
  readonly right: number;
  readonly gaps: readonly number[];
  readonly least: number;
}

async function open(page: Page, place: Place | "mp-lobby"): Promise<void> {
  const at: Place = place === "mp-lobby" ? "lobby" : place;
  await mockUpdate(page, { place: at, signedIn: true });
  if (place === "mp-lobby") await page.addInitScript(() => window.sessionStorage.setItem("domino-poker-screen", "mp-lobby"));
  await openAt(page, at);
}

function cornerOf(page: Page): Promise<Corner | null> {
  return page.evaluate((selector) => {
    const boxes = [...document.querySelectorAll(selector)]
      .map((button) => button.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .sort((a, b) => b.right - a.right);
    const first = boxes[0];
    if (first === undefined) return null;
    return {
      top: Math.round(first.top),
      right: Math.round(window.innerWidth - first.right),
      gaps: boxes.slice(1).map((box, index) => Math.round(boxes[index]!.left - box.right)),
      least: Math.round(Math.min(...boxes.flatMap((box) => [box.width, box.height])))
    };
  }, BUTTONS);
}

for (const { width, height, inset, gap } of [
  { width: 1280, height: 720, inset: 20, gap: 16 },
  { width: 1920, height: 1080, inset: 20, gap: 16 },
  { width: 390, height: 844, inset: 14, gap: 15 }
]) {
  for (const place of PLACES) {
    test(`${place} at ${width}x${height}: ${inset} px from the corner, ${gap} px apart`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, place);
      // A phone's table is drawn a frame after the desktop's: asked again until it stands.
      await expect
        .poll(async () => {
          const corner = await cornerOf(page);
          return corner === null ? null : { top: corner.top, right: corner.right, evenly: corner.gaps.every((each) => each === gap), pressable: corner.least >= 44 };
        })
        .toEqual({ top: inset, right: inset, evenly: true, pressable: true });
    });
  }
}
