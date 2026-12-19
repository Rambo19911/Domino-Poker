// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CupTableEnd } from "../../../components/cup/table/CupTableEnd";
import { cupFormat } from "../../../lib/cup/format";
import type { RankingRow } from "../../../lib/cup/table/matchOutcome";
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
        t={t}
        f={f}
        onBack={vi.fn()}
      />
    );
    const botRow = screen.getByText("Bot").closest("div");
    expect(botRow?.textContent?.startsWith("Bot")).toBe(true);
    expect(botRow?.textContent).toContain(t("ttResultBot"));
  });
});
