// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContactForm } from "../components/ContactForm";
import { getAppStrings } from "../lib/i18n";

const labels = getAppStrings("en");
const email = (): HTMLInputElement => screen.getByLabelText(labels.contactEmailLabel);
const message = (): HTMLTextAreaElement => screen.getByLabelText(labels.contactMessageLabel);
const discard = (): HTMLButtonElement => screen.getByRole("button", { name: "Discard" });

beforeEach(() => {
  // Less motion: the letter is emptied and sent without its way to the bin or over the window.
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<ContactForm labels={labels} locale="en" />);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the letter to the developer", () => {
  it("has nothing to discard until something is written, and is empty after it", () => {
    expect(discard().disabled).toBe(true);
    fireEvent.change(email(), { target: { value: "nora@example.com" } });
    fireEvent.change(message(), { target: { value: "The tiles look great." } });
    fireEvent.click(discard());
    expect([email().value, message().value]).toEqual(["", ""]);
    expect(discard().disabled).toBe(true);
  });

  it("is sent as it was written, and says so", async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetched);
    fireEvent.change(email(), { target: { value: "nora@example.com" } });
    fireEvent.change(message(), { target: { value: "The tiles look great." } });
    fireEvent.click(screen.getByRole("button", { name: labels.contactSend }));
    await waitFor(() => expect(screen.getByText(labels.contactSuccess)).toBeTruthy());
    expect(JSON.parse(String(fetched.mock.calls[0]?.[1].body))).toMatchObject({ email: "nora@example.com", message: "The tiles look great." });
    expect(message().value).toBe("");
  });

  it("keeps what was written when it is too short to be sent", () => {
    fireEvent.change(email(), { target: { value: "nora@example.com" } });
    fireEvent.change(message(), { target: { value: "Hi" } });
    fireEvent.submit(message().closest("form")!);
    expect(screen.getByRole("alert").textContent).toBe(labels.contactValidation);
    expect(message().value).toBe("Hi");
  });
});
