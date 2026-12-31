import { protocolErrorCodes } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { locales } from "../../lib/i18n";
import { refusalWords } from "../../lib/mp/refusalWords";

const codes = [...protocolErrorCodes, "A_CODE_OF_A_LATER_SERVER", "toString"];

describe("why the server of a room said no", () => {
  it.each(locales.map(({ code }) => code))("has words in %s for every code, known or not, with no code, id or gap in them", (locale) => {
    for (const code of codes) {
      const words = refusalWords(code, locale);
      expect(words, code).toMatch(/^\p{Lu}[^_{}<>\d]{9,}$/u);
      expect(words, code).not.toContain(code);
      if (locale !== "en") expect(words, code).not.toBe(refusalWords(code, "en"));
    }
  });

  it("tells what can happen to a player apart", () => {
    const told = ["RATE_LIMITED", "ROOM_NOT_FOUND", "ROOM_FULL", "GAME_ALREADY_STARTED", "ALREADY_IN_ROOM", "FORBIDDEN", "INSUFFICIENT_FUNDS", "NOT_YOUR_TURN", "ACTION_TOO_LATE", "MOVE_REJECTED"];
    expect(new Set(told.map((code) => refusalWords(code, "en"))).size).toBe(told.length);
    expect(refusalWords("ACTION_TOO_LATE", "en")).toBe("Too late: the timer played that turn for you.");
    expect(refusalWords("A_CODE_OF_A_LATER_SERVER", "en")).toBe("Something went wrong. Please try again.");
  });
});
