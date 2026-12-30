// @vitest-environment happy-dom
import type { LoadoutChoice } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthDialog } from "../components/auth/AuthDialog";
import type { AuthUser } from "../lib/auth/authApi";
import { getAppStrings, type Locale } from "../lib/i18n";
import { usePlayerStore } from "../lib/store/usePlayerStore";
import { PUBLIC_KEY } from "./publicKey";

const user: AuthUser = { id: "u1", publicKey: PUBLIC_KEY, username: "Rihards", avatar: "avatar-01" };
const getToken = (): string => "test-token";
const applyBalance = vi.fn();
const openStore = vi.fn();
const click = vi.fn();

/** The server's side of the account. */
let owned: string[];
let worn: LoadoutChoice;
let broken: "nothing" | "read" | "put";

function Profile({ signedIn = true, locale = "en" }: { readonly signedIn?: boolean; readonly locale?: Locale }) {
  const session = { status: signedIn ? "authenticated" : "anonymous", user: signedIn ? user : null } as const;
  const store = usePlayerStore({ ...session, getToken, applyBalance });
  return (
    <AuthDialog
      labels={getAppStrings(locale)}
      locale={locale}
      {...session}
      register={vi.fn()}
      login={vi.fn()}
      logout={vi.fn()}
      updateProfile={vi.fn()}
      uploadAvatar={vi.fn()}
      getToken={getToken}
      store={store}
      onOpenStore={openStore}
      onClose={vi.fn()}
      playClick={click}
    />
  );
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function press(element: HTMLElement): Promise<void> {
  act(() => void fireEvent.click(element));
  await settle();
}

async function openThemes(locale: Locale = "en"): Promise<void> {
  render(<Profile locale={locale} />);
  await press(screen.getByRole("tab", { name: getAppStrings(locale).personalization }));
}

const theme = (name: string): HTMLInputElement => screen.getByRole<HTMLInputElement>("radio", { name });
const themes = (): string[] => screen.getAllByRole<HTMLInputElement>("radio").map((radio) => `${radio.labels?.[0]?.textContent}${radio.checked ? " (on)" : ""}`);

beforeEach(() => {
  owned = [];
  worn = {};
  broken = "nothing";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (broken === "read") return Response.json({}, { status: 500 });
      if (url.endsWith("/store/owned")) return Response.json({ owned });
      if (init.method === "PUT") {
        if (broken === "put") return Response.json({}, { status: 500 });
        worn = (JSON.parse(String(init.body)) as { loadout: LoadoutChoice }).loadout;
      }
      return Response.json({ loadout: worn, public: {}, saved: true });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const mock of [applyBalance, openStore, click]) mock.mockReset();
});

describe("the themes in the profile", () => {
  it("are not there for a guest", () => {
    render(<Profile signedIn={false} />);
    expect(screen.queryByRole("tab", { name: "Personalization" })).toBeNull();
  });

  it("are only the standard one for who owns none: nothing is sold here", async () => {
    await openThemes();
    expect(themes()).toEqual(["Default (on)"]);
    expect(screen.queryByRole("button", { name: /Buy/u })).toBeNull();
  });

  it("are the ones owned, with the one the account wears picked", async () => {
    owned = ["theme.bubbles", "back.obsidian-hex", "theme.rain"];
    worn = { theme: "theme.rain" };
    await openThemes();
    expect(themes()).toEqual(["Default", "Rain Drops (on)", "Bubbles"]);
  });

  it("have a season's among them once it is earned, by its own name, and none of the other three", async () => {
    owned = ["theme.rain", "reward.theme.winter"];
    worn = { theme: "reward.theme.winter" };
    await openThemes();
    expect(themes()).toEqual(["Default", "Rain Drops", "Winter (on)"]);
    await press(theme("Rain Drops"));
    await press(theme("Winter"));
    expect(worn).toEqual({ theme: "reward.theme.winter" });
  });

  it("have Crystal Cave among them for who is in a team that has it, and for nobody else", async () => {
    owned = ["theme.rain", "reward.back.frozen-crest", "reward.theme.crystal-cave"];
    await openThemes();
    expect(themes()).toEqual(["Default (on)", "Rain Drops", "Crystal Cave"]);
    await press(theme("Crystal Cave"));
    expect(worn).toEqual({ theme: "reward.theme.crystal-cave" });
    cleanup();
    [owned, worn] = [["theme.rain", "reward.back.frozen-crest"], {}];
    await openThemes();
    expect(themes()).toEqual(["Default (on)", "Rain Drops"]);
  });

  it("are chosen for the account, and the rest of what is worn stays", async () => {
    owned = ["theme.rain"];
    worn = { frame: "frame.clockwork" };
    await openThemes();
    await press(theme("Rain Drops"));
    expect(themes()).toEqual(["Default", "Rain Drops (on)"]);
    expect(worn).toEqual({ frame: "frame.clockwork", theme: "theme.rain" });
    expect(click).toHaveBeenCalled();
    await press(theme("Default"));
    expect(worn).toEqual({ frame: "frame.clockwork" });
  });

  it("go back to the one before, and say so, when the choice is not saved", async () => {
    owned = ["theme.rain"];
    broken = "put";
    await openThemes();
    await press(theme("Rain Drops"));
    expect(themes()).toEqual(["Default (on)", "Rain Drops"]);
    expect(screen.getByRole("alert").textContent).toBe("That didn't save. Try again.");
    broken = "nothing";
    await press(theme("Rain Drops"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can be asked for again when they did not load", async () => {
    owned = ["theme.rain"];
    broken = "read";
    await openThemes();
    expect(screen.queryByRole("radio")).toBeNull();
    broken = "nothing";
    await press(screen.getByRole("button", { name: "Try again" }));
    expect(themes()).toEqual(["Default (on)", "Rain Drops"]);
  });

  it.each([
    ["en", "More in the Store"],
    ["lv", "Vairāk veikalā"]
  ] as const)("lead to the store for more (%s)", async (locale, name) => {
    await openThemes(locale);
    await press(screen.getByRole("button", { name }));
    expect(openStore).toHaveBeenCalledTimes(1);
  });
});
