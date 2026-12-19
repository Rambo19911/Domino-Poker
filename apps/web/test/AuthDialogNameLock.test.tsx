// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthDialog, type AuthDialogProps } from "../components/auth/AuthDialog";
import { en } from "../lib/locales/en";

afterEach(cleanup);

function props(overrides: Partial<AuthDialogProps> = {}): AuthDialogProps {
  return {
    labels: en,
    locale: "en",
    status: "authenticated",
    user: { id: "u1", username: "Marta", avatar: "avatar-01" },
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    getToken: vi.fn(() => "token"),
    balance: 0,
    onBalanceChange: vi.fn(),
    onClose: vi.fn(),
    ...overrides
  };
}

describe("the name while the account plays in the cup", () => {
  it("cannot be changed, and the field says why", () => {
    render(<AuthDialog {...props({ usernameLocked: "Your name can't change while you're playing in the cup." })} />);
    const field = screen.getByRole("textbox", { name: /username/i }) as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(screen.getByText("Your name can't change while you're playing in the cup.")).toBeTruthy();
  });

  it("can be changed otherwise", () => {
    render(<AuthDialog {...props()} />);
    expect((screen.getByRole("textbox", { name: /username/i }) as HTMLInputElement).disabled).toBe(false);
  });
});
