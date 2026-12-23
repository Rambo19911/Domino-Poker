// @vitest-environment happy-dom
import type { PublicKey } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerActions } from "../../components/reactions/PlayerActions";
import { ReactionBubbles } from "../../components/reactions/ReactionBubbles";
import { ReactionButton } from "../../components/reactions/ReactionButton";
import { ReactionMenu } from "../../components/reactions/ReactionMenu";
import { TableReactions } from "../../components/reactions/TableReactions";
import { getAppStrings } from "../../lib/i18n";
import type { Player } from "../../lib/profile/player";
import { DESKTOP_BUBBLES } from "../../lib/reactions/bubblePlaces";
import { DESKTOP_BUTTON } from "../../lib/reactions/buttonPlaces";
import { mutes } from "../../lib/reactions/mutes";
import type { ReactionNews } from "../../lib/reactions/news";
import type { ReactionSeat } from "../../lib/reactions/seat";
import { reactionsShown } from "../../lib/reactions/shown";
import { OwnedContext } from "../../lib/store/OwnedContext";

const labels = getAppStrings("en");
const account = (name: string): Player => ({ kind: "account", key: `key-${name}` as PublicKey, name, avatarSrc: null, loadout: undefined });
const PEOPLE: readonly Player[] = [account("Marta"), account("Janis"), { kind: "guest", name: "#00012", avatarSrc: null, loadout: undefined }, { kind: "bot", name: "AI 4", avatarSrc: null, loadout: undefined }];
const seatsOf = (self: number | null): ReactionSeat[] => PEOPLE.map((player, seat) => ({ seat, at: seat as 0 | 1 | 2 | 3, name: player.name, player, self: seat === self }));

beforeEach(() => void vi.useFakeTimers({ now: 10_000, shouldAdvanceTime: false }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  reactionsShown.set(true);
  for (const player of PEOPLE) mutes.set(player, "room-1", false);
});

function table({ self = 0 as number | null, on = true, owned = ["stickers.respect"] as readonly string[] | null } = {}) {
  const sent: string[] = [];
  let tell: (news: ReactionNews) => void = () => undefined;
  const line = { send: (id: string) => sent.push(id) > 0, give: () => true, subscribe: (listener: typeof tell) => ((tell = listener), () => (tell = () => undefined)) };
  const drawn = vi.fn(() => null);
  const load = vi.fn(async () => undefined);
  const Table = drawn;
  const play = vi.fn();
  render(
    <OwnedContext.Provider value={{ owned, load }}>
      <TableReactions labels={labels} room="room-1" on={on} seats={seatsOf(self)} line={line} clock={{ name: null, until: 25_000 }}>
        <Table />
        <button type="button" onClick={play}>tile</button>
        <ReactionBubbles places={DESKTOP_BUBBLES} />
        <ReactionButton place={DESKTOP_BUTTON} />
        <ReactionMenu />
        <PlayerActions player={PEOPLE[1]!} />
      </TableReactions>
    </OwnedContext.Provider>
  );
  return { sent, drawn, load, play, hear: (news: ReactionNews) => act(() => tell(news)) };
}

const bubble = (at: number) => document.querySelector(`.reactionBubble[data-at="${at}"]`);
const picture = (at: number) => bubble(at)?.querySelector("img")?.getAttribute("src") ?? bubble(at)?.querySelector(".reactionEmoji")?.textContent;
const button = () => screen.getByRole("button", { name: /^(Reactions|Wait)/u });
/** One that is on its way out counts for none. */
const menu = () => screen.queryAllByRole("dialog", { name: "Reactions" }).find((each) => each.dataset.state === "open") ?? null;
const choice = (name: RegExp | string) => within(menu()!).getByRole("button", { name });
const press = (element: Element) => {
  fireEvent.pointerDown(element);
  fireEvent.click(element);
};
const open = () => press(button());

