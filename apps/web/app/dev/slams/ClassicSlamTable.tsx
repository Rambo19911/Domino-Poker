"use client";

import type { Pip, PlacedTile, Tile } from "@domino-poker/core/classic";
import { useEffect, useState } from "react";

import { TableContent, TableShell, useTablePlaces } from "../../../components/classic/ClassicTable";
import { SlamEffect } from "../../../components/SlamEffect";
import { classicMoment } from "../../../lib/audio/tableMoment";
import { CLASSIC_EMBLEM_SRC } from "../../../lib/classic/brand";
import { landedScene, type ShownHand, type TableScene, type Verdict } from "../../../lib/classic/scene";
import { spSeats } from "../../../lib/classic/spView";
import { classicTexts } from "../../../lib/classic/texts";
import { PLAIN_BOTS } from "../../../lib/seatLooks";
import { classicPlay } from "../../../lib/slam/tablePlay";
import { classicLightning } from "../../../lib/slam/strike";
import { useLanding } from "../../../lib/slam/useLanding";
import type { Locale } from "../../../lib/i18n";
import { tableEmblem } from "../../../lib/store/tableEmblem";
import { ANSWER_MS, Choice, EFFECTS, lightningOf, OPEN_BEFORE, TURNS_UP, useSteps, type Effect, type OpenBefore, type TurnsUp } from "./controls";
import styles from "./slams.module.css";

/** All 28 tiles in one line: each number is the end of a tile and the beginning of the next. */
const CHAIN = [..."66554463352261150043241302106"].map(Number) as Pip[];
const LINES = { Short: 9, Whole: 28, Half: 16 } as const;
const ENDS = { Right: "right", Left: "left" } as const;
/** One tile for each row of the rule in `lib/slam/moment.ts`, and a table nobody can go on at. */
const TILES = { Double: "double", "Next must pass": "pass", "Wins the round": "out", "Plain tile": "plain", "Blocks the table": "blocked" } as const;

type Kind = (typeof TILES)[keyof typeof TILES];
/** `told`: the table says that nobody can go on. `answered`: a bot has put a plain tile at the other end. */
type Step = "before" | "played" | "told" | "answered";

const REST: readonly Tile[] = [{ side1: 0, side2: 2 }, { side1: 1, side2: 4 }];
const VERDICT: Verdict = { kind: "out", winner: 0, gain: 21, pips: [0, 8, 6, 7], addends: [8, 6, 7] };
const BLOCKED: Verdict = { ...VERDICT, kind: "blocked", pips: [7, 8, 6, 7] };
const noop = (): void => undefined;

/** `count` tiles, the last of them at the right end, a double if one is asked for. */
function lineOf(count: number, double: boolean): readonly PlacedTile[] {
  const tiles = Array.from({ length: count }, (_, nth): PlacedTile => ({ left: CHAIN[nth]!, right: CHAIN[nth + 1]!, seat: 0 }));
  const end = CHAIN[count - 1]!;
  if (!double) return tiles;
  return [...tiles.slice(0, -1).filter(({ left, right }) => left !== right || left !== end), { left: end, right: end, seat: 0 }];
}

/** So many tiles each of the others holds where one of them is turned up. */
const HELD = 5;

interface Shown {
  readonly step: Step;
  /** A bot's tile comes after the slammed one: the line is without it until then. */
  readonly answer: boolean;
}

