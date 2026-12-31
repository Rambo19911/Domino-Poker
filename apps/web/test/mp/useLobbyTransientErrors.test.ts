import { describe, expect, it } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { chatErrorText } from "../../lib/mp/useLobbyTransientErrors";

// chatErrorText izšķir, vai servera kļūda iet izgaistošajā ČATA grozā (4 s) vai
// vispārējā LOBBY grozā (6 s).
const t = getAppStrings("en");

describe("chatErrorText (lobby transient error classification)", () => {
  it("routes the refusal of a chat line, which bears its name, to the chat bucket", () => {
    expect(chatErrorText({ code: "RATE_LIMITED", requestId: "line-1" }, "en")).toBe(t.mpChatRateLimited);
    expect(chatErrorText({ code: "INVALID_MESSAGE", requestId: "line-1" }, "en")).toBe(t.mpChatInvalid);
  });

  it("routes everything else to the lobby bucket (undefined), the same codes without a name too", () => {
    for (const code of ["RATE_LIMITED", "INVALID_MESSAGE", "ROOM_FULL", "FORBIDDEN", ""]) expect(chatErrorText({ code }, "en"), code).toBeUndefined();
    expect(chatErrorText({ code: "NOT_YOUR_TURN", requestId: "bid-1" }, "en")).toBeUndefined();
  });
});
