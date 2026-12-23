// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MpChatFeed } from "../../components/mp/MpChatFeed";
import { getAppStrings } from "../../lib/i18n";

afterEach(cleanup);

const t = getAppStrings("en");

describe("the shared chat feed", () => {
  it("says the empty text while there is no line", () => {
    render(<MpChatFeed labels={t} lines={[]} empty="No messages yet." />);
    expect(screen.getByText("No messages yet.")).toBeTruthy();
  });

  it("draws each line with its author, the author's tag and the text as text", () => {
    render(
      <MpChatFeed
        labels={t}
        lines={[
          { id: "a", author: "Marta", text: "gl hf" },
          { id: "b", author: "Fan", tag: "watching", text: "<b>go</b>" }
        ]}
        empty="-"
      />
    );
    const items = screen.getAllByRole("listitem");
    expect(items.map((item) => item.querySelector(".mpChatId")?.textContent)).toEqual(["Marta", "Fan · watching"]);
    expect(items.map((item) => item.querySelector(".mpChatText")?.textContent)).toEqual(["gl hf", "<b>go</b>"]);
    expect(items[1]?.querySelector("b")).toBeNull();
  });

  it("offers to translate a line with words in it, and not one of emoji alone", () => {
    const texts = ["my friend", "labi 👍", "привет", "😄", "🏆 👍🏻 ❤️", "🇱🇻", "!!! 100"];
    render(<MpChatFeed labels={t} lines={texts.map((text) => ({ id: text, author: "Marta", text }))} empty="-" />);
    const offered = screen.getAllByRole("listitem").filter((item) => within(item).queryByRole("button", { name: t.mpTranslateMessage }) !== null);
    expect(offered.map((item) => item.querySelector(".mpChatText")?.textContent)).toEqual(["my friend", "labi 👍", "привет"]);
  });
});
