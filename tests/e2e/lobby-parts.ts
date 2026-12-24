import type { Page } from "@playwright/test";

// What the lobby is made of, and which of its parts lie over one another: the owner's
// rule is that none does, at any size.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/** The lobby's parts, each by what a player would call it. */
const LOBBY_PARTS: Readonly<Record<string, string>> = {
  "top bar button": ".lobbyTopBar > *",
  "Weekly Cup plate": "[data-cup-branch] .cupBranchBg",
  "Weekly Cup timer": "[data-cup-branch] .cupBranchText",
  "Boss Arena plate": ".bossBranchWheel, .lobbyPlate[data-boss-branch] > span:first-child",
  "Boss Arena name": ".bossBranchName",
  "game plate": ".gameBranch .gameBranchBg",
  "game plate words": ".gameBranch .gameBranchText",
  coin: ".compactLobbyLogo, .modeWheelLogo",
  profile: ".lobbyProfile",
  "rounds selector": ".compactRoundSelector",
  "play button": ".compactPlayButton, .compactMultiplayerButton, .playButton",
  "round step": ".roundArcStep",
  "public links": ".lobbyAbout"
};
/** On the wheel a plate's words are written on the plate itself: those two are one part. */
const WRITTEN_ON: Readonly<Record<string, string>> = {
  "Weekly Cup timer": "Weekly Cup plate",
  "game plate words": "game plate"
};

/**
 * Every pair of the lobby's visible parts whose boxes share more than half a pixel, as "a over b";
 * and the wheel itself, which is round, under the arena's plate, which is round too.
 */
export function overlapsOf(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ parts, writtenOn }) => {
      const boxes = Object.entries(parts).flatMap(([part, selector]) =>
        [...document.querySelectorAll<HTMLElement>(selector)]
          .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden")
          .map((element) => ({ part, box: element.getBoundingClientRect() }))
      );
      const found: string[] = [];
      boxes.forEach((a, index) => {
        for (const b of boxes.slice(index + 1)) {
          if (a.part === b.part || writtenOn[a.part] === b.part || writtenOn[b.part] === a.part) continue;
          const shared = {
            width: Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left),
            height: Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
          };
          if (shared.width > 0.5 && shared.height > 0.5) found.push(`${a.part} over ${b.part} by ${Math.round(shared.width)}x${Math.round(shared.height)}`);
        }
      });
      const wheel = document.querySelector(".modeWheel")?.getBoundingClientRect();
      const plate = document.querySelector(".bossBranchWheel")?.getBoundingClientRect();
      if (wheel !== undefined && plate !== undefined && wheel.width > 0) {
        const middle = (box: DOMRect) => [box.left + box.width / 2, box.top + box.height / 2] as const;
        const [[x, y], [px, py]] = [middle(wheel), middle(plate)];
        // The wheel's rim is drawn 245 of its box's 250 units from the centre.
        const room = Math.hypot(x - px, y - py) - (wheel.width / 2) * (247 / 250) - plate.width / 2;
        if (room < 4) found.push(`Boss Arena plate over the wheel: ${Math.round(room)} px between them`);
      }
      return found;
    },
    { parts: LOBBY_PARTS, writtenOn: WRITTEN_ON }
  );
}
