// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BossArena } from "../../components/boss/BossArena";
import { bossArenaView, type ArenaViewer } from "../../lib/boss/bossArena";
import type { BossTickets } from "../../lib/boss/useBossTickets";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import type { WeeklyClaimView } from "../../lib/weekly/weeklyApi";
import { bossTickets } from "./tickets";
import { weeklyTasks, type TaskChanges } from "./weeklyTasks";

/** The Boss Arena as each player meets it: who the bosses are, the two challenges, and the one thing to do with each. */

const NOW = Date.parse("2026-12-22T10:00:00Z");
const RESET_AT = NOW + (4 * 86_400 + 6 * 3_600 + 12 * 60 + 40) * 1_000;
const audio = { play: vi.fn() };
const calls = { claim: vi.fn(), play: vi.fn(), close: vi.fn(), login: vi.fn(), balance: vi.fn(), playTicket: vi.fn() };

interface Shown {
  readonly viewer?: ArenaViewer;
  readonly tasks?: TaskChanges;
  readonly locale?: Locale;
  readonly tickets?: Partial<BossTickets>;
  readonly coins?: number | null;
}

const arena = ({ viewer = "account", tasks = {}, locale = "en", tickets = {}, coins = 1_000 }: Shown) => {
  const account = viewer === "account";
  return (
    <BossArena
      audio={audio}
      labels={getAppStrings(locale)}
      locale={locale}
      view={bossArenaView(viewer, account ? weeklyTasks(tasks) : null)}
      viewer={viewer}
      balance={account ? coins : null}
      resetAt={account ? RESET_AT : null}
      tickets={bossTickets(tickets)}
      origin={{ branch: null, wheel: null }}
      claim={calls.claim}
      onPlay={calls.play}
      onPlayTicket={calls.playTicket}
      onBalanceChange={calls.balance}
      onLogin={calls.login}
      onClose={calls.close}
    />
  );
};
const open = (shown: Shown = {}) => render(arena(shown));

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

