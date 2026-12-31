// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

// A build with the Weekly Cup and without Classic Domino: the switches are read when the
// lobby's modules load, so they are set before any of them is imported.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CUP_MODE = "on";
});

import { lobbyPublicLinks } from "./lobbyPublicLinks";

describe("the lobby's links to the public pages, in a build with the Weekly Cup", () => {
  it("end with the tournament's page, named as the tournament is", () => {
    expect(lobbyPublicLinks("en")).toEqual([
      { href: "/en", text: "Overview", lang: "en" },
      { href: "/en/rules", text: "Rules", lang: "en" },
      { href: "/en/how-to-play", text: "How to play", lang: "en" },
      { href: "/en/strategy", text: "Strategy", lang: "en" },
      { href: "/en/about", text: "About", lang: "en" },
      { href: "/en/teams", text: "Teams", lang: "en" },
      { href: "/en/league", text: "Weekly League", lang: "en" },
      { href: "/en/daily-pyramid", text: "Daily Pyramid", lang: "en" },
      { href: "/en/weekly-cup", text: "Weekly Challenge", lang: "en" }
    ]);
    expect(lobbyPublicLinks("lv").at(-1)).toEqual({ href: "/lv/weekly-cup", text: "Nedēļas izaicinājums", lang: "lv" });
  });

  it("lead a player of a language the lobby's links are not written in to the English page, as for the other pages", () => {
    expect(lobbyPublicLinks("pl").at(-1)).toEqual({ href: "/en/weekly-cup", text: "Weekly Challenge", lang: "en" });
  });
});
