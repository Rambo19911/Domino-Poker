// @vitest-environment happy-dom
import { cup } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupDonateDialog } from "../../components/cup/CupDonate";
import { CupOverview } from "../../components/cup/CupOverview";
import { cupFormat } from "../../lib/cup/format";
import { cupModel } from "../../lib/cup/model";
import { cupTexts } from "../../lib/cup/texts";
import type { CupDonationResult } from "../../lib/cup/useCup";
import { locales, type Locale } from "../../lib/i18n";
import { CoinsContext } from "../../lib/store/CoinsContext";
import { keyOf } from "../publicKey";
import { patronsOf, START, viewOf, type ViewInput } from "./views";

afterEach(cleanup);

const plain = (text: string | null | undefined): string => (text ?? "").replace(/\s/gu, " ").trim();

function overview(input: ViewInput, { locale = "en" as Locale, viewer = null as string | null } = {}) {
  const onGive = vi.fn();
  const onShowAll = vi.fn();
  render(<CupOverview cup={cupModel(viewOf(input))} t={cupTexts(locale)} f={cupFormat(locale)} now={() => START} patrons={{ viewerId: viewer, onGive, onShowAll }} />);
  return { onGive, onShowAll, section: screen.getByRole("region", { name: cupTexts(locale)("patTitle") }), sum: () => plain(document.querySelector(".cupPay + .cupFine")?.textContent) };
}

describe("the patrons on the overview", () => {
  it("says what the fund is made of, with the patrons only when they gave", () => {
    expect(overview({ entries: 22 }).sum()).toBe("Guarantee 200,000 + entry fees 440,000");
    cleanup();
    expect(overview({ entries: 22, patrons: patronsOf(1) }).sum()).toBe("Guarantee 200,000 + entry fees 440,000 + patrons 625,000");
  });

  it("without patrons says so; with many shows the five with the most, and the way to all", () => {
    expect(overview({}).section.textContent).toContain("No patrons yet");
    cleanup();
    const { section, onShowAll } = overview({ patrons: patronsOf(12), gave: 50_000 });
    expect(within(section).getAllByRole("listitem").map((row) => row.querySelector("b")?.textContent)).toEqual(["1,250,000", "1,000,000", "500,000", "300,000", "250,000"]);
    expect(section.textContent).toContain("You gave 50,000");
    fireEvent.click(within(section).getByRole("button", { name: "Show all (12)" }));
    expect(onShowAll).toHaveBeenCalledOnce();
  });

  it("a patron whose account is gone has no card to open", () => {
    const { section } = overview({ patrons: [{ gone: true, name: "Deleted player", amount: 50_000 }] });
    expect(section.textContent).toContain("Deleted player");
    expect(section.querySelector(".openPlayer")).toBeNull();
  });

  it("marks the viewer's own row", () => {
    const patrons = patronsOf(3);
    const { section } = overview({ patrons }, { viewer: keyOf("Ilze") });
    expect(within(section).getAllByRole("listitem").map((row) => row.hasAttribute("data-mine"))).toEqual([false, true, false]);
  });

  it("offers to give only while the cup takes it", () => {
    const { section, onGive } = overview({});
    fireEvent.click(within(section).getByRole("button", { name: "Become a Patron" }));
    expect(onGive).toHaveBeenCalledOnce();
    cleanup();
    expect(within(overview({ now: START + 1, patrons: patronsOf(1) }).section).queryByRole("button", { name: "Become a Patron" })).toBeNull();
  });
});

function giving({ balance = 1_400_000 as number | null, locale = "en" as Locale, view = {} as ViewInput, answers = [] as CupDonationResult[], sending = false } = {}) {
  const onGive = vi.fn((_gift: { cupId: string; amount: number }): Promise<CupDonationResult> => Promise.resolve(answers.shift() ?? { kind: "done" }));
  const onClose = vi.fn();
  const refresh = vi.fn();
  render(
    <CoinsContext.Provider value={{ balance, refresh } as never}>
      <CupDonateDialog cup={cupModel(viewOf(view))} t={cupTexts(locale)} f={cupFormat(locale)} sending={sending} onGive={onGive} onClose={onClose} />
    </CoinsContext.Provider>
  );
  const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
  const press = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
  return { onGive, onClose, refresh, button, press, sums: () => screen.getAllByRole("definition").map((each) => plain(each.textContent)), said: () => screen.getByRole("status").textContent };
}

