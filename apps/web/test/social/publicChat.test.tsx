// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpChatFeed } from "../../components/mp/MpChatFeed";
import { getAppStrings } from "../../lib/i18n";

/** The chats of the lobby and of tables have the same sign as a talk, and their words alone go to the public route. */

const labels = getAppStrings("lv");
const asked = vi.fn<(address: string, init: RequestInit) => Promise<Response>>();
const sign = (): HTMLButtonElement => screen.getByRole("button", { name: labels.mpTranslateMessage });
const press = (): Promise<void> => act(async () => void fireEvent.click(sign()));

beforeEach(() => {
  asked.mockReset();
  vi.stubGlobal("fetch", asked);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<MpChatFeed labels={labels} lines={[{ id: "a", author: "Marta", text: "my friend" }]} empty="-" />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the sign that translates in a public chat", () => {
  it("asks the public route for the words in the reader's language, and rests until it is answered", async () => {
    let answer: (response: Response) => void = () => undefined;
    asked.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await press();
    expect(sign().disabled).toBe(true);
    const [address, { body }] = asked.mock.calls[0]!;
    expect(address).toMatch(/\/chat\/translate$/u);
    expect(JSON.parse(body as string)).toEqual({ text: "my friend", targetLanguage: "lv" });
    await act(async () => answer(Response.json({ translatedText: "mans draugs" })));
    expect(sign().disabled).toBe(false);
    expect(screen.getByRole("listitem").textContent).toContain("mans draugs");
  });

  it("says that it failed, and can be pressed again", async () => {
    asked.mockResolvedValueOnce(Response.json({}, { status: 503 })).mockResolvedValueOnce(Response.json({ translatedText: "mans draugs" }));
    await press();
    expect(screen.getByRole("listitem").textContent).toContain(labels.mpTranslationFailed);
    await press();
    expect(screen.getByRole("listitem").textContent).toContain("mans draugs");
  });
});
