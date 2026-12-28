import type { Locator, Page } from "@playwright/test";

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
  "Daily Pyramid plate": ".pyrBranchWheel, .lobbyPlate[data-pyramid-branch] > span:first-child",
  "Daily Pyramid words": ".pyrBranchState, .lobbyPlate[data-pyramid-branch] > span:last-child",
  "Friends plate": ".lobbyFriendsPlate > span:first-child",
  "Friends name": ".lobbyFriendsPlate > span:last-child",
  "friends online on the plate": ".lobbyFriendsPlate .friendsOnline",
  "friends online on the button": ".lobbyFriendsButton .friendsOnline",
  "Teams crest": ".lobbyCrestRim > .crestPicture, .lobbyCrestRim .crestCount",
  "Teams word": ".lobbyCrestRim > .crestName",
  "Teams plate": ".lobbyCrestPlate > .crestPicture, .lobbyCrestPlate .crestCount",
  "Teams name": ".lobbyCrestPlate > .crestName",
  "game plate": ".gameBranch:not([data-second]) .gameBranchBg",
  "game plate words": ".gameBranch:not([data-second]) .gameBranchText",
  "second game plate": ".gameBranch[data-second] .gameBranchBg",
  "second game plate words": ".gameBranch[data-second] .gameBranchText",
  coin: ".compactLobbyLogo, .modeWheelLogo",
  profile: ".lobbyProfile",
  "words of the profile": ".lobbyProfileName, .lobbyProfileTitle, .lobbyProfileBalance, .lobbyProfileLoser, .lobbyProfileStats",
  "rounds selector": ".compactRoundSelector",
  "play button": ".compactPlayButton, .compactMultiplayerButton, .playButton",
  "round step": ".roundArcStep"
};
/** On the wheel a plate's words are written on the plate itself, and how many friends are online on their button: those two are one part. The crest sits on the profile's picture, and may lie on no word of it. */
const WRITTEN_ON: Readonly<Record<string, string>> = {
  "Teams crest": "profile",
  "Teams word": "profile",
  "words of the profile": "profile",
  "friends online on the plate": "Friends plate",
  "friends online on the button": "top bar button",
  "Weekly Cup timer": "Weekly Cup plate",
  "game plate words": "game plate",
  "second game plate words": "second game plate"
};

/** The way to one's friends, once it is there: a button of the top bar, or on a phone a plate. */
export const friendsOf = (page: Page): Locator => page.locator(":is(.lobbyFriendsButton, .lobbyFriendsPlate):enabled:visible");

/** The way to one's team, once it is there: on the rim of the player's picture, or on a phone a plate. */
export const crestOf = (page: Page): Locator => page.locator(".lobbyCrest:enabled:visible");

/** A square with a shield as wide and as high in it as the widest crest is in its picture. */
const CREST = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M4 4H96V60Q96 84 50 97Q4 84 4 60Z" fill="#2459bd" stroke="#d9a840" stroke-width="4"/></svg>';

/**
 * Called before the page is opened: its account is in this team. The server tells of no team yet, so the page's own
 * question for it is answered here; once the server does, its answer belongs in this place.
 */
export async function giveTeam(page: Page, name: string, tag = "OWL"): Promise<void> {
  const crest = "/e2e-crest.svg";
  await page.route(`**${crest}`, (route) => route.fulfill({ contentType: "image/svg+xml", body: CREST }));
  await page.route(/\/_next\/static\/.+\.js/u, async (route) => {
    // A script still on its way when the test has ended and closed the page is nobody's fault.
    const response = await route.fetch({ maxRetries: 3 }).catch((error: unknown) => {
      if (String(error).includes("has been closed")) return null;
      throw error;
    });
    if (response === null) return;
    const script = await response.text();
    const answered = script.replace("const team = useOwnTeam();", () => `const team = isKnown ? ${JSON.stringify({ name, tag, crest })} : null;`);
    await route.fulfill({ response, body: answered });
  });
}

/** The round plates about the wheel. */
const WHEEL_PLATES: Readonly<Record<string, string>> = {
  "Teams crest": ".lobbyCrestRim > .crestPicture",
  "Weekly Cup": ".cupBranchWheel .cupBranchBg",
  "Boss Arena": ".bossBranchWheel",
  "Daily Pyramid": ".pyrBranchWheel",
  "game": ".gameBranchWheel:not([data-second]) .gameBranchBg",
  "second game": ".gameBranchWheel[data-second] .gameBranchBg"
};
/** Words under a plate that come near the wheel. */
const WHEEL_WORDS: Readonly<Record<string, string>> = { "Daily Pyramid": ".pyrBranchState" };

/**
 * Every pair of the visible parts, the lobby's unless others are named, whose boxes share more than half a pixel, as "a over b";
 * and the wheel itself, which is round, with less than 4 px between it and a plate, which is round
 * too, or with a plate's words over it.
 */
export function overlapsOf(page: Page, parts = LOBBY_PARTS): Promise<string[]> {
  return page.evaluate(
    ({ parts, writtenOn, plates, words }) => {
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
      if (wheel === undefined || wheel.width === 0) return found;
      const [x, y] = [wheel.left + wheel.width / 2, wheel.top + wheel.height / 2];
      // The wheel's rim is drawn 245 of its box's 250 units from the centre.
      const rim = (wheel.width / 2) * (247 / 250);
      const boxOf = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      for (const [name, selector] of Object.entries(plates)) {
        const plate = boxOf(selector);
        if (plate === undefined) continue;
        const room = Math.hypot(x - plate.left - plate.width / 2, y - plate.top - plate.height / 2) - rim - plate.width / 2;
        if (room < 4) found.push(`${name} plate over the wheel: ${Math.round(room)} px between them`);
      }
      for (const [name, selector] of Object.entries(words)) {
        const box = boxOf(selector);
        if (box === undefined) continue;
        const nearest = [Math.min(box.right, Math.max(box.left, x)), Math.min(box.bottom, Math.max(box.top, y))] as const;
        const room = Math.hypot(x - nearest[0], y - nearest[1]) - rim;
        if (room < 0) found.push(`${name} words over the wheel by ${Math.round(-room)} px`);
      }
      return found;
    },
    { parts, writtenOn: WRITTEN_ON, plates: WHEEL_PLATES, words: WHEEL_WORDS }
  );
}
