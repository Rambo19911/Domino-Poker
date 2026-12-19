// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupTableEnd } from "../../../components/cup/table/CupTableEnd";
import { cupFormat } from "../../../lib/cup/format";
import type { MatchOutcome, RankingRow } from "../../../lib/cup/table/matchOutcome";
import { cupTexts } from "../../../lib/cup/texts";

import { RESULT } from "./messages";

const t = cupTexts("en");
const f = cupFormat("en", "Europe/Riga");

afterEach(cleanup);

describe("a table's result", () => {
  it("gives a bot that scored most no number: places count people only, and the first person is place 1", () => {
    const rows: RankingRow[] = [
      { seat: 3, place: null, name: "Bot", points: 130, mine: false, prize: null },
      { seat: 0, place: 1, name: "cup_owner", points: 105, mine: true, prize: null },
      { seat: 2, place: 2, name: "cup_phone", points: 65, mine: false, prize: null }
    ];
    render(
      <CupTableEnd
        ending={{ kind: "result", result: RESULT }}
        outcome={{ kind: "done", place: 1 }}
        rows={rows}
        winnerName={null}
        entryFee={20_000}
        backAt={null}
        nextTable={false}
        t={t}
        f={f}
        onBack={vi.fn()}
      />
    );
    const botRow = screen.getByText("Bot").closest("div");
    expect(botRow?.textContent?.startsWith("Bot")).toBe(true);
    expect(botRow?.textContent).toContain(t("ttResultBot"));
  });

  const resultWith = (outcome: MatchOutcome, nextTable = false, backAt: number | null = null): void => {
    render(
      <CupTableEnd
        ending={{ kind: "result", result: RESULT }}
        outcome={outcome}
        rows={[]}
        winnerName={null}
        entryFee={20_000}
        backAt={backAt}
        nextTable={nextTable}
        t={t}
        f={f}
        onBack={vi.fn()}
      />
    );
  };

  it("tells the place as an ordinal: at the table and in the final", () => {
    resultWith({ kind: "out", place: 3 });
    expect(screen.getByText("You finished 3rd at your table")).toBeTruthy();
    cleanup();
    resultWith({ kind: "done", place: 2 });
    expect(screen.getByText("You finished 2nd at your table")).toBeTruthy();
    cleanup();
    resultWith({ kind: "final", place: 4, prize: 10 });
    expect(screen.getByText("You finished 4th in the final")).toBeTruthy();
    cleanup();
    resultWith({ kind: "race", place: 2, race: { place: 21, lucky: 5, live: 0 } });
    expect(screen.getByText("You finished 2nd at your table")).toBeTruthy();
    expect(screen.getByText(/You're 21st: the first 5 go through\./u)).toBeTruthy();
  });

  it("offers the way back to the cup while no table waits", () => {
    resultWith({ kind: "out", place: 3 }, false, Date.now() + 10_000);
    expect(screen.getByRole("button").textContent).toBe("Back to the cup now");
    expect(screen.getByRole("timer").textContent).toMatch(/^Back to the cup in /u);
  });

  it("offers the next table when it is already waiting, and the same button opens it", () => {
    const onBack = vi.fn();
    render(
      <CupTableEnd
        ending={{ kind: "result", result: RESULT }}
        outcome={{ kind: "through", place: 1, next: null, minutes: 0 }}
        rows={[]}
        winnerName={null}
        entryFee={20_000}
        backAt={Date.now() + 10_000}
        nextTable
        t={t}
        f={f}
        onBack={onBack}
      />
    );
    expect(screen.getByRole("button").textContent).toBe("Go to my table");
    expect(screen.getByRole("timer").textContent).toMatch(/^Your table opens in /u);
    fireEvent.click(screen.getByRole("button"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
