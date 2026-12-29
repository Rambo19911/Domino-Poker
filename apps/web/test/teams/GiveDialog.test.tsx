// @vitest-environment happy-dom
import { TEAM_CONFIG, WALLET_LIMIT, type MyTeam } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { teamTexts } from "../../lib/teams/texts";
import { stubSockets } from "../live/stubSocket";
import { keyOf } from "../publicKey";
import { asLeader, asMember, wants } from "./answers";
import { openLayer as open, play, settle, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** Coins out of the bank: what the leader gives, to whom, and what is left; what they take for themselves; and how a member asks. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const TEAM = asLeader().teamId;

const openAs = (mine: MyTeam, setup: Partial<Setup> = {}) => {
  server.mine = mine;
  return open({ who: mine.role === "leader" ? "Ann" : "Ben", ...setup });
};
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button));
const window = (): HTMLElement => screen.getByRole("dialog");
const isOpen = (): boolean => screen.queryByRole("dialog") !== null;
const button = (name: string | RegExp): HTMLElement => within(window()).getByRole("button", { name });
const field = (name = t("amount")): HTMLInputElement => within(window()).getByRole("textbox", { name });
const type = (value: string, into = field()): void => act(() => void fireEvent.change(into, { target: { value } }));
const lines = (): readonly string[] => [...window().querySelectorAll("dl > div")].map((line) => line.textContent!);
const wrong = (): string | null => window().querySelector(".uiFieldError")?.textContent ?? null;
const isOff = (one: HTMLElement): boolean => one.getAttribute("aria-disabled") === "true";
const offered = (): readonly string[] => within(within(window()).getByRole("group", { name: t("amount") })).getAllByRole("button").map(({ textContent }) => textContent!);
const bank = (): HTMLElement => screen.getByRole("region", { name: t("bank") });
const inBank = (word: string): HTMLButtonElement => within(bank()).getByRole("button", { name: word });
const sent = () => server.came.map(({ path, body: { teamId, pressId: _press, ...rest } }) => [path, teamId === TEAM, rest]);
const choose = (name: string, word: string): void => {
  press(screen.getByRole("button", { name: t("memberMore", { name }) }));
  press(screen.getByRole("menuitem", { name: word }));
};
const leading = (more: Parameters<typeof asLeader>[0] = {}) => asLeader({ applicants: [], bank: 18_450, ...more });

