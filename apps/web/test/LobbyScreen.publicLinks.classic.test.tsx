// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

// A build with Classic Domino: the switch is read when the lobby's modules load, so it
// is set before any of them is imported.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CLASSIC_MODE = "on";
});

import { lobbyPublicLinks } from "./lobbyPublicLinks";

describe("the lobby's links to the public pages, in a build with Classic Domino", () => {
  it("end with Classic Domino's rules page", () => {
    expect(lobbyPublicLinks("en")).toEqual([
      { href: "/en", text: "Overview", lang: "en" },
      { href: "/en/rules", text: "Rules", lang: "en" },
      { href: "/en/how-to-play", text: "How to play", lang: "en" },
      { href: "/en/strategy", text: "Strategy", lang: "en" },
      { href: "/en/about", text: "About", lang: "en" },
      { href: "/en/teams", text: "Teams", lang: "en" },
      { href: "/en/league", text: "Weekly League", lang: "en" },
      { href: "/en/daily-pyramid", text: "Daily Pyramid", lang: "en" },
      { href: "/en/classic-domino-rules", text: "Classic Domino rules", lang: "en" }
    ]);
    expect(lobbyPublicLinks("lv").at(-1)).toEqual({ href: "/lv/classic-domino-rules", text: "Classic Domino noteikumi", lang: "lv" });
  });

  it("lead a player of a language the lobby's links are not written in to the English page, as for the other pages", () => {
    // The page exists in German; the lobby's block of links is in one language, the
    // public section's, and the page's own menu leads on to German.
    expect(lobbyPublicLinks("de").map((link) => link.href)).toEqual([
      "/en",
      "/en/rules",
      "/en/how-to-play",
      "/en/strategy",
      "/en/about",
      "/en/teams",
      "/en/league",
      "/en/daily-pyramid",
      "/en/classic-domino-rules"
    ]);
  });
});
