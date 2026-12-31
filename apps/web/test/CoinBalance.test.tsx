// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CoinBalance } from "../components/CoinBalance";
import { LobbyProfile } from "../components/auth/LobbyProfile";
import type { AuthUser } from "../lib/auth/authApi";
import { getAppStrings } from "../lib/i18n";
import { PUBLIC_KEY } from "./publicKey";

afterEach(cleanup);

const t = getAppStrings("en");
const user: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "Rihards", avatar: "avatar-01", avatarVersion: 1 };

describe("CoinBalance", () => {
  it("renders the value (formatted) with a coin icon and an accessible label", () => {
    const { container } = render(<CoinBalance value={5000} label="Gold balance" localeCode="en" />);
    expect(container.querySelector(".coinBalanceValue")?.textContent).toBe("5,000");
    expect(container.querySelector("img.coinBalanceIcon")).not.toBeNull();
    expect(container.querySelector(".coinBalance")?.getAttribute("aria-label")).toBe(
      "Gold balance: 5000"
    );
  });
});

it("counts up from what was there, and never from less: a frame can be older than the change", () => {
  let draw: FrameRequestCallback = () => undefined;
  vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) => ((draw = next), 1));
  const purse = (value: number) => <CoinBalance value={value} label="Gold balance" localeCode="en" />;
  const { container, rerender } = render(purse(5_000));
  rerender(purse(10_000));
  act(() => draw(performance.now() - 12));
  expect(container.querySelector(".coinBalanceValue")?.textContent).toBe("5,000");
  act(() => draw(performance.now() + 600));
  expect(container.querySelector(".coinBalanceValue")?.textContent).toBe("10,000");
  vi.unstubAllGlobals();
});

describe("LobbyProfile gold balance", () => {
  it("shows the balance under the profile when authenticated", () => {
    const { container } = render(
      <LobbyProfile labels={t} status="authenticated" user={user} balance={5000} onOpen={() => {}} />
    );
    const balance = container.querySelector(".lobbyProfileBalance");
    expect(balance).not.toBeNull();
    expect(balance?.querySelector(".coinBalanceValue")?.textContent).toBe("5,000");
  });

  it("writes it in the game's language, whatever the browser's", () => {
    const written = (["en", "lv", "de"] as const).map((locale) => {
      const { container } = render(<LobbyProfile labels={getAppStrings(locale)} status="authenticated" user={user} balance={1_234_567} onOpen={() => {}} />);
      return container.querySelector(".coinBalanceValue")?.textContent?.replace(/\s/gu, " ");
    });
    expect(written).toEqual(["1,234,567", "1 234 567", "1.234.567"]);
  });

  it("omits the balance when it is not yet loaded (null)", () => {
    const { container } = render(
      <LobbyProfile labels={t} status="authenticated" user={user} balance={null} onOpen={() => {}} />
    );
    expect(container.querySelector(".lobbyProfileBalance")).toBeNull();
  });

  it("renders nothing for anonymous users (no profile, no balance)", () => {
    const { container } = render(
      <LobbyProfile labels={t} status="anonymous" user={null} balance={5000} onOpen={() => {}} />
    );
    expect(container.querySelector(".lobbyProfile")).toBeNull();
  });
});
