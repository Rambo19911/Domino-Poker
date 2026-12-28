// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthDialog } from "../../components/auth/AuthDialog";
import { AFTER_AUTH_KEY, rememberAfterAuth, takeAfterAuth, useSignInFirst } from "../../lib/auth/afterAuth";
import { friendTexts } from "../../lib/friends/texts";
import { en } from "../../lib/locales/en";
import { ACCEPTED, guestDialogProps } from "./authDialogProps";

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe("where a guest was going", () => {
  it.each(["store", "friends", "teams"] as const)("is told once (%s)", (to) => {
    rememberAfterAuth({ to });
    expect(takeAfterAuth()).toEqual({ to });
    expect(takeAfterAuth()).toBeNull();
  });

  it("is a place alone: whatever else was written beside it is not believed", () => {
    sessionStorage.setItem(AFTER_AUTH_KEY, JSON.stringify({ to: "store", at: Date.now(), href: "https://elsewhere.example" }));
    expect(takeAfterAuth()).toEqual({ to: "store" });
  });

  it.each([
    ["an address", { to: "https://elsewhere.example", at: Date.now() }],
    ["an address without its protocol", { to: "//elsewhere.example", at: Date.now() }],
    ["a script", { to: "javascript:alert(1)", at: Date.now() }],
    ["a place there is not", { to: "attic", at: Date.now() }],
    ["a name every object has", { to: "constructor", at: Date.now() }],
    ["no name", { at: Date.now() }],
    ["a list of names", { to: ["store"], at: Date.now() }],
    ["a place kept at no time", { to: "store" }],
    ["a place kept in the future", { to: "store", at: Date.now() + 60_000 }],
    ["nothing", null],
    ["words", "store"]
  ])("is nowhere when %s was kept", (_what, kept) => {
    sessionStorage.setItem(AFTER_AUTH_KEY, JSON.stringify(kept));
    expect(takeAfterAuth()).toBeNull();
  });

  it("is nowhere when what was kept cannot be read", () => {
    sessionStorage.setItem(AFTER_AUTH_KEY, "{");
    expect(takeAfterAuth()).toBeNull();
  });
});

describe("a door that needs an account", () => {
  const REASON = friendTexts("en")("reasonFriends");
  const goOn = vi.fn();
  const elsewhere = vi.fn();

  /** A lobby with one such door, and its own button to sign in. */
  function Lobby() {
    const [isOpen, setOpen] = useState(false);
    const signInFirst = useSignInFirst({ isAuthed: false, isOpen, open: () => setOpen(true), ways: { store: elsewhere, friends: goOn, teams: elsewhere } });
    const accepted = () => Promise.resolve(ACCEPTED);
    return (
      <>
        <button onClick={() => signInFirst.ask({ to: "friends" }, REASON)}>the door</button>
        <button onClick={() => signInFirst.ask(null, REASON)}>a reason alone</button>
        <button onClick={() => setOpen(true)}>sign in</button>
        {isOpen ? (
          <AuthDialog
            {...guestDialogProps({ register: accepted, login: accepted })}
            {...signInFirst.forWindow}
            onClose={() => {
              signInFirst.closed();
              setOpen(false);
            }}
          />
        ) : null}
      </>
    );
  }
  const press = (name: string): void => void fireEvent.click(screen.getByRole("button", { name }));
  const picked = (): string | null => screen.getByRole("tab", { selected: true }).textContent;
  const send = (): Promise<void> => act(async () => void fireEvent.submit(document.querySelector("form")!));

  beforeEach(() => {
    goOn.mockReset();
    render(<Lobby />);
  });

  it("can ask for an account that leads nowhere, whatever was asked for before", async () => {
    rememberAfterAuth({ to: "store" });
    press("a reason alone");
    expect(picked()).toBe(en.register);
    expect(screen.getByText(REASON)).toBeTruthy();
    await send();
    expect([goOn, elsewhere].map((way) => way.mock.calls)).toEqual([[], []]);
  });

  it("asks a guest to register, says why, and opens once there is an account", async () => {
    press("the door");
    expect(picked()).toBe(en.register);
    expect(screen.getByText(REASON)).toBeTruthy();
    expect(goOn).not.toHaveBeenCalled();
    await send();
    expect(goOn.mock.calls).toEqual([[{ to: "friends" }]]);
    expect(elsewhere).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves nothing behind when the guest turns back: the lobby's own button opens the window as always", async () => {
    press("the door");
    press(en.close);
    press("sign in");
    expect(picked()).toBe(en.logIn);
    fireEvent.click(screen.getByRole("tab", { name: en.register }));
    expect(screen.queryByText(REASON)).toBeNull();
    await send();
    expect(goOn).not.toHaveBeenCalled();
  });
});
