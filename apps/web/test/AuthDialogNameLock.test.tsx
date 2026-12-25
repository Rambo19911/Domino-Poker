// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthDialog, type AuthDialogProps } from "../components/auth/AuthDialog";
import { en } from "../lib/locales/en";
import { PUBLIC_KEY } from "./publicKey";

afterEach(cleanup);

function props(overrides: Partial<AuthDialogProps> = {}): AuthDialogProps {
  return {
    labels: en,
    locale: "en",
    status: "authenticated",
    user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" },
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    getToken: vi.fn(() => "token"),
    store: { status: "ready", owned: [], worn: null, buying: null, load: vi.fn(), buy: vi.fn(), wear: vi.fn(), buySet: vi.fn(), wearAll: vi.fn() },
    onOpenStore: vi.fn(),
    onClose: vi.fn(),
    ...overrides
  };
}

describe("the name while the account plays in the cup", () => {
  it("cannot be changed, and the field says why", () => {
    render(<AuthDialog {...props({ usernameLocked: "Your name can't change while you're playing in the challenge." })} />);
    const field = screen.getByRole("textbox", { name: /username/i }) as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(screen.getByText("Your name can't change while you're playing in the challenge.")).toBeTruthy();
  });

  it("can be changed otherwise", () => {
    render(<AuthDialog {...props()} />);
    expect((screen.getByRole("textbox", { name: /username/i }) as HTMLInputElement).disabled).toBe(false);
  });

  it("says why when the server refuses a new name the cup holds frozen", async () => {
    const updateProfile = vi.fn(() => Promise.resolve({ ok: false as const, status: 409, error: "username_frozen" }));
    render(<AuthDialog {...props({ updateProfile })} />);
    fireEvent.change(screen.getByRole("textbox", { name: /username/i }), { target: { value: "Marta2" } });
    fireEvent.submit(screen.getByRole("textbox", { name: /username/i }).closest("form")!);
    expect(updateProfile).toHaveBeenCalledWith({ username: "Marta2", avatar: "avatar-01" });
    expect(await screen.findByText("Your name can't change while you're playing in the challenge.")).toBeTruthy();
  });
});
