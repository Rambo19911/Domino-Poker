import { describe, expect, it } from "vitest";

import RulesPage from "../app/(public)/[locale]/rules/page";
import { html, mainOf, textsIn } from "./publicPageKit";

// An older game has the same name (20 tiles, poker hands), and search engines take ours
// for it. A reader and a crawler are told which game this is before anything else.
describe("the rules page says which Domino Poker it is about", () => {
  it.each([
    ["en", "Contents", [/trick-taking/u, /four players/u, /seven tiles/u, /0 to 7/u, /not the older game/u, /no poker hands/u]],
    ["lv", "Saturs", [/stiķu spēle/u, /četriem spēlētājiem/u, /septiņus kauliņus/u, /0 līdz 7/u, /nav senākā spēle/u, /pokera kombināciju nav/u]]
  ])("%s: between the heading and the contents", async (locale, contents, facts) => {
    const texts = textsIn(mainOf(await html(RulesPage, locale)));
    const intro = texts.slice(1, texts.indexOf(contents)).join(" ");
    for (const fact of facts) expect(intro).toMatch(fact);
  });
});
