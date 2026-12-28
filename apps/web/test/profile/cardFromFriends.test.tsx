// @vitest-environment happy-dom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { viewer } from "../../lib/friends/viewer";
import { card, listsOf, onPhone, open, server, settle, token } from "../friends/friendsWindow";
import { keyOf } from "../publicKey";

/** The card as it is opened from the window Friends, whose list may offer less than it. */

beforeEach(() => viewer.is({ token, key: keyOf("me") }));
afterEach(() => viewer.is(null));

const dots = (name: string): HTMLElement | null => screen.queryByRole("button", { name: `${name}: more` });

it("on a phone a friend's row has no dots, for the name needs the room: the card behind it removes and blocks", async () => {
  onPhone();
  server.lists = listsOf(["Anna"], { blocked: ["Rolf"] });
  server.replies = { remove: "removed" };
  await open();
  expect(dots("Anna")).toBeNull();
  // Whom the player has blocked has no row, so no card.
  expect(dots("Friends")).toBeTruthy();

  fireEvent.click(card("Anna"));
  await settle();
  fireEvent.click(dots("Anna")!);
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
  server.lists = listsOf([], { blocked: ["Rolf"] });
  fireEvent.click(within(screen.getByRole("dialog", { name: "Remove Anna from your friends?" })).getByRole("button", { name: "Remove" }));
  await settle();
  expect(server.sent).toEqual([{ path: "remove", player: keyOf("Anna") }]);
  expect(screen.getByRole("button", { name: "Add friend" })).toBeTruthy();
  act(() => void fireEvent.keyDown(document, { key: "Escape" }));
  await settle();
  expect(screen.queryByText("Anna")).toBeNull();
});

it("a computer's row has room for both", async () => {
  await open();
  expect(dots("Anna")).toBeTruthy();
});
