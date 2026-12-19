// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupTableEnd } from "../../../components/cup/table/CupTableEnd";
import { cupFormat } from "../../../lib/cup/format";
import type { MatchOutcome, RankingRow } from "../../../lib/cup/table/matchOutcome";
import { cupTexts } from "../../../lib/cup/texts";

import { RESULT } from "./messages";

const t = cupTexts("en");
/** What the button shows: its words and the running seconds, not the hidden room for two digits. */
const shown = (button: HTMLElement): string => (button.firstChild?.textContent ?? "") + " " + (button.querySelector(".cupTableEndSecsNow")?.textContent ?? "");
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

  it("counts down on its button to the challenge lobby while no table waits, and the line under the result is gone", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      resultWith({ kind: "out", place: 3 }, false, 1_015_000);
      const button = screen.getByRole("button", { name: "Challenge lobby" });
      expect(shown(button)).toBe("Challenge lobby 15s");
      act(() => void vi.advanceTimersByTime(1_000));
      expect(shown(button)).toBe("Challenge lobby 14s");
      act(() => void vi.advanceTimersByTime(13_000));
      expect(shown(button)).toBe("Challenge lobby 1s");
      expect(screen.queryByRole("timer")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the ticking seconds out of the button's name, and says once that the screen goes on by itself", () => {
    resultWith({ kind: "out", place: 3 }, false, Date.now() + 10_000);
    const button = screen.getByRole("button", { name: "Challenge lobby" });
    expect(button.getAttribute("aria-describedby")).not.toBeNull();
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe(t("ttResultLobbyAuto"));
  });

  it("keeps the button as wide while the seconds fall from two digits to one: a hidden two-digit count holds the room", () => {
    resultWith({ kind: "out", place: 3 }, false, Date.now() + 5_000);
    const seconds = screen.getByRole("button").querySelector<HTMLElement>(".cupTableEndSecs")!;
    expect(seconds.getAttribute("aria-hidden")).toBe("true");
    expect(seconds.querySelector(".cupTableEndSecsRoom")?.textContent).toBe("10s");
    expect(seconds.querySelector(".cupTableEndSecsNow")?.textContent).toBe("5s");
  });

  it("offers the next table when it is already waiting, counting down on the same button, which opens it", () => {
    const onBack = vi.fn();
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      render(
        <CupTableEnd
          ending={{ kind: "result", result: RESULT }}
          outcome={{ kind: "through", place: 1, next: null, minutes: 0 }}
          rows={[]}
          winnerName={null}
          entryFee={20_000}
          backAt={1_015_000}
          nextTable
          t={t}
          f={f}
          onBack={onBack}
        />
      );
      const button = screen.getByRole("button", { name: "My table" });
      expect(shown(button)).toBe("My table 15s");
      expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe(t("ttResultTableAuto"));
      expect(screen.queryByRole("timer")).toBeNull();
      fireEvent.click(button);
      expect(onBack).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