describe("the tickets", () => {
  const ready = (starts: number | null, points = 4, tier: "silver" | "obsidian" = "silver"): Partial<BossTickets> => ({
    list: { kind: "ready", open: starts === null ? null : { id: "t1", tier, starts }, points }
  });
  const RICH = 200_000;
  const ticket = (name: "Silver" | "Obsidian"): HTMLElement => screen.getByRole("heading", { name: `${name} ticket` }).closest("li")!;
  const buttonOf = (name: "Silver" | "Obsidian") => within(ticket(name)).getByRole("button") as HTMLButtonElement;
  const dialog = () => screen.queryByRole("dialog");

  it("are not there on a server without them, nor before it has answered", () => {
    for (const kind of ["absent", "unknown"] as const) {
      open({ tickets: { list: { kind } } });
      expect(screen.queryByText("Tickets")).toBeNull();
      cleanup();
    }
  });

  /** The three titles of the ladder, as they are read, with a mark at the one that comes next. */
  const steps = () => within(screen.getByRole("list", { name: "Titles" })).getAllByRole("listitem").map((step) => `${step.textContent}${step.getAttribute("aria-current") === "step" ? " <" : ""}`);

  it("say what each costs, how long its game is, who attacks and what it can bring", () => {
    open({ tickets: ready(null), coins: RICH });
    expect(screen.getByText("Free to play, for coins.")).toBeTruthy();
    expect(screen.getByText("You pay coins and play for boss points.")).toBeTruthy();
    expect(ticket("Silver").textContent).toContain("20 rounds against the three bosses. Finish 1st to earn 1 boss point.");
    expect(buttonOf("Silver").textContent).toContain("25,000");
    expect(ticket("Obsidian").textContent).toContain("20 rounds, and all three bosses attack you. Finish 1st to earn 5 boss points.");
    expect(buttonOf("Obsidian").textContent).toContain("100,000");
  });

  it("say what the points are for before they are offered", () => {
    open({ tickets: ready(null), coins: RICH });
    const why = screen.getByText("Points are never spent. They unlock titles you can wear under your name at every table.");
    expect(why.compareDocumentPosition(ticket("Silver")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    [0, "1 more for the title “Boss Challenger”", ["Boss Challenger1 point + trophy on your player card <", "Boss Hunter10 points", "Boss Slayer50 points"]],
    [4, "6 more for the title “Boss Hunter”", ["Boss ChallengerEarned", "Boss Hunter10 points <", "Boss Slayer50 points"]],
    [10, "40 more for the title “Boss Slayer”", ["Boss ChallengerEarned", "Boss HunterEarned", "Boss Slayer50 points <"]],
    [60, "You have every boss title.", ["Boss ChallengerEarned", "Boss HunterEarned", "Boss SlayerEarned"]]
  ])("%i points stand on a ladder of three titles, with what is missing to the next", (points, next, ladder) => {
    open({ tickets: ready(null, points) });
    expect(screen.getByText(`Your boss points: ${points}`)).toBeTruthy();
    expect(screen.getByText(next)).toBeTruthy();
    expect(steps()).toEqual(ladder);
  });

  it("are bought only after the price and the balance after it were shown", async () => {
    const buy = vi.fn(async () => true);
    open({ tickets: { ...ready(null), buy }, coins: RICH });
    fireEvent.click(buttonOf("Obsidian"));
    expect(buy).not.toHaveBeenCalled();
    const asked = dialog()!;
    expect(asked.textContent).toContain("Obsidian ticket");
    expect(asked.textContent).toMatch(/Price100,000/u);
    expect(asked.textContent).toMatch(/Your balance after100,000/u);
    expect(asked.textContent).toContain("Finish 1st to earn 5 boss points.");
    expect(asked.textContent).toContain("The ticket is for one game. The coins are not returned, even if you win.");
    expect(asked.textContent).toContain("If you leave in the middle, you can start over once. Leave again, and the ticket is lost.");
    expect(asked.textContent).not.toContain("another window");
    await act(async () => fireEvent.click(within(asked).getByRole("button", { name: "Confirm · 100,000" })));
    expect(buy.mock.calls).toEqual([["obsidian"]]);
    expect(audio.play).toHaveBeenCalledWith("coinClaim");
    act(() => vi.advanceTimersByTime(1_000));
    expect(dialog()).toBeNull();
  });

  it("are not bought by the second click of a double click, by a held key, or by Cancel", () => {
    const buy = vi.fn(async () => true);
    open({ tickets: { ...ready(null), buy }, coins: RICH });
    fireEvent.click(buttonOf("Silver"));
    const confirm = within(dialog()!).getByRole("button", { name: "Confirm · 25,000" });
    fireEvent.click(confirm, { detail: 2 });
    expect(fireEvent.keyDown(confirm, { key: "Enter", repeat: true })).toBe(false);
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Cancel" }));
    expect(buy).not.toHaveBeenCalled();
  });

  it("say how many coins are missing, and cannot be pressed without them", () => {
    open({ tickets: ready(null), coins: 20_000 });
    expect(ticket("Silver").textContent).toContain("You need 5,000 more");
    expect(ticket("Obsidian").textContent).toContain("You need 80,000 more");
    expect([buttonOf("Silver").disabled, buttonOf("Obsidian").disabled]).toEqual([true, true]);
  });

  it("bought and not played yet: Play in place of the price, and the other one waits", () => {
    open({ tickets: ready(0), coins: RICH });
    expect(ticket("Silver").textContent).toContain("Paid. If you leave the game, you can start it over once.");
    expect(buttonOf("Silver").textContent).toBe("Play");
    expect(ticket("Obsidian").textContent).toContain("Play your open ticket first.");
    expect(buttonOf("Obsidian").disabled).toBe(true);
    fireEvent.click(buttonOf("Silver"));
    expect(calls.playTicket).toHaveBeenCalledTimes(1);
  });

  it("left once: Continue, with what one more leaving costs", () => {
    open({ tickets: ready(1), coins: RICH });
    expect(buttonOf("Silver").textContent).toBe("Continue");
    expect(ticket("Silver").textContent).toContain("You left this game. You can start it over once, from round 1. If you leave again, the ticket is lost.");
  });

  it("left twice: sold as if there had been none, and only the purchase tells of a game that may still be open", () => {
    open({ tickets: ready(null), coins: RICH });
    const plain = ticket("Silver").textContent;
    cleanup();
    open({ tickets: ready(2), coins: RICH });
    expect(ticket("Silver").textContent).toBe(plain);
    fireEvent.click(buttonOf("Obsidian"));
    expect(dialog()!.textContent).toContain("If the game of your last ticket is still open in another window, it will no longer count.");
  });

  it("lead a guest to signing in, and show the ladder without a count", () => {
    open({ viewer: "guest", tickets: { list: { kind: "guest" } } });
    expect(steps()).toHaveLength(3);
    fireEvent.click(buttonOf("Silver"));
    fireEvent.click(screen.getByRole("button", { name: "Create a free account to buy" }));
    expect(calls.login).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/^Your boss points/u)).toBeNull();
    expect(dialog()).toBeNull();
  });

  it("sell and start nothing while a result is on its way to the server", () => {
    open({ tickets: { ...ready(2), pending: true, result: { kind: "sending" } }, coins: RICH });
    expect(screen.getByText("Your result is saved. It is sent as soon as there is a connection.")).toBeTruthy();
    expect([buttonOf("Silver").disabled, buttonOf("Obsidian").disabled]).toEqual([true, true]);
  });

  it("let no other game begin while theirs is about to", () => {
    open({ tickets: { ...ready(1), busy: "start" }, coins: RICH });
    expect(buttonOf("Silver").disabled).toBe(true);
    for (const rounds of [30, 50]) expect((within(challenge(rounds)).getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("that did not load say so, and can be asked for again", () => {
    const load = vi.fn(async () => undefined);
    open({ tickets: { list: { kind: "failed" }, load } });
    expect(screen.getByRole("alert").textContent).toBe("The tickets didn't load.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["noAnswer", "No answer from the server. Try again: nothing is paid for or used up twice."],
    ["notStarted", "The game didn't start, and no start was used up. Try again."],
    ["alreadyOpen", "You already have an open ticket."],
    ["signedOut", "Your session has ended. Log in again."],
    ["limited", "Too many attempts. Please wait and try again."],
    ["other", "Something went wrong. Please try again."]
  ] as const)("refused (%s) say why", (problem, words) => {
    open({ tickets: { ...ready(null), problem } });
    expect(screen.getByRole("alert").textContent).toBe(words);
  });

  it.each([
    [{ kind: "won", awarded: 1, points: 1, trophy: true }, ["+1 boss point", "New trophy on your player card", "New title: “Boss Challenger”", "Put it on in the Store: Identity → Titles"]],
    [{ kind: "won", awarded: 5, points: 12, trophy: false }, ["+5 boss points", "New title: “Boss Hunter”", "Put it on in the Store: Identity → Titles"]],
    [{ kind: "won", awarded: 5, points: 20, trophy: false }, ["+5 boss points", "30 more for the title “Boss Slayer”"]],
    [{ kind: "won", awarded: 5, points: 60, trophy: false }, ["+5 boss points"]],
    [{ kind: "noPoints" }, ["No boss points this time: only 1st place earns them."]],
    [{ kind: "notCounted" }, ["This ticket had already ended, so this game didn't count."]]
  ] as const)("tell what the last game brought: %o", (result, lines) => {
    open({ tickets: { ...ready(null), result } });
    const said = screen.getByRole("status");
    expect([...said.children].map((line) => line.textContent?.trim())).toEqual(lines);
    expect(said.textContent).not.toMatch(/coin/iu);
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
  open({ locale: code, tickets: { list: { kind: "ready", open: { id: "t1", tier: "silver", starts: 1 }, points: 4 }, result: { kind: "won", awarded: 1, points: 1, trophy: true } } });
  expect(document.body.textContent).not.toMatch(/[{}]|undefined/u);
});
