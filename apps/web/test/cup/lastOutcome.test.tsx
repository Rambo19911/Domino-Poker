// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CupLastOutcome } from "../../components/cup/CupOverview";
import { cupFormat } from "../../lib/cup/format";
import { cupModel, type LastCup } from "../../lib/cup/model";
import { cupTexts } from "../../lib/cup/texts";
import { LAST_PAID, LAST_REFUNDED, lastAs, viewOf, type ViewInput } from "./views";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");

/** The last cup as the adapter gives it for a view the server could send. */
function lastOf(input: ViewInput): LastCup | null {
  return cupModel(viewOf(input)).lastCup;
}

const show = (input: ViewInput) => render(<CupLastOutcome last={lastOf(input)} t={t} f={f} />);
const rowOf = (label: string): HTMLElement => screen.getByText(label).closest("div") as HTMLElement;

afterEach(cleanup);

describe("CupLastOutcome: the cup that was settled last, shown all week", () => {
  it("draws nothing until a cup has been settled", () => {
    const { container } = show({});
    expect(container.innerHTML).toBe("");
  });

  it("a paid cup shows its week, its final with every name and prize, its field and its pool", () => {
    show({ guest: true, last: LAST_PAID });
    const region = screen.getByRole("region", { name: /Last challenge/u });
    expect(region.textContent).toContain("Week 50");
    expect(within(rowOf("Champion")).getByText("domino_wolf")).toBeTruthy();
    expect(rowOf("Champion").textContent).toContain("280,000");
    expect(rowOf("2nd place").textContent).toContain("Ilze");
    expect(rowOf("2nd place").textContent).toContain("140,000");
    expect(rowOf("4th place").textContent).toContain("kauls77");
    expect(rowOf("4th place").textContent).toContain("56,000");
    expect(rowOf("Players at the start").textContent).toContain("17");
    expect(rowOf("Prize pool").textContent).toContain("560,000");
    // A guest held no place: nothing is said about them.
    expect(screen.queryByText("Your place")).toBeNull();
    expect(region.querySelector("[data-mine]")).toBeNull();
  });

  it("a finalist sees the place and the prize, and their own row marked", () => {
    show({ last: LAST_PAID, myLast: lastAs.finalist(3, 84_000) });
    expect(rowOf("Your place").textContent).toBe("Your place3rd");
    expect(rowOf("Your prize").textContent).toContain("84,000");
    expect(rowOf("3rd place").hasAttribute("data-mine")).toBe(true);
    expect(rowOf("Champion").hasAttribute("data-mine")).toBe(false);
  });

  it("one who went out sees the stage, and one who did not check in is told so", () => {
    show({ last: LAST_PAID, myLast: lastAs.eliminated(0) });
    expect(screen.getByText("You went out in this stage: Heats.")).toBeTruthy();
    expect(screen.queryByText("Your place")).toBeNull();
    cleanup();
    show({ last: LAST_PAID, myLast: lastAs.noShow });
    expect(screen.getByText("You didn't check in")).toBeTruthy();
  });

  it("a cancelled cup says so, why, how many had checked in, and what came back", () => {
    show({ last: LAST_REFUNDED, myLast: lastAs.refunded });
    const region = screen.getByRole("region", { name: /Last challenge/u });
    expect(region.textContent).toContain("Week 50");
    expect(screen.getByText("The challenge was cancelled")).toBeTruthy();
    expect(screen.getByText("A challenge is played only when enough players check in. Minimum: 9.")).toBeTruthy();
    expect(rowOf("Checked in").textContent).toContain("5");
    expect(screen.getByText("Your entry fee of 20,000 came back to your wallet.")).toBeTruthy();
    expect(screen.queryByText("Champion")).toBeNull();
  });

  it("a cancelled cup the account held no place in says nothing of a fee, and an unknown reason is not guessed", () => {
    const last = lastOf({ last: LAST_REFUNDED });
    render(<CupLastOutcome last={last === null || last.outcome !== "cancelled" ? null : { ...last, reason: null }} t={t} f={f} />);
    expect(screen.getByText("The challenge was cancelled")).toBeTruthy();
    expect(screen.queryByText(/entry fee of/u)).toBeNull();
    expect(screen.queryByText(/Minimum/u)).toBeNull();
  });
});