function sceneOf(effect: Effect, kind: Kind, count: number, end: "left" | "right", { step, answer }: Shown, turnsUp: TurnsUp, before: OpenBefore): TableScene {
  const isAnswered = step === "answered";
  // The bot's tile lies at the end where the slammed one does not.
  const right = lineOf(count, kind === "double")
    .map((tile, nth): PlacedTile => (answer && nth === 0 ? { ...tile, seat: 1 } : tile))
    .slice(answer && !isAnswered ? 1 : 0);
  const whole = end === "right" ? right : right.map(({ left, right: other, ...rest }) => ({ ...rest, left: other, right: left })).reverse();
  const own = end === "right" ? whole.length - 1 : 0;
  const played = whole[own]!;
  const at = isAnswered ? whole.length - 1 - own : own;
  const isPlayed = step !== "before";
  const over = (kind === "out" && isPlayed) || step === "told";
  const verdict = over ? (kind === "out" ? VERDICT : BLOCKED) : null;
  const middle = isAnswered ? Math.floor((whole.length - 1) / 2) + (end === "right" ? 1 : 0) : Math.floor(whole.length / 2);
  const rest = kind === "out" ? [] : REST;
  const passing = isPlayed && !isAnswered && !over && (kind === "pass" || kind === "blocked") ? 1 : null;
  const charged = { side1: played.left, side2: played.right };
  const others: readonly [ShownHand, ShownHand, ShownHand] = turnsUp === "Nobody" || over ? [[{ side1: 4, side2: 4 }], [{ side1: 2, side2: 4 }], [{ side1: 3, side2: 4 }]] : [HELD, HELD, HELD];
  return {
    view: {
      line: isPlayed ? whole : whole.filter((_, nth) => nth !== at),
      first: isPlayed || end === "right" ? middle : middle - 1,
      last: isPlayed && !over ? at : null,
      newest: isPlayed ? at : null,
      hands: [isPlayed ? rest : [...rest, charged], ...others],
      open: over,
      turn: over ? null : isPlayed ? 1 : 0,
      passing,
      ends: null
    },
    seats: spSeats({ name: "Marta", avatarUrl: null, title: null, loadout: { slam: EFFECTS[effect] ?? undefined } }, PLAIN_BOTS),
    self: true,
    round: 2,
    target: 100,
    totals: [over ? 41 : 20, 15, 0, 33],
    verdict,
    history: [{ round: 1, kind: "out", winner: 0, gain: 20 }, ...(over ? [{ round: 2, kind: "out", winner: 0, gain: 21 } as const] : [])],
    hand: { playable: [], myTurn: false, picked: null },
    lastRound: false,
    onward: { kind: "button" },
    clock: null,
    lightning: over ? { revealed: [] } : lightningOf({ turnsUp, before, own: REST[1]!, charged, hasStruck: isPlayed })
  };
}

/** Classic Domino's own table, with a tile to slam at either end of a short or a whole line. It is laid out by the window, so it comes once there is one. */
export function ClassicSlamTable(shown: TableProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);
  return open ? <Table {...shown} /> : null;
}

interface TableProps {
  readonly locale: Locale;
  readonly room: "sp" | "mp";
}

function Table({ locale, room }: TableProps) {
  const { viewport, at } = useTablePlaces();
  const t = classicTexts(locale);
  const [effect, setEffect] = useState<Effect>("Emerald Wave");
  const [tile, setTile] = useState<keyof typeof TILES>("Wins the round");
  const [line, setLine] = useState<keyof typeof LINES>("Short");
  const [end, setEnd] = useState<keyof typeof ENDS>("Right");
  const [turnsUp, setTurnsUp] = useState<TurnsUp>("Nobody");
  const [before, setBefore] = useState<OpenBefore>("None");
  const [shown, setShown] = useState<Shown>({ step: "before", answer: false });
  const { cues, onCue, run } = useSteps();

  const kind = TILES[tile];
  const scene = sceneOf(effect, kind, LINES[line], ENDS[end], shown, turnsUp, before);
  const moment = classicMoment(scene, { result: false, countdown: null, fromStart: false });
  const landing = useLanding(moment, classicPlay(scene), onCue, classicLightning(scene));

  const slam = (answer: boolean): void => {
    const show = (step: Step) => (): void => setShown({ step, answer });
    show("before")();
    if (answer) run([show("played"), show("answered")], ANSWER_MS);
    else run([show("played"), ...(kind === "blocked" ? [show("told")] : [])], 2500);
  };

  return (
    <TableShell
      viewport={viewport}
      at={at}
      label="Classic Domino"
      room={room}
      exitLabel="Exit"
      onExit={noop}
      outside={
        <>
          <SlamEffect moment={moment} play={landing.play} live onCue={landing.onCue} />
          <section className={styles.panel} aria-label="Slams">
            <Choice name="Effect" of={EFFECTS} chosen={effect} onChoose={setEffect} />
            <Choice name="Tile" of={TILES} chosen={tile} onChoose={setTile} />
            <Choice name="Line" of={LINES} chosen={line} onChoose={setLine} />
            <Choice name="End" of={ENDS} chosen={end} onChoose={setEnd} />
            <Choice name="Turns up" of={TURNS_UP} chosen={turnsUp} onChoose={setTurnsUp} />
            <Choice name="Open before" of={OPEN_BEFORE} chosen={before} onChoose={setBefore} />
            <button type="button" onClick={() => slam(false)}>Slam</button>
            <button type="button" onClick={() => slam(true)}>Slam, and a bot answers</button>
            <output ref={cues} />
          </section>
        </>
      }
    >
      <TableContent scene={landedScene(scene, landing)} at={at} t={t} locale={locale} phone={viewport.phone} emblem={tableEmblem(CLASSIC_EMBLEM_SRC)} onTap={noop} onEnd={noop} onNext={noop} />
    </TableShell>
  );
}
