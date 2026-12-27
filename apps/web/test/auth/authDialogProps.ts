import { vi } from "vitest";

import type { AuthDialogProps } from "../../components/auth/AuthDialog";
import type { AuthResult, TokenUser } from "../../lib/auth/authApi";
import { en } from "../../lib/locales/en";
import { PUBLIC_KEY } from "../publicKey";

/** The window of an account named Marta, where nothing answers but what a test gives. */
export function authDialogProps(overrides: Partial<AuthDialogProps> = {}): AuthDialogProps {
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

/** The server's yes to somebody who registers or logs in. */
export const ACCEPTED: AuthResult<TokenUser> = { ok: true, data: { token: "t", user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" } } };

/** The same window for a guest. */
export const guestDialogProps = (overrides: Partial<AuthDialogProps> = {}): AuthDialogProps => authDialogProps({ status: "anonymous", user: null, ...overrides });
