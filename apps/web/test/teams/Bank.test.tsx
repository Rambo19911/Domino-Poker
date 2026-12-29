// @vitest-environment happy-dom
import { WALLET_LIMIT, type MyTeam } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { teamTexts } from "../../lib/teams/texts";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { asLeader, asMember } from "./answers";
import { askPurse, openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** The bank of the team, as the players see it: what is in it, and what each reads before they put coins of theirs into it. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const TEAM = asMember().teamId;

const openAs = (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", balance: 50_000, ...setup });
};
const bank = (): HTMLElement => screen.getByRole("region", { name: t("bank") });
const sum = (): string => bank().querySelector(".tmBankSum")!.textContent!;
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const button = (name: string | RegExp): HTMLElement => within(window()).getByRole("button", { name });
const window = (): HTMLElement => screen.getByRole("dialog", { name: t("depositTitle") });
const isOpen = (): boolean => screen.queryByRole("dialog") !== null && !screen.getByRole("dialog", { hidden: true }).hasAttribute("inert");
const openDeposit = (): void => press(within(bank()).getByRole("button", { name: t("deposit") }));
const field = (): HTMLInputElement => within(window()).getByRole("textbox", { name: t("amount") });
const type = (value: string): void => act(() => void fireEvent.change(field(), { target: { value } }));
/** The two lines under the field: what they have, and what stays with them. */
const lines = (): readonly string[] => [...window().querySelectorAll("dl > div")].map((line) => line.textContent!);
const said = (): string | null => within(window()).queryByRole("alert")?.textContent ?? null;
const deposits = (): readonly unknown[] => server.came.filter(({ path }) => path === "deposit").map(({ body }) => body.amount);

const TOO_NEW = { days: { done: 3, needed: 5 }, games: { done: 12, needed: 20 } };

beforeEach(() => {
  startServer();
  stubSockets();
  play.mockReset();
  askPurse.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("an account that may not deposit yet", () => {
  it("sees how many days and games are missing, and not an error", async () => {
    await openAs(asMember({ depositNeeds: TOO_NEW }));
    openDeposit();
    expect(within(window()).getByText("Your account is still too new for this")).toBeTruthy();
    const bars = within(window()).getAllByRole("progressbar");
    expect(bars.map((bar) => [bar.getAttribute("aria-label"), bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")])).toEqual([
      ["3 of 5 days", "3", "5"],
      ["12 of 20 online games", "12", "20"]
    ]);
    expect(said()).toBeNull();
    // There is nothing to press but the way out.
    expect(within(window()).getAllByRole("button")).toEqual([within(window()).getByRole("button", { name: labels.close })]);
    expect(within(window()).queryByRole("textbox")).toBeNull();
  });

  it("is told the same when only the server knows it", async () => {
    await openAs(asMember());
    openDeposit();
    type("1000");
    server.fates = [{ refused: { error: "not_ready", notReady: TOO_NEW } }];
    press(button("Deposit 1,000"));
    await settle();
    expect(within(window()).getAllByRole("progressbar").map((bar) => bar.getAttribute("aria-label"))).toEqual(["3 of 5 days", "12 of 20 online games"]);
    expect(said()).toBeNull();
  });

  it("can deposit in the same window as soon as nothing is missing any more", async () => {
    await openAs(asMember({ depositNeeds: TOO_NEW }), { isOnLine: true });
    openDeposit();
    server.mine = asMember();
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "members", applicant: null }));
    await settle(200);
    expect(within(window()).queryAllByRole("progressbar")).toEqual([]);
    expect(field().value).toBe("");
  });
});

describe("the bank", () => {
  it("has the sum of the server, for a member and for the leader", async () => {
    await openAs(asMember({ bank: 18_450_000 }));
    expect(sum()).toBe("18,450,000");
    cleanup();
    await openAs(asLeader({ bank: 999_999_999_999 }));
    expect(sum()).toBe("999,999,999,999");
  });

  it("shows other coins as soon as the server says so", async () => {
    await openAs(asMember({ bank: 0 }));
    expect(sum()).toBe("0");
    openDeposit();
    type("700");
    server.mine = asMember({ bank: 1_950 });
    press(button("Deposit 700"));
    await settle();
    // Somebody else has put in more meanwhile: it is not worked out here.
    expect(sum()).toBe("1,950");
  });
});

describe("the sum", () => {
  /** What the elements were asked to do. */
  const beats = vi.fn();

  beforeEach(() => {
    beats.mockReset();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    Object.assign(HTMLElement.prototype, { animate: beats });
  });
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
    delete document.documentElement.dataset.themeMotion;
  });

  async function changeTo(coins: number): Promise<void> {
    server.mine = asMember({ bank: coins });
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "bank", applicant: null }));
    await settle(200);
  }

  it("gives a beat when it changes, not when it comes or stays", async () => {
    await openAs(asMember({ bank: 700 }), { isOnLine: true });
    await changeTo(700);
    expect(beats).not.toHaveBeenCalled();
    await changeTo(900);
    expect(beats).toHaveBeenCalledTimes(1);
    // It counts there, and ends at what the server said.
    await settle(900);
    expect(sum()).toBe("900");
  });

  it("stands still where less motion is wanted", async () => {
    await openAs(asMember({ bank: 700 }), { isOnLine: true });
    document.documentElement.dataset.themeMotion = "static";
    await changeTo(900);
    expect(beats).not.toHaveBeenCalled();
  });

  it("of nothing leaves the safe dark until the first coins come, in the window of a deposit too", async () => {
    await openAs(asMember({ bank: 0 }), { isOnLine: true });
    const areDark = (): readonly boolean[] => [...document.querySelectorAll(".tmBank > .tmSafe, .tmAmount .tmSafe")].map((safe) => safe.hasAttribute("data-empty"));
    openDeposit();
    expect(areDark()).toEqual([true, true]);
    await changeTo(1);
    expect(areDark()).toEqual([false, false]);
  });
});

