import { cupTableChatErrorCodes, cupTableErrorCodes, cupTableWatchErrorCodes } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { chatProblemText, noticeText, turnProblemText, watchRefusalText } from "../../../lib/cup/table/tableWords";
import { cupTexts } from "../../../lib/cup/texts";

const t = cupTexts("en");

describe("why the table said no, in words", () => {
  it("tells a refused move, a turn the timer took, and a move that could not go", () => {
    expect(turnProblemText("CUP_TABLE_MOVE_REJECTED", t)).toBe("That move isn't allowed. Pick another tile.");
    expect(turnProblemText("CUP_TABLE_TURN_PASSED", t)).toBe("Too late: the timer played that turn for you.");
    expect(turnProblemText("CUP_TABLE_NOT_YOUR_TURN", t)).toBe("It's not your turn.");
    expect(turnProblemText("offline", t)).toBe("Not connected, so the move wasn't sent. Try again when you're back.");
    expect(turnProblemText("CUP_TABLE_NOT_SEATED", t)).toBe("The move didn't go through. Try again.");
  });

  it("has words for every code the table can answer a move with", () => {
    for (const code of cupTableErrorCodes) expect(turnProblemText(code, t), code).not.toBe("");
  });

  it("says why watching is not possible, one reason each", () => {
    const texts = cupTableWatchErrorCodes.map((code) => watchRefusalText(code, t));
    expect(new Set(texts).size).toBe(cupTableWatchErrorCodes.length);
    expect(watchRefusalText("CUP_TABLE_WATCH_STILL_PLAYING", t)).toBe("You can watch other tables once your own is over.");
    expect(watchRefusalText("CUP_TABLE_WATCH_OWN_TABLE", t)).toBe("This is your own table.");
    expect(watchRefusalText("CUP_TABLE_WATCH_FULL", t)).toBe("This table has as many watchers as it can take.");
    expect(watchRefusalText("CUP_TABLE_WATCH_NOT_LIVE", t)).toBe("This table isn't being played right now.");
  });

  it("says why a chat line did not go, one reason each", () => {
    const texts = [...cupTableChatErrorCodes, "offline" as const].map((code) => chatProblemText(code, t));
    expect(new Set(texts).size).toBe(cupTableChatErrorCodes.length + 1);
    expect(chatProblemText("CUP_TABLE_CHAT_RATE_LIMITED", t)).toBe("One message every few seconds, please.");
  });

  it("tells why watching ended", () => {
    expect(noticeText({ kind: "watchEnded" }, t)).toBe("Your next table is ready, so watching stopped.");
    expect(noticeText({ kind: "watchClosed" }, t)).toBe("That table has finished.");
    expect(noticeText({ kind: "watchRefused", code: "CUP_TABLE_WATCH_FULL" }, t)).toBe("This table has as many watchers as it can take.");
  });
});
