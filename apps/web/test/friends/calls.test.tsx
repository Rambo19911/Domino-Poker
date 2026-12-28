// @vitest-environment happy-dom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { CalledToTable } from "../../components/friends/CalledToTable";
import { CallNotice, type CallNoticeProps } from "../../components/friends/CallNotice";
import { FriendsWindow } from "../../components/friends/FriendsWindow";
import { en } from "../../lib/locales/en";
import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { StubSocket } from "../live/stubSocket";
import { audio, here, listsOf, news, open, pass, person, row, server, settle, state, stubMedia, tell, token } from "./friendsWindow";

/** A friend calls the player to a table: the notice over whatever is on the screen, and the first row of the window Friends. */

const CODE = "ABCD2345";
const calls = (name: string, code = CODE, over = false) => ({ type: "SOCIAL_CALL", player: person(name), code, over });

const notice = (): HTMLElement | null => document.querySelector(".callNotice");
const said = (): string | null | undefined => notice()?.querySelector("p")?.textContent;
const sign = (word: "Accept" | "Decline", name: string) => within(notice()!).getByRole("button", { name: `${word} ${name}` });
/** What a screen reader is told. */
const spoken = (): string | null => screen.getByRole("status").textContent;

/** `beside`: what else is on the page. */
async function show(first: Partial<CallNoticeProps> = {}, beside: ReactNode = <button type="button">Play</button>) {
  const onTake = vi.fn();
  const App = (props: Partial<CallNoticeProps>) => (
    <SocialLineProvider token={token}>
      {beside}
      <CallNotice locale="en" playClick={() => audio.play("uiClick")} place="lobby" onTake={onTake} {...props} />
    </SocialLineProvider>
  );
  const { rerender } = render(<App {...first} />);
  act(() => void StubSocket.last.up());
  tell(state());
  await settle();
  return { onTake, become: (props: Partial<CallNoticeProps>) => rerender(<App {...props} />) };
}

describe("the notice of a call", () => {
  it("says who calls, is read aloud, and takes neither the focus nor a word with the server", async () => {
    await show();
    expect([notice(), spoken()]).toEqual([null, ""]);
    screen.getByRole("button", { name: "Play" }).focus();
    tell(calls("Anna"));
    // The words come with the first call.
    await settle();
    expect([said(), spoken()]).toEqual(["Anna calls you to a table", "Anna calls you to a table"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play" }));
    expect(server.sent).toEqual([]);
  });

  it("the tick leads to the table by its code, and the notice goes", async () => {
    const { onTake } = await show();
    tell(calls("Anna"));
    fireEvent.click(sign("Accept", "Anna"));
    expect(onTake.mock.calls).toEqual([[{ game: "poker", code: CODE }]]);
    expect(notice()).toBeNull();
  });

  it("the cross puts it away, and nobody hears of that", async () => {
    const { onTake } = await show();
    tell(calls("Anna"));
    fireEvent.click(sign("Decline", "Anna"));
    expect([notice(), spoken(), onTake.mock.calls, server.sent]).toEqual([null, "", [], []]);
  });

  it("cannot be pressed any more while it fades", async () => {
    stubMedia(/nothing/u);
    const { onTake } = await show();
    tell(calls("Anna"));
    await settle();
    expect([notice()?.dataset.state, notice()?.hasAttribute("inert")]).toEqual(["open", false]);
    fireEvent.click(sign("Decline", "Anna"));
    expect([notice()?.dataset.state, notice()?.hasAttribute("inert")]).toEqual(["closing", true]);
    pass(300);
    expect([notice(), onTake.mock.calls]).toEqual([null, []]);
  });

  it("goes by itself after 30 s, and comes again when the friend calls again", async () => {
    await show();
    tell(calls("Anna"));
    pass(29_900);
    expect(said()).toBe("Anna calls you to a table");
    // Called again before the page has counted to the end: the new one has a time of its own.
    tell(calls("Anna"));
    pass(200);
    expect(said()).toBe("Anna calls you to a table");
    pass(30_000);
    expect(notice()).toBeNull();
  });

  it.each([
    ["the match has begun", () => calls("Anna", CODE, true)],
    ["the friendship has ended", () => news("gone", "Anna")],
    ["the line was opened anew, and what was said meanwhile was missed", () => state()]
  ])("goes when %s", async (_why, message) => {
    await show();
    tell(calls("Anna"));
    tell(message());
    expect(notice()).toBeNull();
  });

  it("the end of an older call leaves the new one", async () => {
    await show();
    tell(calls("Anna"), calls("Anna", "WXYZ6789"), calls("Anna", CODE, true), calls("Ben", CODE, true), news("accepted", "Anna"));
    expect(said()).toBe("Anna calls you to a table");
  });

  it("of two at one table each has a call of their own: the end of one leaves the other", async () => {
    await show();
    tell(calls("Anna"), calls("Ben"), calls("Ben", CODE, true));
    expect(said()).toBe("Anna calls you to a table");
  });

  it("of two who call the first stands until it is answered: nobody else's comes under the finger", async () => {
    const { onTake } = await show();
    tell(calls("Anna"), calls("Ben", "WXYZ6789"));
    expect(said()).toBe("Anna calls you to a table");
    fireEvent.click(sign("Decline", "Anna"));
    expect(said()).toBe("Ben calls you to a table");
    fireEvent.click(sign("Accept", "Ben"));
    expect(onTake.mock.calls).toEqual([[{ game: "poker", code: "WXYZ6789" }]]);
  });

  it("does not come at a table with others, and stands in the lobby after it for what is left of its time", async () => {
    const { become } = await show({ place: null });
    tell(calls("Anna"));
    expect([notice(), spoken()]).toEqual([null, ""]);
    pass(20_000);
    become({ place: "lobby" });
    expect(said()).toBe("Anna calls you to a table");
    pass(10_100);
    expect(notice()).toBeNull();
  });
});

describe("the way to the friend's table", () => {
  it("over a game that would be lost says all that is lost with it", async () => {
    const onGo = vi.fn();
    render(
      <SocialLineProvider token={token}>
        <CalledToTable audio={audio} labels={en} locale="en" screen="game" canAsk isGameLost warning="Your ticket is used up." onGo={onGo}>the game</CalledToTable>
      </SocialLineProvider>
    );
    act(() => void StubSocket.last.up());
    tell(state(), calls("Anna"));
    await settle();
    fireEvent.click(sign("Accept", "Anna"));
    expect(screen.getByRole("dialog").textContent).toContain("Your ticket is used up.");
    expect(onGo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: en.exit }));
    expect(onGo.mock.calls).toEqual([[{ game: "poker", code: CODE }]]);
  });
});