describe("a deposit", () => {
  it("says what is given, what stays, and whose it is then, before it can be pressed", async () => {
    await openAs(asMember());
    openDeposit();
    // Nothing is chosen for them.
    expect(field().value).toBe("");
    const go = button(t("deposit"));
    expect(go.getAttribute("aria-disabled")).toBe("true");
    press(go);
    expect(server.came).toEqual([]);

    press(button("10,000"));
    expect(field().value).toBe("10,000");
    expect(lines()).toEqual(["You have50,000", "Left after40,000"]);
    const ready = button("Deposit 10,000");
    // Whoever hears the page is told all of it at the button itself.
    const told = ready.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
    expect(told.join(" ")).toBe(`You have50,000Left after40,000 ${t("depositStays")}`);

    server.mine = asMember({ bank: 11_000 });
    press(ready);
    await settle();
    expect(server.came).toEqual([{ path: "deposit", token: expect.any(String), body: { teamId: TEAM, amount: 10_000, pressId: expect.any(String) } }]);
    expect(isOpen()).toBe(false);
    expect(sum()).toBe("11,000");
    expect(play.mock.calls.every(([sound]) => sound === "uiClick")).toBe(true);
  });

  it("offers round amounts the player has, and all of it", async () => {
    const offered = (): readonly string[] => within(within(window()).getByRole("group", { name: t("amount") })).getAllByRole("button").map(({ textContent }) => textContent!);
    for (const [balance, amounts] of [
      [23_640_000, ["1,000,000", "5,000,000", "10,000,000"]],
      [8_750_000, ["500,000", "1,000,000", "5,000,000"]],
      [43_000, ["1,000", "5,000", "10,000"]],
      [50_000, ["5,000", "10,000", "50,000"]],
      [7, ["1", "5"]]
    ] as const) {
      await openAs(asMember(), { balance });
      openDeposit();
      expect(offered()).toEqual(amounts);
      press(button(t("all")));
      expect(field().value).toBe(balance.toLocaleString("en-GB"));
      expect(lines()[1]).toBe("Left after0");
      cleanup();
    }
  });

  it("of nothing is not offered to who has no coins", async () => {
    await openAs(asMember(), { balance: 0 });
    openDeposit();
    expect(within(window()).queryByRole("group")).toBeNull();
    press(button(t("all")));
    expect(button(t("deposit")).getAttribute("aria-disabled")).toBe("true");
  });

  it("waits for the player's own coins to be known", async () => {
    await openAs(asMember(), { balance: null });
    openDeposit();
    type("500");
    expect(button("Deposit 500").getAttribute("aria-disabled")).toBe("true");
    expect(within(window()).queryByText(/more than there is/u)).toBeNull();
    expect(lines()).toEqual(["You have", "Left after"]);
  });

  it("of more than the player has says how much too much it is, and goes nowhere", async () => {
    await openAs(asMember());
    openDeposit();
    type("50001");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(field().getAttribute("aria-describedby")!)!.textContent).toBe("1 more than there is");
    press(button("Deposit 50,001"));
    expect(server.came).toEqual([]);
    type("50000");
    expect(field().getAttribute("aria-invalid")).toBeNull();
    press(button("Deposit 50,000"));
    await settle();
    expect(deposits()).toEqual([50_000]);
  });

  it("is never more than one press can move, however full the purse is", async () => {
    await openAs(asMember(), { balance: WALLET_LIMIT + 100 });
    openDeposit();
    press(button(t("all")));
    expect(field().value).toBe("2,000,000,000");
    type("99999999999999");
    expect(field().value).toBe("9,999,999,999");
  });

  it("is typed as a number, whatever else is typed with it", async () => {
    await openAs(asMember());
    openDeposit();
    for (const [typed, shown] of [["12 5oo", "125"], ["007", "7"], ["-40", "40"], ["abc", ""], ["0", ""]] as const) {
      type(typed);
      expect(field().value).toBe(shown);
    }
  });

  it("leaves the cursor behind the digit that was typed", async () => {
    await openAs(asMember());
    openDeposit();
    type("12345");
    // A 9 behind the 2.
    act(() => {
      const input = field();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "129,345");
      input.setSelectionRange(3, 3);
      fireEvent.input(input);
    });
    expect([field().value, field().selectionStart]).toEqual(["129,345", 3]);
    act(() => {
      const input = field();
      // The comma was deleted from behind: the next press of the key meets a digit.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "12934");
      input.setSelectionRange(2, 2);
      fireEvent.input(input);
    });
    expect([field().value, field().selectionStart]).toEqual(["12,934", 2]);
  });

  it("pressed twice, or whose answer was lost, is paid once", async () => {
    await openAs(asMember());
    openDeposit();
    type("100");
    server.slow = [200];
    press(button("Deposit 100"));
    const busy = button("Deposit 100");
    expect([busy.getAttribute("aria-busy"), busy.hasAttribute("disabled")]).toEqual(["true", false]);
    press(busy);
    await settle(600);
    expect([deposits(), server.bank, isOpen()]).toEqual([[100], 100, false]);
  });

  it("that did not come through says so, stays as it was, and is the same one when it is pressed again", async () => {
    await openAs(asMember());
    openDeposit();
    type("100");
    server.fates = ["lost", "away"];
    press(button("Deposit 100"));
    await settle(2_500);
    expect(said()).toBe(t("noConnection"));
    expect(field().value).toBe("100");
    press(button("Deposit 100"));
    await settle();
    expect(server.bank).toBe(100);
    expect(isOpen()).toBe(false);
  });

  it("that is refused says why in the player's words, until something else is chosen", async () => {
    await openAs(asMember());
    openDeposit();
    type("100");
    server.fates = ["insufficient_coins"];
    press(button("Deposit 100"));
    await settle();
    expect(said()).toBe(t("refusedCoins"));
    type("90");
    expect(said()).toBeNull();
  });

  it("closes its own window when it is done, and none that was opened meanwhile", async () => {
    await openAs(asMember());
    server.others = { history: { rows: [], next: null } };
    openDeposit();
    type("100");
    server.slow = [200];
    press(button("Deposit 100"));
    press(button(labels.close));
    press(within(bank()).getByRole("button", { name: t("history") }));
    await settle(600);
    expect(server.bank).toBe(100);
    expect(screen.getByRole("dialog", { name: t("historyTitle") })).toBeTruthy();
  });

  it("can not be made again as long as the page does not show the first", async () => {
    await openAs(asMember());
    openDeposit();
    type("100");
    server.waits = [600];
    press(button("Deposit 100"));
    await settle(50);
    openDeposit();
    type("100");
    press(button("Deposit 100"));
    await settle();
    expect([deposits(), button("Deposit 100").getAttribute("aria-busy")]).toEqual([[100], "true"]);
    await settle(1_000);
    press(button("Deposit 100"));
    await settle();
    expect(deposits()).toEqual([100, 100]);
  });

  it("leaves the numbers as they were read until the window is gone", async () => {
    // With motion a window fades, and the coins are gone before it is.
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const page = await openAs(asMember());
    openDeposit();
    press(button(t("all")));
    press(button("Deposit 50,000"));
    await page.become({ balance: 0 });
    const fading = document.querySelector<HTMLElement>(".tmAmount")!;
    expect(fading.hasAttribute("inert")).toBe(true);
    expect([...fading.querySelectorAll("dl > div")].map((line) => line.textContent)).toEqual(["You have50,000", "Left after0"]);
    expect(fading.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it("does not follow the player into the window when it is opened again, also while the last one still fades", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openAs(asMember());
    openDeposit();
    type("100");
    server.fates = ["insufficient_coins"];
    press(button("Deposit 100"));
    await settle();
    press(button(labels.close));
    openDeposit();
    expect([field().value, said()]).toEqual(["", null]);
  });

  it("is of what was pressed, whatever is typed after that", async () => {
    await openAs(asMember());
    openDeposit();
    type("100");
    server.slow = [200];
    press(button("Deposit 100"));
    type("1007");
    expect(field().value).toBe("100");
    await settle(600);
    expect(deposits()).toEqual([100]);
  });

  it("begins with what is in the purse now", async () => {
    await openAs(asMember());
    expect(askPurse).not.toHaveBeenCalled();
    openDeposit();
    expect(askPurse).toHaveBeenCalledTimes(1);
  });
});
