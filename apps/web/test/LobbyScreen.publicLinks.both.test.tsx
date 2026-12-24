// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

// Production's build: Classic Domino and the Weekly Cup. The switches are read when the
// lobby's modules load, so they are set before any of them is imported.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CLASSIC_MODE = "on";
  process.env.NEXT_PUBLIC_CUP_MODE = "on";
});

import { lobbyPublicLinks } from "./lobbyPublicLinks";

describe("the lobby's links to the public pages, in a build with Classic Domino and the Weekly Cup", () => {
  it("are eight: the five about Domino Poker, the Daily Pyramid, Classic Domino's rules, then the tournament", () => {
    expect(lobbyPublicLinks("lv")).toEqual([
      { href: "/lv", text: "Pārskats", lang: "lv" },
      { href: "/lv/rules", text: "Noteikumi", lang: "lv" },
      { href: "/lv/how-to-play", text: "Kā spēlēt", lang: "lv" },
      { href: "/lv/strategy", text: "Stratēģija", lang: "lv" },
      { href: "/lv/about", text: "Par spēli", lang: "lv" },
      { href: "/lv/daily-pyramid", text: "Daily Pyramid", lang: "lv" },
      { href: "/lv/classic-domino-rules", text: "Classic Domino noteikumi", lang: "lv" },
      { href: "/lv/weekly-cup", text: "Nedēļas izaicinājums", lang: "lv" }
    ]);
    expect(lobbyPublicLinks("en").map((link) => link.href)).toEqual([
      "/en",
      "/en/rules",
      "/en/how-to-play",
      "/en/strategy",
      "/en/about",
      "/en/daily-pyramid",
      "/en/classic-domino-rules",
      "/en/weekly-cup"
    ]);
  });
});
