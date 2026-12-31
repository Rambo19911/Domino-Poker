import type { league } from "@domino-poker/shared";
import type { Locator, Page } from "@playwright/test";

import { groupOf, myLeague } from "../../apps/web/test/league/answers";
import { asMember } from "../../apps/web/test/teams/answers";

// What the lobby is made of, and which of its parts lie over one another: the owner's
// rule is that none does, at any size.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/** The lobby's parts, each by what a player would call it. */
const LOBBY_PARTS: Readonly<Record<string, string>> = {
  "top bar button": ".lobbyTopBar > *",
  "League beside the coins": ".lobbyLeaguePurse > .lobbyLeagueMedal, .lobbyLeaguePurse > .lobbyLeagueWords > *",
  "League's words in the bar": ".lobbyLeagueBar > .lobbyLeagueWords > *",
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
/** On the wheel a plate's words are written on the plate itself, and how many friends are online on their button: those two are one part; so are the league's words and its button. Beside the coins the league lies on the profile, which is a button as wide as the page there, and may lie on no word of it. The crest sits on the profile's picture, and may lie on no word of it. */
const WRITTEN_ON: Readonly<Record<string, string>> = {
  "League beside the coins": "profile",
  "League's words in the bar": "top bar button",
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

/** The way to the weekly league, once it is there: in the top bar, or on a phone beside the coins. */
export const leagueOf = (page: Page): Locator => page.locator(".lobbyLeague:enabled:visible");

/** Called before the page is opened: the server says this of the player's week; null: the league is switched off. It is given in the page itself, as a team is below, and the last call counts. */
export async function giveLeague(page: Page, me: league.MyLeague | null): Promise<void> {
  await page.addInitScript((answers) => {
    const ask = window.fetch.bind(window);
    window.fetch = (address, init) => {
      const answer = Object.entries(answers).find(([path]) => String(address).endsWith(path))?.[1];
      return answer === undefined ? ask(address, init) : Promise.resolve(Response.json(answer));
    };
  }, me === null ? { "/switches": { off: ["league"] } } : { "/switches": { off: [] }, "/league/me": me, "/league/group": groupOf(23) });
}

/** The widest that the sign can say in most languages: a place of two digits, and all the days but the first hour. */
export const wideWeek = (): league.MyLeague => {
  const week = myLeague({ standing: { place: 25, people: 25 } });
  return { ...week, weekEndsAt: week.serverNow + 7 * 86_400_000 - 1_800_000 };
};

/** A square with a shield as wide and as high in it as the widest crest is in its picture. */
const CREST = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M4 4H96V60Q96 84 50 97Q4 84 4 60Z" fill="#2459bd" stroke="#d9a840" stroke-width="4"/></svg>';

/**
 * Called before the page is opened: its account is in this team, by the server's answer. That is given in the page itself:
 * a test that plays the server sets its own routes afterwards, and of two the last one answers. So the crest's picture
 * comes only where this is called after them; else the sign of Teams stands in its place, as wide and as high.
 */
export async function giveTeam(page: Page, name: string, tag = "OWL"): Promise<void> {
  await page.route("**/teams/crest/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: CREST }));
  await page.addInitScript((team) => {
    const ask = window.fetch.bind(window);
    window.fetch = (address, init) => (String(address).endsWith("/teams/mine") ? Promise.resolve(Response.json(team)) : ask(address, init));
  }, asMember({ name, tag }));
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
