// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthDialog, type AuthDialogProps } from "../../components/auth/AuthDialog";
import { friendTexts } from "../../lib/friends/texts";
import { en } from "../../lib/locales/en";
import { ACCEPTED, guestDialogProps } from "./authDialogProps";

afterEach(cleanup);

const REASON = friendTexts("en")("reasonTeam");
const REFUSED = { ok: false as const, status: 409, error: "username_taken" };

const tab = (name: string): HTMLElement => screen.getByRole("tab", { name });
const isPicked = (name: string): boolean => tab(name).getAttribute("aria-selected") === "true";
/** Sends the form that is shown, and waits for what the answer changes. */
const send = (): Promise<void> => act(async () => void fireEvent.submit(document.querySelector("form")!));

/** A guest's window; `heard` has what it tells the lobby, in order. */
function open(overrides: Partial<AuthDialogProps> = {}): { readonly heard: string[] } {
  const heard: string[] = [];
  render(<AuthDialog {...guestDialogProps({ onSignedIn: () => heard.push("signed in"), onClose: () => heard.push("close"), ...overrides })} />);
  return { heard };
}

describe("the window to sign in, opened on Register with a reason", () => {
  const forTeam = { initialTab: "register", reason: REASON } as const;

  it("shows both: the form to register, and the reason above its fields", () => {
    open(forTeam);
    expect(isPicked(en.register)).toBe(true);
    const inOrder = [...document.querySelectorAll("p, input")];
    expect(inOrder[0]!.textContent).toBe(REASON);
    expect(inOrder.slice(1).map((field) => field.getAttribute("autocomplete"))).toEqual(["username", "new-password", "email"]);
  });

  it("is read with its reason, and the keyboard begins at Register", () => {
    open(forTeam);
    expect(screen.getByRole("dialog", { name: `${en.account} ${REASON}` })).toBeTruthy();
    expect(document.activeElement).toBe(tab(en.register));
  });

  it("asks nobody who logs in to create an account, and tells it again on Register", () => {
    open(forTeam);
    fireEvent.click(tab(en.logIn));
    expect(screen.queryByText(REASON)).toBeNull();
    const window = screen.getByRole("dialog", { name: en.account });
    const namedBy = window.getAttribute("aria-labelledby")!.split(" ");
    expect(namedBy.filter((id) => document.getElementById(id) === null), "names the window, and is not there").toEqual([]);
    fireEvent.click(tab(en.register));
    expect(screen.getByText(REASON)).toBeTruthy();
  });

  it("keeps the reason beside what went wrong", async () => {
    const { heard } = open({ ...forTeam, register: vi.fn(() => Promise.resolve(REFUSED)) });
    await send();
    expect(screen.getByRole("alert").textContent).toBe(en.authErrorUsernameTaken);
    expect(screen.getByText(REASON)).toBeTruthy();
    expect(heard).toEqual([]);
  });
});

describe("the window to sign in", () => {
  it("opens on Log in without a reason, as from the lobby's own button", () => {
    open();
    expect(isPicked(en.logIn)).toBe(true);
    expect(screen.getByRole("dialog", { name: en.account })).toBeTruthy();
    fireEvent.click(tab(en.register));
    expect(screen.getByRole("dialog", { name: en.account })).toBeTruthy();
  });

  it.each([
    ["registering", "register"],
    ["logging in", "login"]
  ] as const)("says once that there is an account after %s, and closes after that", async (_way, initialTab) => {
    const { heard } = open({ initialTab, [initialTab]: vi.fn(() => Promise.resolve(ACCEPTED)) });
    await send();
    expect(heard).toEqual(["signed in", "close"]);
  });

  it("asks with what was typed, the e-mail without the spaces around it", async () => {
    const [login, register] = [vi.fn(() => Promise.resolve(REFUSED)), vi.fn(() => Promise.resolve(REFUSED))];
    open({ login, register });
    const type = (...values: readonly string[]): void =>
      document.querySelectorAll("input").forEach((field, nth) => void fireEvent.change(field, { target: { value: values[nth] } }));
    type("Marta", "Correct-horse-7");
    await send();
    expect(login.mock.calls).toEqual([[{ username: "Marta", password: "Correct-horse-7" }]]);
    fireEvent.click(tab(en.register));
    type("Anna", "Battery-staple-8", " anna@example.com ");
    await send();
    expect(register.mock.calls).toEqual([[{ username: "Anna", password: "Battery-staple-8", email: "anna@example.com" }]]);
  });

  it.each([
    ["banned", en.authErrorBanned],
    ["username_taken", en.authErrorUsernameTaken],
    ["email_taken", en.authErrorEmailTaken],
    ["invalid_credentials", en.authErrorInvalidCredentials],
    ["invalid_input", en.authErrorInvalidInput],
    ["rate_limited", en.authErrorRateLimited],
    ["network_error", en.authErrorNetwork],
    ["unavailable", en.authResetUnavailable],
    ["constructor", en.authErrorGeneric]
  ])("says in plain words why it was refused (%s), whether somebody registers or logs in", async (error, words) => {
    const refused = vi.fn(() => Promise.resolve({ ok: false as const, status: 403, error }));
    open({ login: refused, register: refused });
    for (const way of [en.logIn, en.register]) {
      fireEvent.click(tab(way));
      await send();
      expect(screen.getByRole("alert").textContent, way).toBe(words);
    }
  });

  it("only closes when nobody signed in", () => {
    const { heard } = open();
    fireEvent.click(screen.getByRole("button", { name: en.close }));
    expect(heard).toEqual(["close"]);
  });
});