beforeEach(() => {
  startServer();
  stubSockets();
  play.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("a gift", () => {
  it("from the menu of a member says who gets how much and what is left, before it can be pressed", async () => {
    await openAs(leading());
    choose("Ben", t("giveCoins"));
    expect(within(window()).getByRole("heading").textContent).toBe(t("giveTitle"));
    // Nothing is chosen for them.
    expect([field().value, isOff(button(t("giveCoins")))]).toEqual(["", true]);
    press(button("5,000"));
    expect(lines()).toEqual(["In the bank18,450", "Ben5,000", "Left after13,450"]);
    const go = button("Give 5,000");
    const told = go.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
    expect(told.join(" ")).toBe("In the bank18,450Ben5,000Left after13,450");
    server.slow = [200];
    press(go);
    press(go);
    await settle(600);
    expect(sent()).toEqual([["give", true, { player: keyOf("Ben"), amount: 5_000 }]]);
    expect(isOpen()).toBe(false);
  });

  it("to each says the sum it makes, and offers no more than there is for all", async () => {
    await openAs(leading());
    choose("Ben", t("giveCoins"));
    press(button("5,000"));
    press(button(t("toEach")));
    // So much for one is not meant for each.
    expect(field().value).toBe("");
    expect(button(t("toEach")).getAttribute("aria-pressed")).toBe("true");
    expect(offered()).toEqual(["500", "1,000", "5,000"]);
    press(button(t("all")));
    expect(field().value).toBe("6,150");
    expect(lines()).toEqual(["In the bank18,450", "3 × 6,15018,450", "Left after0"]);
    press(button("Give 6,150"));
    await settle();
    expect(sent()).toEqual([["give", true, { player: null, amount: 6_150 }]]);
  });

  it("to each is off with too little in the bank, and says how much is missing", async () => {
    await openAs(leading({ bank: 1_000 }));
    choose("Ben", t("giveCoins"));
    type("400");
    expect([wrong(), isOff(button("Give 400"))]).toEqual([null, false]);
    press(button(t("toEach")));
    type("400");
    expect(wrong()).toBe("The bank has 200 too few");
    expect(isOff(button("Give 400"))).toBe(true);
    press(button("Give 400"));
    await settle();
    expect(server.came).toEqual([]);
    press(button("Ben"));
    expect([field().value, wrong()]).toEqual(["", null]);
  });

  it("is not given by closing the window, and that is heard as any press", async () => {
    await openAs(leading());
    choose("Ben", t("giveCoins"));
    play.mockReset();
    press(button(labels.close));
    expect([isOpen(), server.came, play.mock.calls]).toEqual([false, [], [["uiClick"]]]);
  });

  it("that nobody got says why, and can be pressed again", async () => {
    await openAs(leading());
    choose("Cid", t("giveCoins"));
    type("400");
    server.fates = [{ refused: { error: "wallet_full", walletFull: { name: "Cid", room: 7 } } }];
    press(button("Give 400"));
    await settle();
    expect(within(window()).getByRole("alert").textContent).toBe("Cid can take at most 7 more.");
    server.fates = ["lost", "away"];
    press(button("Give 400"));
    await settle(2_500);
    press(button("Give 400"));
    await settle();
    expect([server.bank, isOpen()]).toEqual([-400, false]);
  });

  it("is offered nowhere where the bank is empty or gives nothing out", async () => {
    const offers = (): readonly string[] => {
      press(screen.getByRole("button", { name: t("memberMore", { name: "Ben" }) }));
      return screen.getAllByRole("menuitem").map(({ textContent }) => textContent!);
    };
    await openAs(leading({ bank: 0 }));
    expect(offers()).toEqual([t("makeLeader"), t("remove")]);
    expect(inBank(t("take")).disabled).toBe(true);
    expect(bank().textContent).not.toContain(t("payoutsPaused"));
    cleanup();
    await openAs(leading({ may: { save: false, pay: false, disband: true, takeBack: false }, payoutsFrom: new Date(2026, 11, 31, 12).getTime() }));
    expect(offers()).not.toContain(t("giveCoins"));
    expect(inBank(t("take")).disabled).toBe(true);
    expect(bank().textContent).toMatch(/The leader cannot give out coins until .*31.*\./u);
  });
});

describe("what the leader takes", () => {
  it.each([
    ["from the bank", () => press(inBank(t("take")))],
    ["from their own menu", () => choose("Ann", t("giveCoins"))]
  ])("%s is their own, and said so", async (_way, openWindow) => {
    await openAs(leading());
    openWindow();
    expect(within(window()).getByRole("heading").textContent).toBe(t("takeTitle"));
    expect(within(window()).queryByRole("button", { name: t("toEach") })).toBeNull();
    type("450");
    expect(lines()).toEqual(["In the bank18,450", "Left after18,000"]);
    press(button("Take 450"));
    await settle();
    expect(sent()).toEqual([["give", true, { player: keyOf("Ann"), amount: 450 }]]);
    expect(isOpen()).toBe(false);
  });

  it("is no more than their purse can hold", async () => {
    await openAs(leading({ bank: 5_000 }), { balance: WALLET_LIMIT - 300 });
    press(inBank(t("take")));
    press(button(t("all")));
    expect(field().value).toBe("300");
    type("301");
    expect([wrong(), isOff(button("Take 301"))]).toEqual(["Ann can take at most 300 more.", true]);
  });
});

describe("less than was asked for", () => {
  const less = async (more: Parameters<typeof asLeader>[0] = {}): Promise<void> => {
    await openAs(leading({ requests: [{ ...wants("Ben", 10_000), reason: "Room with a 1M entry at 21:00, and the cup after it" }], ...more }));
    press(screen.getByRole("button", { name: `${t("lessInstead")}: Ben` }));
  };

  it("begins with what was asked, with the whole reason beside it", async () => {
    await less();
    expect(window().textContent).toContain("Room with a 1M entry at 21:00, and the cup after it");
    expect(field().value).toBe("10,000");
    press(button("5,000"));
    expect(lines()).toEqual(["In the bank18,450", "Ben5,000", "Left after13,450"]);
    press(button("Give 5,000"));
    await settle();
    expect(sent()).toEqual([["grant", true, { items: [{ requestId: "request-Ben", amount: 5_000 }] }]]);
    expect(isOpen()).toBe(false);
  });

  it("is never more: the server would refuse it", async () => {
    await less();
    type("10001");
    expect([wrong(), isOff(button("Give 10,001"))]).toEqual([t("refusedMoreThanAsked"), true]);
    type("99999");
    expect(wrong()).toBe("The bank has 81,549 too few");
    press(button(t("all")));
    expect(field().value).toBe("10,000");
  });

  it("is not given by the second click of a double click on the row", async () => {
    await less();
    act(() => void fireEvent.click(button("Give 10,000"), { detail: 2 }));
    await settle();
    expect([server.came, isOpen()]).toEqual([[], true]);
  });
});

describe("a member who asks", () => {
  const ask = async (more: Parameters<typeof asMember>[0] = {}): Promise<void> => {
    await openAs(asMember({ bank: 18_450, ...more }));
    press(inBank(t("request")));
  };
  const why = (): HTMLInputElement => field(t("whatFor"));
  const send = (): HTMLElement => button(labels.mpSend);

  it("says how much and what for, and sends it once", async () => {
    await ask();
    expect(within(window()).getByRole("heading").textContent).toBe(t("requestTitle"));
    // Nothing goes yet, so nothing is counted.
    expect([window().textContent!.includes("In the bank18,450"), lines()]).toEqual([true, []]);
    type("1000");
    // The leader has to know what for.
    expect(isOff(send())).toBe(true);
    press(send());
    type("   ", why());
    expect(isOff(send())).toBe(true);
    type(" The cup ", why());
    expect(isOff(send())).toBe(false);
    server.slow = [200];
    press(send());
    press(send());
    await settle(600);
    expect(sent()).toEqual([["request", true, { amount: 1_000, reason: "The cup" }]]);
    expect(isOpen()).toBe(false);
  });

  it("reads how much room is left for the reason, counted as a player counts", async () => {
    await ask();
    const counter = (): string => window().querySelector(".tmCount")!.textContent!;
    expect(counter()).toContain(`0 / ${TEAM_CONFIG.reasonLength}`);
    type("👑".repeat(TEAM_CONFIG.reasonLength + 5), why());
    expect([...why().value]).toHaveLength(TEAM_CONFIG.reasonLength);
    expect(within(window()).getByText(t("charactersOf", { used: 120, max: 120 }))).toBeTruthy();
  });

  it("does not ask for more than there is", async () => {
    await ask();
    type("20000");
    type("The cup", why());
    expect([wrong(), isOff(send())]).toEqual(["The bank has 1,550 too few", true]);
  });

  it("has one request at a time, and none of an empty bank", async () => {
    await openAs(asMember({ requests: [wants("Ben")], may: { save: false, request: false } }));
    expect(inBank(t("request")).disabled).toBe(true);
    cleanup();
    await openAs(asMember({ bank: 0 }));
    expect(inBank(t("request")).disabled).toBe(true);
  });

  it("is told why it was refused, with all that was written still there", async () => {
    await ask();
    type("1000");
    type("The cup", why());
    server.fates = ["one_request"];
    press(send());
    await settle();
    expect(within(window()).getByRole("alert").textContent).toBe(t("refusedOneRequest"));
    expect([field().value, why().value]).toEqual(["1,000", "The cup"]);
  });
});
