import { classic } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { noticeWords } from "../../../lib/classic/rooms/roomWords";
import { classicTexts } from "../../../lib/classic/texts";

const en = classicTexts("en");

describe("what a notice says", () => {
  it("says why a room was closed, for every reason the server gives", () => {
    expect(noticeWords({ kind: "closed", reason: "owner_left", at: 0 }, en)).toBe("The room was closed by its owner.");
    expect(noticeWords({ kind: "closed", reason: "maintenance", at: 0 }, en)).toBe("The room was closed for a server update. Entry fees were returned.");
    const reasons = new Set(classic.classicCloseReasons.map((reason) => noticeWords({ kind: "closed", reason, at: 0 }, en)));
    expect(reasons.size).toBe(classic.classicCloseReasons.length);
  });

  it("says in plain words why the server refused, a different text for every code", () => {
    expect(noticeWords({ kind: "refused", code: "seat_taken", at: 0 }, en)).toBe("Someone took that seat first.");
    expect(noticeWords({ kind: "refused", code: "insufficient_coins", at: 0 }, en)).toBe("You do not have enough coins for the entry fee.");
    const texts = new Set(classic.classicErrorCodes.map((code) => noticeWords({ kind: "refused", code, at: 0 }, en)));
    expect(texts.size).toBe(classic.classicErrorCodes.length);
    expect([...texts].some((text) => text.startsWith("err"))).toBe(false);
  });
});
