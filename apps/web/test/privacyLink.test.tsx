// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthDialog } from "../components/auth/AuthDialog";
import { ContactForm } from "../components/ContactForm";
import { FriendsRules } from "../components/friends/FriendsRules";
import { friendTexts } from "../lib/friends/texts";
import { getAppStrings, locales, type Locale } from "../lib/i18n";
import { letterTexts } from "../lib/letters/texts";
import { PRIVACY_URL } from "../lib/site";
import type { AudioSettings } from "../lib/useAudioSettings";
import { guestDialogProps } from "./auth/authDialogProps";

// The privacy text lies outside the game, at an address its owner publishes. No test opens it.

afterEach(cleanup);

const audio = { play: vi.fn() } as unknown as AudioSettings;
const english = getAppStrings("en");
const link = (locale: Locale = "en"): HTMLElement | null => screen.queryByRole("link", { name: getAppStrings(locale).privacy });
const press = (name: string): unknown => fireEvent.click(screen.getByRole("tab", { name }));

function expectToOpenBeside(shown: HTMLElement | null): void {
  expect(["href", "target", "rel"].map((name) => shown?.getAttribute(name))).toEqual([PRIVACY_URL, "_blank", "noopener"]);
}
const rules = (locale: Locale, hasLetters = true) => (
  <FriendsRules audio={audio} labels={getAppStrings(locale)} words={friendTexts(locale)} letters={hasLetters ? letterTexts(locale) : null} onClose={vi.fn()} />
);

describe("the link to the privacy text", () => {
  it("is the published address, to read only", () => {
    expect(PRIVACY_URL).toBe("https://docs.google.com/document/d/101H6jCt_9T6wFH8XfixQA6oBpd-REvnXtSh5XwXeszA/preview");
  });

  it("stands at registration, and not where somebody logs in or asks for a new password", () => {
    render(<AuthDialog {...guestDialogProps()} />);
    expect(link()).toBeNull();
    press(english.register);
    expectToOpenBeside(link());
    press(english.logIn);
    expect(link()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: english.forgotPassword }));
    expect(link()).toBeNull();
  });

  it("stands at the contact form", () => {
    render(<ContactForm labels={english} locale="en" />);
    expectToOpenBeside(link());
  });

  it("ends the part about letters in the rules, and is not there without letters", () => {
    const { rerender } = render(rules("en"));
    const part = screen.getByRole("heading", { name: letterTexts("en")("tab") }).parentElement!;
    expectToOpenBeside(within(part).getByRole("link"));
    expect(part.lastElementChild!.textContent).toBe(english.privacy);
    rerender(rules("en", false));
    expect(link()).toBeNull();
  });

  it.each(locales.map(({ code }) => code))("is named in the player's language, in one or a few words: %s", (code) => {
    const { privacy } = getAppStrings(code);
    expect(privacy).toMatch(/^\p{Lu}[\p{L} '’-]{3,30}$/u);
    render(rules(code));
    expectToOpenBeside(link(code));
  });
});