describe("giving coins to the prizes", () => {
  it("each amount says what the server will do with it: half to this cup, half out of the game", async () => {
    const { press, sums } = giving();
    for (const amount of cup.DONATION_CHOICES) {
      await press(amount.toLocaleString("en"));
      const [added, gone] = sums().map((text) => Number(text.replace(/\D/gu, "")));
      expect(added).toBe(cup.intoFund(amount));
      expect(added! + gone!).toBe(amount);
    }
  });

  it("gives the smallest amount with one press, then closes and reads the balance again", async () => {
    const { press, onGive, onClose, refresh } = giving();
    refresh.mockClear();
    await press("Give 50,000");
    expect(onGive).toHaveBeenCalledExactlyOnceWith({ cupId: "cup-2026-W51", amount: 50_000 });
    expect(refresh).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks once more before a dear one, and another amount takes the question back", async () => {
    const { press, onGive, button, said } = giving();
    await press("1,000,000");
    await press("Give 1,000,000");
    expect(said()).toBe("Give 1,000,000? You only get it back if the challenge is cancelled.");
    expect(onGive).not.toHaveBeenCalled();
    await press("250,000");
    expect(button("Give 250,000")).toBeTruthy();
    await press("Give 250,000");
    await press("Confirm · 250,000");
    expect(onGive).toHaveBeenCalledExactlyOnceWith({ cupId: "cup-2026-W51", amount: 250_000 });
  });

  it("says how many coins are missing, and gives nothing", async () => {
    const { press, onGive, said } = giving({ balance: 49_000 });
    expect(said()).toBe("You need 1,000 more");
    await press("Give 50,000");
    expect(onGive).not.toHaveBeenCalled();
  });

  it("waits while a gift is on its way", async () => {
    const { onGive, press } = giving({ sending: true });
    await press(/Sending|Giving/u);
    expect(onGive).not.toHaveBeenCalled();
  });

  it.each<[string, CupDonationResult, string]>([
    ["the cup has started", { kind: "refused", code: "CUP_DONATIONS_CLOSED" }, "This challenge has started. Join the next one."],
    ["too few coins", { kind: "refused", code: "CUP_INSUFFICIENT_COINS" }, "You don't have enough coins for this gift."],
    ["the hour's limit", { kind: "failed", failure: "rate_limited" }, "Too many attempts. Try again in a few minutes."],
    ["no answer", { kind: "failed", failure: "offline" }, "We couldn't confirm your gift. Give again: you won't pay twice."]
  ])("a gift that was not taken stays open and says why: %s", async (_why, answer, words) => {
    const { press, onClose, refresh, said } = giving({ answers: [answer] });
    refresh.mockClear();
    await press("Give 50,000");
    expect(said()).toBe(words);
    expect(onClose).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("every refusal has its own words in every language", async () => {
    for (const locale of locales.map(({ code }) => code)) {
      const words = new Set<string | null>();
      for (const code of ["CUP_DONATIONS_CLOSED", "CUP_INSUFFICIENT_COINS", "CUP_NOT_CURRENT", "CUP_DONATION_MISMATCH"] as const) {
        const { said } = giving({ locale, answers: [{ kind: "refused", code }] });
        await act(async () => void fireEvent.click(document.querySelector(".cupDonateGive")!));
        words.add(said());
        cleanup();
      }
      expect(words.size).toBe(4);
      expect(words.has(null) || words.has("")).toBe(false);
    }
  });

  it("a cup that has started meanwhile says so instead of the button", () => {
    giving({ view: { now: START + 1 } });
    expect(screen.getByRole("status").textContent).toBe("This challenge has started. Join the next one.");
    expect(screen.queryByRole("button", { name: /^Give/u })).toBeNull();
  });
});