describe("a call in the window Friends", () => {
  const first = (): HTMLElement => document.querySelector<HTMLElement>(".friendsRows li")!;
  const calling = (): string[] => [...document.querySelectorAll(".friendsCalls b")].map(({ textContent }) => textContent!);
  const button = (name: string) => within(first()).queryByRole("button", { name });
  const hand = () => document.querySelector(".friendsRows")!;

  it("is the first row, over who asks to be friends, for as long as the table waits", async () => {
    server.lists = listsOf(["Anna", "Ben"], { asking: ["Zoe"] });
    const { onJoin } = await open({ tells: [state(here("Anna", { kind: "private" }), here("Ben")), calls("Anna"), calls("Ben", "WXYZ6789")] });
    expect(calling()).toEqual(["Ben calls you to a table", "Anna calls you to a table"]);
    expect(first().textContent).toContain("Ben calls you to a table");
    pass(60_000);
    expect(calling()).toHaveLength(2);
    fireEvent.click(button("Join Ben calls you to a table")!);
    expect(vi.mocked(onJoin).mock.calls).toEqual([[{ game: "poker", code: "WXYZ6789" }]]);
    tell(calls("Ben", "WXYZ6789", true));
    expect(calling()).toEqual(["Anna calls you to a table"]);
    // They are still one of the friends, where they always stand.
    expect(row("Ben").textContent).toContain("Online");
  });

  it("is one row for each friend: whoever calls to another table calls no more to the first", async () => {
    const { onJoin } = await open({ tells: [state(), calls("Anna"), calls("Anna", "WXYZ6789")] });
    expect(calling()).toHaveLength(1);
    fireEvent.click(button("Join Anna calls you to a table")!);
    expect(vi.mocked(onJoin).mock.calls).toEqual([[{ game: "poker", code: "WXYZ6789" }]]);
  });

  it("Join answers the notice too", async () => {
    await show({}, <FriendsWindow audio={audio} labels={en} locale="en" token={token} ownAvatar={null} onJoin={vi.fn()} onClose={vi.fn()} />);
    tell(calls("Anna"));
    await settle();
    expect(notice()).not.toBeNull();
    fireEvent.click(button("Join Anna calls you to a table")!);
    expect([notice(), calling()]).toEqual([null, ["Anna calls you to a table"]]);
  });

  it("the cross takes it away, and the friends do not move under the hand", async () => {
    await open({ tells: [state(), calls("Anna")] });
    fireEvent.pointerMove(hand());
    fireEvent.click(button("Decline Anna calls you to a table")!);
    expect([calling(), first().getAttribute("aria-hidden")]).toEqual([[], "true"]);
    pass(1_100);
    expect(document.querySelector(".friendsCalls")).toBeNull();
  });

  it("one that ends under the hand says so and has nothing to press, and one that comes waits for the hand", async () => {
    await open({ tells: [state(), calls("Anna")] });
    fireEvent.pointerMove(hand());
    tell(calls("Anna", CODE, true), calls("Ben", "WXYZ6789"));
    expect(calling()).toEqual(["This table is no longer waiting"]);
    expect(within(first()).queryAllByRole("button")).toEqual([]);
    pass(1_100);
    expect(calling()).toEqual(["Ben calls you to a table"]);
  });

  it("has no Join for who sits at a table of their own", async () => {
    await open({ atTable: true, tells: [state(), calls("Anna")] });
    expect(calling()).toEqual(["Anna calls you to a table"]);
    expect([button("Join Anna calls you to a table"), button("Decline Anna calls you to a table")]).toEqual([null, expect.anything()]);
  });
});
