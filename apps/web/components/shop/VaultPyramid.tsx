"use client";

import { getFullSet, tileKey, type DominoTile } from "@domino-poker/core";
import { inVaultSet, vaultLevel, type VaultSet } from "@domino-poker/shared";
import { useState, type KeyboardEvent, type Ref } from "react";

import { VaultTile } from "./VaultTile";

/** The set as it is laid out on a table: 0-0, then 0-1 and 1-1, down to the seven tiles with a six. */
const ROWS: readonly (readonly DominoTile[])[] = Array.from({ length: 7 }, (_, row) => getFullSet().filter((tile) => tile.side2 === row));

/** The 28 tiles in the order they are read. */
export const VAULT_TILES: readonly DominoTile[] = ROWS.flat();

/**
 * The 28 tiles in seven rows, each a button that picks its tile. One stop for the
 * Tab key; the arrow keys go along the rows and columns, and pick nothing.
 */
export function VaultPyramid({ ref, label, vault, before, nameOf, picked, start, highlighted, onPick }: {
  readonly ref: Ref<HTMLDivElement>;
  readonly label: string;
  /** What is engraved (`vaultString`); null until known. */
  readonly vault: string | undefined | null;
  /** The same when the screen was opened: a tile engraved further than this was forged here. */
  readonly before: string | undefined;
  /** What a screen reader says of a tile. */
  readonly nameOf: (tile: DominoTile) => string;
  /** The keys (`tileKey`) of the tile picked, and of the one the Tab key comes to first. */
  readonly picked: string | undefined;
  readonly start: string;
  /** The tiles outside this set are faint. */
  readonly highlighted: VaultSet | null;
  readonly onPick: (key: string) => void;
}) {
  const [stop, setStop] = useState(start);
  return (
    <div ref={ref} className="vaultPyramid" role="group" aria-label={label} aria-busy={vault === null} onKeyDown={goAlong}>
      {ROWS.map((row, at) => (
        <div key={at} className="vaultRow">
          {row.map((tile) => (vault === null ? <span key={tileKey(tile)} className="vaultWaiting" /> : drawn(tile, vault)))}
        </div>
      ))}
    </div>
  );

  function drawn(tile: DominoTile, now: string | undefined) {
    const key = tileKey(tile);
    const level = vaultLevel(now, tile);
    return (
      <button
        key={key}
        type="button"
        className="vaultPick"
        data-tile={key}
        data-faint={(highlighted !== null && !inVaultSet(highlighted, tile)) || undefined}
        aria-label={nameOf(tile)}
        aria-pressed={key === picked}
        tabIndex={key === stop ? 0 : -1}
        onFocus={() => setStop(key)}
        onClick={() => {
          setStop(key);
          onPick(key);
        }}
      >
        <VaultTile tile={tile} level={level} lit={level > vaultLevel(before, tile)} />
      </button>
    );
  }
}

/** Moves the focus from the tile that has it to the one an arrow key points at. */
function goAlong(event: KeyboardEvent<HTMLDivElement>): void {
  const from = VAULT_TILES.find((tile) => tileKey(tile) === (event.target as HTMLElement).dataset.tile);
  const step = from === undefined ? undefined : STEPS[event.key];
  if (from === undefined || step === undefined) return;
  event.preventDefault();
  const to = step(from.side2, from.side1);
  if (to !== undefined) event.currentTarget.querySelector<HTMLElement>(`[data-tile="${tileKey(to)}"]`)?.focus();
}

/** The tile next to the one in this row and column, if there is one. A row up is a tile shorter: from its end the way up is to the last tile. */
const STEPS: Readonly<Record<string, (row: number, column: number) => DominoTile | undefined>> = {
  ArrowLeft: (row, column) => ROWS[row]?.[column - 1],
  ArrowRight: (row, column) => ROWS[row]?.[column + 1],
  ArrowUp: (row, column) => ROWS[row - 1]?.[Math.min(column, row - 1)],
  ArrowDown: (row, column) => ROWS[row + 1]?.[column]
};
