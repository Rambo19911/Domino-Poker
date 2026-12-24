"use client";

import { fives, type Tile } from "@domino-poker/core/classic";
import { tileEquals } from "@domino-poker/core";
import { avatarFilePath } from "@domino-poker/shared";
import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";

import { TableContent, TableShell, useTablePlaces } from "../../../components/classic/ClassicTable";
import { spSeats } from "../../../lib/classic/spView";
import { FIVES_DESKTOP } from "../../../lib/classic/tableLayout";
import { classicTexts } from "../../../lib/classic/texts";
import { FIVES_TABLE_EMBLEM_SRC, type FivesScene } from "../../../lib/fives/scene";
import { fivesTexts } from "../../../lib/fives/texts";
import { getAppStrings } from "../../../lib/i18n";
import { PLAIN_BOTS } from "../../../lib/seatLooks";
import { tableEmblem } from "../../../lib/store/tableEmblem";

// All Fives' table, held still at a moment of a match: `?at=turn` the player's turn, `?at=choose` a tile picked that
// fits several ends, `?at=late` a long line with all four arms open. `?seed=5` is another match.

type Asked = Partial<Record<"at" | "seed", string>>;

/** A match on the player's turn. */
interface Turn {
  readonly game: fives.FivesState;
  readonly phase: fives.FivesPlayingPhase;
  readonly plays: readonly fives.FivesPlay[];
}

const TARGET = 150;
const noop = (): void => undefined;

const scores = ({ phase: { laid } }: Turn, play: fives.FivesPlay): boolean => fives.playPoints(fives.sumOf(fives.lay(laid, play, 0))) > 0;

/** The tile that has several ends to choose from and scores at one of them. */
function toChoose(turn: Turn): Tile | null {
  const waysOf = (tile: Tile) => turn.plays.filter((play) => tileEquals(play.tile, tile));
  const { hands, laid } = turn.phase;
  return hands[0].find((tile) => fives.choicesOf(waysOf(tile), laid).length > 1 && waysOf(tile).some((play) => scores(turn, play))) ?? null;
}

const MOMENTS = {
  turn: (turn) => turn.game.round === 2 && turn.phase.laid.length >= 11 && turn.plays.some((play) => scores(turn, play)),
  choose: (turn) => turn.phase.laid.length >= 8 && toChoose(turn) !== null,
  late: ({ phase: { laid } }) => laid.length >= 21 && Object.keys(fives.openEnds(laid)).length === 4
} as const satisfies Record<string, (turn: Turn) => boolean>;
type Moment = keyof typeof MOMENTS;
const isMoment = (at: string | undefined): at is Moment => at !== undefined && Object.hasOwn(MOMENTS, at);

function turnOf(game: fives.FivesState): Turn | null {
  const { phase } = game;
  if (phase.kind !== "playing" || phase.turn !== 0) return null;
  return { game, phase, plays: fives.legalPlays(phase.hands[0], phase.laid) };
}

/** Whoever is to move plays as a bot does when its time is up. */
function goOn(game: fives.FivesState): fives.FivesState {
  const command: fives.FivesCommand = game.phase.kind === "playing" ? { type: "TIMEOUT", seat: game.phase.turn, turnId: game.turnId } : { type: "NEXT_ROUND" };
  return fives.applyFivesCommand(game, command).state;
}

/** Bots play this match, and the next ones if it has no such moment, until the moment comes. */
function turnAt(moment: Moment, seed: string): Turn {
  for (let nth = 0; ; nth++) {
    const started = fives.startFivesMatch({ seed: `${seed}-${nth}`, target: TARGET });
    if (!started.ok) throw new Error(started.errors[0]?.message);
    for (let game = started.state; game.phase.kind !== "matchOver"; game = goOn(game)) {
      const turn = turnOf(game);
      if (turn !== null && MOMENTS[moment](turn)) return turn;
    }
  }
}

function sceneOf({ game, phase, plays }: Turn, picked: Tile | null): FivesScene {
  const [hand, left, across, right] = phase.hands;
  return {
    view: { laid: phase.laid, hands: [hand, left.length, across.length, right.length], open: false, turn: 0, passing: null },
    seats: spSeats({ name: "Marta", avatarUrl: avatarFilePath("avatar-01"), title: "Strategist" }, PLAIN_BOTS),
    self: true,
    round: game.round,
    target: game.target,
    totals: game.totals,
    verdict: null,
    history: [],
    hand: { playable: hand.filter((tile) => plays.some((play) => tileEquals(play.tile, tile))), myTurn: true, picked },
    lastRound: false,
    onward: { kind: "button" },
    clock: null,
    lightning: { revealed: [] }
  };
}

function Table({ moment, seed }: { readonly moment: Moment; readonly seed: string }) {
  const { viewport, at } = useTablePlaces(FIVES_DESKTOP);
  const [scene] = useState(() => {
    const turn = turnAt(moment, seed);
    return sceneOf(turn, moment === "choose" ? toChoose(turn) : null);
  });
  return (
    <TableShell viewport={viewport} at={at} label={fivesTexts("en")("tableLabel")} room="sp" exitLabel={getAppStrings("en").exit} onExit={noop}>
      <TableContent scene={scene} at={at} t={classicTexts("en")} locale="en" phone={viewport.phone} emblem={tableEmblem(FIVES_TABLE_EMBLEM_SRC)} onTap={noop} onEnd={noop} onNext={noop} />
    </TableShell>
  );
}

function Moments({ asked: { at, seed = "77" } }: { readonly asked: Asked }) {
  // The table is laid out by the window, so it comes once there is one.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  const moment = isMoment(at) ? at : "turn";
  return open ? <Table key={`${moment}-${seed}`} moment={moment} seed={seed} /> : null;
}

export default function FivesPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  return <Moments asked={use(searchParams)} />;
}
