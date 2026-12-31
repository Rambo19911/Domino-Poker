// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import { lobbyPublicLinks } from "./lobbyPublicLinks";

describe("the lobby's links to the public pages, in a build without Classic Domino and without the Weekly Cup", () => {
  it("are the five pages about Domino Poker, those about Teams, the weekly league and the Daily Pyramid, and none of Classic Domino or of the tournament", () => {
    expect(lobbyPublicLinks("en")).toEqual([
      { href: "/en", text: "Overview", lang: "en" },
      { href: "/en/rules", text: "Rules", lang: "en" },
      { href: "/en/how-to-play", text: "How to play", lang: "en" },
      { href: "/en/strategy", text: "Strategy", lang: "en" },
      { href: "/en/about", text: "About", lang: "en" },
      { href: "/en/teams", text: "Teams", lang: "en" },
      { href: "/en/league", text: "Weekly League", lang: "en" },
      { href: "/en/daily-pyramid", text: "Daily Pyramid", lang: "en" }
    ]);
    expect(lobbyPublicLinks("lv").map((link) => link.href)).toEqual(["/lv", "/lv/rules", "/lv/how-to-play", "/lv/strategy", "/lv/about", "/lv/teams", "/lv/league", "/lv/daily-pyramid"]);
  });
});