describe("reactions at a table", () => {
  it("stand at the avatar of who sent them, are told in words, and draw nothing else anew", () => {
    const { hear, drawn } = table();
    const times = drawn.mock.calls.length;
    hear({ kind: "shown", seat: 1, reactionId: "sticker.bravo" });
    hear({ kind: "shown", seat: 2, reactionId: "😂" });
    expect(picture(1)).toBe("/assets/shop/sticker/bravo.webp");
    expect(picture(2)).toBe("😂");
    expect(screen.getByRole("status", { name: "Reactions" }).textContent).toBe("Janis: Bravo. #00012: 😂");
    act(() => void vi.advanceTimersByTime(2_500));
    expect(document.querySelector(".reactionBubble")).toBeNull();
    expect(drawn.mock.calls.length).toBe(times);
  });

  it("of the player are chosen in the menu, which then closes, and stand there at once", () => {
    const { sent } = table();
    open();
    expect(menu()).not.toBeNull();
    press(choice("Bravo"));
    expect(menu()).toBeNull();
    expect(sent).toEqual(["sticker.bravo"]);
    expect(picture(0)).toBe("/assets/shop/sticker/bravo.webp");
  });

  it("are followed by the wait on the button, second by second", () => {
    const { sent } = table();
    open();
    press(choice("🙂"));
    expect(button().querySelector(".srOnly")?.textContent).toBe("Wait 5 s");
    act(() => void vi.advanceTimersByTime(1_000));
    expect(button().querySelector(".srOnly")?.textContent).toBe("Wait 4 s");
    open();
    expect(within(menu()!).getByRole("status").textContent).toBe("Wait 4 s");
    press(choice("😂"));
    expect(sent).toEqual(["🙂"]);
    act(() => void vi.advanceTimersByTime(4_000));
    expect(button().getAttribute("aria-label")).toBe("Reactions");
    press(choice("😂"));
    expect(sent).toEqual(["🙂", "😂"]);
  });

  it("of a double click are one, and its second half still finds the menu, not the table under it", () => {
    const { sent } = table();
    open();
    const pressed = choice("🙂");
    press(pressed);
    act(() => void vi.advanceTimersByTime(150));
    expect(pressed.isConnected).toBe(true);
    press(pressed);
    expect(sent).toEqual(["🙂"]);
    act(() => void vi.advanceTimersByTime(50));
    expect(pressed.isConnected).toBe(false);
  });

  it("that were refused are told softly where the menu was, for a while", () => {
    const { hear } = table();
    open();
    press(choice("Bravo"));
    hear({ kind: "refused", reason: "reaction_not_owned" });
    expect(bubble(0)).toBeNull();
    expect(screen.getByText("You don't have this sticker yet. Its pack is in the Store, in the lobby.")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.queryByText(/You don't have this sticker yet/u)).toBeNull();
  });
});

describe("the menu", () => {
  it("shows the free ones, then the player's packs, then the others faint, whose price it tells instead of sending", () => {
    const { sent, load } = table();
    open();
    const choices = [...menu()!.querySelectorAll<HTMLElement>("[data-reaction]")];
    expect(choices).toHaveLength(28);
    expect(choices.slice(0, 12).map((each) => each.textContent)).toEqual(["🙂", "😄", "😁", "😂", "🤣", "😅", "😉", "😎", "🤔", "😮", "🥳", "😏"]);
    expect(choices.slice(12, 16).map((each) => each.dataset.reaction)).toEqual(["sticker.bravo", "sticker.champagne-toast", "sticker.heart-eyes", "sticker.respect"]);
    expect(choices.map((each) => each.hasAttribute("data-foreign"))).toEqual(choices.map((_, nth) => nth >= 16));
    expect(within(menu()!).getByText("Get more in the Store")).toBeTruthy();

    press(choice(/^Mind blown/u));
    expect(sent).toEqual([]);
    expect(menu()).not.toBeNull();
    const told = within(menu()!).getByRole("status");
    expect(told.textContent).toContain("Big Moments");
    expect(told.textContent).toContain("200,000");
    expect(told.textContent).toContain("Buy it in the Store, in the lobby.");
    // Bought in another tab meanwhile? The server is asked.
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("lets a sticker be tried while it is not known what the player owns, and offers no more to who owns all", () => {
    const { sent, load } = table({ owned: null });
    expect(load).toHaveBeenCalledTimes(1);
    open();
    expect(menu()!.querySelectorAll("[data-foreign]")).toHaveLength(0);
    press(choice("Mind blown"));
    expect(sent).toEqual(["sticker.mind-blown"]);
    cleanup();
    table({ owned: ["stickers.moods", "stickers.respect", "stickers.attitude", "stickers.big-moments"] });
    open();
    expect(screen.queryByText("Get more in the Store")).toBeNull();
  });

  it("closes on Escape, with the focus back on the button, and by a press outside, which does what it does", () => {
    const { play } = table();
    open();
    expect(menu()!.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
    open();
    press(screen.getByRole("button", { name: "tile" }));
    expect(menu()).toBeNull();
    expect(play).toHaveBeenCalledTimes(1);
    open();
    open();
    expect(menu(), "its own button closes it too").toBeNull();
  });

  it("gives way when the focus goes to a window that opened", () => {
    table();
    open();
    act(() => screen.getByRole("button", { name: "tile" }).focus());
    expect(menu()).toBeNull();
  });

  it("repeats the turn's clock, which it may lie over", () => {
    table();
    open();
    expect(within(menu()!).getByRole("timer").textContent).toContain("Your Turn");
  });
});

describe("who is not to be seen", () => {
  it("is nobody, while all are hidden: here and in the settings it is one switch", () => {
    const { sent, hear } = table();
    open();
    fireEvent.click(within(menu()!).getByRole("checkbox", { name: "Hide all" }));
    expect(reactionsShown.on()).toBe(false);
    hear({ kind: "shown", seat: 1, reactionId: "😂" });
    expect(bubble(1)).toBeNull();
    expect(screen.queryByRole("status", { name: "Reactions" })?.textContent ?? "").toBe("");
    expect(within(menu()!).getByText("Stickers and gifts are hidden. Turn this off to react.")).toBeTruthy();
    press(choice("🙂"));
    expect(sent).toEqual([]);
    act(() => reactionsShown.set(true));
    hear({ kind: "shown", seat: 1, reactionId: "😂" });
    expect(bubble(1)).not.toBeNull();
  });

  it("is the player muted at their card, and nobody else", () => {
    const { hear } = table();
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(screen.getByText("You don't see this player's stickers and gifts. They aren't told.")).toBeTruthy();
    hear({ kind: "shown", seat: 1, reactionId: "😂" });
    hear({ kind: "shown", seat: 2, reactionId: "😂" });
    expect([bubble(1), bubble(2)].map(Boolean)).toEqual([false, true]);
    fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
    hear({ kind: "shown", seat: 1, reactionId: "🙂" });
    expect(bubble(1)).not.toBeNull();
  });

  it("is never the player themselves, or a bot: their windows have no such button", () => {
    const line = { send: () => true, give: () => true, subscribe: () => () => undefined };
    const { rerender } = render(<PlayerActions player={PEOPLE[1]!} />);
    expect(screen.queryByRole("button"), "away from a table").toBeNull();
    for (const player of [PEOPLE[0]!, PEOPLE[3]!]) {
      rerender(
        <TableReactions labels={labels} room="room-1" on seats={seatsOf(0)} line={line} clock={null}>
          <PlayerActions player={player} />
        </TableReactions>
      );
      expect(screen.queryByRole("button"), player.name).toBeNull();
    }
  });
});

describe("one who watches, and a table with no match on", () => {
  it("sees them and has no button", () => {
    const { hear } = table({ self: null });
    expect(screen.queryByRole("button", { name: "Reactions" })).toBeNull();
    hear({ kind: "shown", seat: 0, reactionId: "😂" });
    expect(bubble(0)).not.toBeNull();
  });

  it("has no button, and no menu left open, once the match is over", () => {
    table({ on: false });
    expect(screen.queryByRole("button", { name: "Reactions" })).toBeNull();
  });
});

it("against the computer there is nothing of it", () => {
  render(
    <>
      <ReactionBubbles places={DESKTOP_BUBBLES} />
      <ReactionButton place={DESKTOP_BUTTON} />
      <ReactionMenu />
    </>
  );
  expect(document.body.textContent).toBe("");
  expect(screen.queryByRole("button")).toBeNull();
});
