// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BossArena } from "../../components/boss/BossArena";
import { bossArenaView, type ArenaViewer } from "../../lib/boss/bossArena";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import type { WeeklyClaimView } from "../../lib/weekly/weeklyApi";
import { weeklyTasks, type TaskChanges } from "./weeklyTasks";

/** The Boss Arena as each player meets it: who the bosses are, the two challenges, and the one thing to do with each. */

const NOW = Date.parse("2026-12-22T10:00:00Z");
const RESET_AT = NOW + (4 * 86_400 + 6 * 3_600 + 12 * 60 + 40) * 1_000;
const audio = { play: vi.fn() };
const calls = { claim: vi.fn(), play: vi.fn(), close: vi.fn(), login: vi.fn(), balance: vi.fn() };

function open({ viewer = "account", tasks = {}, locale = "en" }: { viewer?: ArenaViewer; tasks?: TaskChanges; locale?: Locale } = {}) {
  const account = viewer === "account";
  render(
    <BossArena
      audio={audio}
      labels={getAppStrings(locale)}
      locale={locale}
      view={bossArenaView(viewer, account ? weeklyTasks(tasks) : null)}
      viewer={viewer}
      balance={account ? 1_000 : null}
      resetAt={account ? RESET_AT : null}
      origin={{ branch: null, wheel: null }}
      claim={calls.claim}
      onPlay={calls.play}
      onBalanceChange={calls.balance}
      onLogin={calls.login}
      onClose={calls.close}
    />
  );
}

/** A challenge by the rounds it is played over. */
const challenge = (rounds: number): HTMLElement => {
  const found = screen.getAllByRole("listitem").find((item) => item.textContent?.includes(`in ${rounds} rounds`));
  if (found === undefined) throw new Error(`no challenge of ${rounds} rounds`);
  return found;
};
const buttonsOf = (rounds: number) => within(challenge(rounds)).queryAllByRole("button").map((button) => button.textContent);

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  audio.play.mockReset();
  for (const call of Object.values(calls)) call.mockReset();
});

describe("the Boss Arena", () => {
  it("introduces the three bosses and the two challenges with their rewards", () => {
    open();
    expect(screen.getByRole("region", { name: "Boss Arena" })).toBeTruthy();
    for (const [name, about] of [
      ["The Architect", "Bids exactly what it can take, and takes it."],
      ["The Warden", "Plays to break your bid, even at its own cost."],
      ["The Raider", "Attacks. Loves to waste your best tiles."]
    ] as const) {
      expect(screen.getByRole("heading", { name })).toBeTruthy();
      expect(screen.getByText(about)).toBeTruthy();
    }
    expect(challenge(30).textContent).toContain("Beat the bosses");
    expect(challenge(30).textContent).toContain("150,000");
    expect(challenge(50).textContent).toContain("Long battle");
    expect(challenge(50).textContent).toContain("400,000");
  });

  it("starts each challenge over its own rounds", () => {
    open();
    expect([buttonsOf(30), buttonsOf(50)]).toEqual([["Play"], ["Play"]]);
    fireEvent.click(within(challenge(50)).getByRole("button"));
    expect(calls.play).toHaveBeenCalledWith(50);
  });

  it("counts down to the next challenges, second by second", () => {
    open();
    expect(screen.getByText("New ones in 4d 06:12:40")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText("New ones in 4d 06:12:39")).toBeTruthy();
  });

  it("shows how far each challenge is, one going on still played", () => {
    open({ tasks: { boss30: { progress: 1, threshold: 3 } } });
    expect(within(challenge(30)).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    expect(challenge(30).textContent).toContain("1/3");
    expect(challenge(50).textContent).toContain("0/1");
    expect(buttonsOf(30)).toEqual(["Play"]);
  });

  it("shows a paid challenge as claimed, with nothing to press", () => {
    open({ tasks: { boss30: { progress: 1, claimed: true } } });
    expect(within(challenge(30)).getByText("Claimed")).toBeTruthy();
    expect(buttonsOf(30)).toEqual([]);
  });

  it("lets a guest play, with no countdown and no progress, and leads to signing in", () => {
    open({ viewer: "guest" });
    expect([buttonsOf(30), buttonsOf(50)]).toEqual([["Play"], ["Play"]]);
    expect(screen.queryByText(/New ones in/u)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to earn these coins" }));
    expect(calls.login).toHaveBeenCalledTimes(1);
  });

  it("asks nobody to sign in while the session is still on its way", () => {
    open({ viewer: "loading" });
    expect(screen.queryByRole("button", { name: "Sign in to earn these coins" })).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("the reward", () => {
  const WON = { boss30: { progress: 1, claimable: true } } as const;
  const answer = (awarded: number): WeeklyClaimView => ({ awarded, balance: 151_000, alreadyClaimed: awarded === 0, state: weeklyTasks() });
  const press = () => fireEvent.click(within(challenge(30)).getByRole("button", { name: "Claim" }));

  it("is asked for once however often it is pressed, and its coins are shown and heard", async () => {
    let arrive: (view: WeeklyClaimView) => void = () => undefined;
    calls.claim.mockReturnValue(new Promise<WeeklyClaimView>((resolve) => (arrive = resolve)));
    open({ tasks: WON });
    const button = within(challenge(30)).getByRole("button", { name: "Claim" });
    act(() => {
      button.click();
      button.click();
    });
    press();
    expect(calls.claim.mock.calls).toEqual([["boss30"]]);
    await act(async () => arrive(answer(150_000)));
    expect(calls.balance.mock.calls).toEqual([[151_000]]);
    expect(audio.play.mock.calls).toEqual([["uiClick"], ["coinClaim"]]);
  });

  it("claimed in another tab is told without coins and without a problem", async () => {
    calls.claim.mockResolvedValue(answer(0));
    open({ tasks: WON });
    await act(async () => press());
    expect(calls.balance).toHaveBeenCalledWith(151_000);
    expect(audio.play).not.toHaveBeenCalledWith("coinClaim");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("that does not get through says so and can be asked for again", async () => {
    calls.claim.mockResolvedValue(null);
    open({ tasks: WON });
    await act(async () => press());
    expect(screen.getByRole("alert").textContent).toBe("Could not claim right now. Try again.");
    await act(async () => press());
    expect(calls.claim).toHaveBeenCalledTimes(2);
    expect(calls.balance).not.toHaveBeenCalled();
  });
});

describe("the ways out of the arena", () => {
  it("closes on Escape and by the wheel", () => {
    open();
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Back to the lobby" }));
    expect(calls.close).toHaveBeenCalledTimes(2);
  });

  it("leaves Escape to a dialog open over it", () => {
    open();
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    fireEvent.keyDown(document.body, { key: "Escape" });
    dialog.remove();
    expect(calls.close).not.toHaveBeenCalled();
  });

  it("takes the focus as it opens", () => {
    open();
    expect(screen.getByRole("region", { name: "Boss Arena" }).contains(document.activeElement)).toBe(true);
  });
});

// The other tournament of the lobby is called by the week: the arena never is.
it("names no week in English", () => {
  open();
  expect(document.body.textContent).not.toMatch(/week/iu);
});

it.each(locales.map(({ code }) => code))("has every text filled in %s", (code) => {
  open({ locale: code });
  expect(document.body.textContent).not.toMatch(/[{}]|undefined/u);
});
