"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { AppStrings } from "../../lib/i18n";
import { TileDown } from "../../lib/slam/useLanding";
import { skipText } from "../../lib/store/texts";
import { victoryFx } from "../../lib/victory/effects";
import type { Victory } from "../../lib/victory/useVictory";
import type { VictoryWinner } from "../../lib/victory/winner";
import { Presence } from "../usePresence";
import { VICTORY_EXIT_MS, VictoryOverlay } from "../VictoryOverlay";

interface TableVictory extends Victory {
  /** Null: nobody has won yet. */
  readonly winner: VictoryWinner | null;
  readonly labels: AppStrings;
}

const TableVictoryContext = createContext<TableVictory | null>(null);

/** Round the end window of a table that shows the winner before it. */
export function VictoryFirst({ victory, winner, labels, children }: { readonly victory: Victory; readonly winner: VictoryWinner | null; readonly labels: AppStrings; readonly children: ReactNode }) {
  return <TableVictoryContext value={{ ...victory, winner, labels }}>{children}</TableVictoryContext>;
}

/**
 * A window with how a match ended, on a table that is still there: the server ends the match before a
 * slammed last tile has hit the table. At a table with `VictoryFirst` the winner is shown before it.
 */
export function EndWindow({ open, children }: { readonly open: boolean; readonly children: ReactNode }) {
  const down = useContext(TileDown);
  const victory = useContext(TableVictoryContext);
  const winner = victory?.winner ?? null;
  /** Seen, not needed, or given up: the deadline of `useVictory` counts even where the tile is never told to be down. */
  const isPast = victory?.stage === "none";
  return (
    <>
      <Presence open={open && winner !== null && victory?.stage === "shown"} exitMs={VICTORY_EXIT_MS}>
        {victory === null || winner === null ? null : (
          <VictoryOverlay fx={victoryFx(winner.loadout?.victory)} title={victory.labels.winner} winner={winner} skip={skipText(victory.labels.localeCode)} onEnd={victory.end} />
        )}
      </Presence>
      <Presence open={open && (isPast || (winner === null && down))}>{children}</Presence>
    </>
  );
}
