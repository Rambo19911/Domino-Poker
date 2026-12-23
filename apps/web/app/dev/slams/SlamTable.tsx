"use client";

import { tileKey, type DominoTile, type RevealedTile } from "@domino-poker/core";
import { useState } from "react";

import { MpDesktopTable } from "../../../components/mp/MpDesktopTable";
import { LightningNews } from "../../../components/mp/LightningTiles";
import { MpMobileTable } from "../../../components/mp/MpMobileTable";
import { SlamEffect } from "../../../components/SlamEffect";
import { roomMoment } from "../../../lib/audio/tableMoment";
import { getAppStrings, type Locale } from "../../../lib/i18n";
import { useIsPhonePortrait } from "../../../lib/mobileStage";
import { useStageContainLayout } from "../../../lib/mp/desktopStage";
import type { MpGameTableView, MpTableSeat, MpTrickPlay, VisualSeat } from "../../../lib/mp/gameTableView";
import { slamMoment } from "../../../lib/slam/moment";
import { roomLightning } from "../../../lib/slam/strike";
import { useLanding } from "../../../lib/slam/useLanding";
import { LOGO_SRC } from "../../../lib/site";
import { useAudioSettings } from "../../../lib/useAudioSettings";
import { ANSWER_MS, Choice, EFFECTS, useSteps, type Effect } from "./controls";
import styles from "./slams.module.css";

/** One tile for each row of the rule in `lib/slam/moment.ts`. */
const TILES = {
  "Plain tile": { side1: 5, side2: 4 },
  Ace: { side1: 5, side2: 5 },
  Trump: { side1: 1, side2: 3 },
  "Top trump": { side1: 1, side2: 1 },
  "Decides a bid": { side1: 6, side2: 5 }
} as const;

type Kind = keyof typeof TILES;

const NAMES = ["Marta", "Cids", "Aleks77", "Anna"];
/** What lies in the trick before; the last of them is slammed too. */
const UNDER: readonly DominoTile[] = [{ side1: 5, side2: 2 }, { side1: 5, side2: 0 }, { side1: 1, side2: 5 }];
/** The plain tile a bot puts down after the slammed one. */
const ANSWER: DominoTile = { side1: 5, side2: 3 };
const REST: readonly DominoTile[] = [{ side1: 6, side2: 6 }, { side1: 4, side2: 4 }, { side1: 2, side2: 0 }, { side1: 6, side2: 0 }, { side1: 3, side2: 2 }, { side1: 4, side2: 2 }];
/** Whose tile the slammed one turns up, by the seat; the player's own is one of the hand above. */
const TURNS_UP = { Nobody: null, Left: 1, Top: 2, Right: 3, "Own hand": 0 } as const;
type TurnsUp = keyof typeof TURNS_UP;
/** The tiles of the same player that were open before. */
const OPEN_BEFORE = { None: 0, One: 1, Two: 2 } as const;
const OPENED: readonly DominoTile[] = [{ side1: 3, side2: 3 }, { side1: 4, side2: 0 }, { side1: 6, side2: 4 }];
/** For how long a room's table holds a whole trick (`lib/mp/useTrickFreeze.ts`). */
const HELD_MS = 1500;
/** The played one lies in the middle of the hand. */
const PLACE_IN_HAND = 3;

const noop = (): void => undefined;

/** What the table shows: how many tiles of the trick lie on it, and which trick it is. */
interface Shown {
  readonly down: number;
  /** It is the last trick of its round. */
  readonly over: boolean;
  /** The player's own tile is the third, and a bot answers it with a plain one; otherwise it is the last. */
  readonly answered: boolean;
  /** The table has let the whole trick go. */
  readonly taken?: boolean;
}

/** What Lightning has turned up by now, and the tile it will strike with. */
function lightningOf(tile: DominoTile, { down, answered }: Shown, turnsUp: TurnsUp, before: number): Pick<MpGameTableView, "revealed" | "chargedTile"> {
  const seat = TURNS_UP[turnsUp];
  if (seat === null) return {};
  const hasStruck = down >= (answered ? 3 : 4);
  const open = OPENED.slice(0, before).map((each): RevealedTile => ({ seat, tile: each }));
  const hit: RevealedTile = { seat, tile: seat === 0 ? REST[5]! : OPENED[2]! };
  return hasStruck ? { revealed: [...open, hit] } : { revealed: open, chargedTile: tile };
}

/** The first `down` tiles of a trick. */
const trickOf = (tile: DominoTile, { down, answered }: Shown): readonly MpTrickPlay[] =>
  (answered ? [...UNDER.slice(0, 2), tile, ANSWER] : [...UNDER, tile]).slice(0, down).map((played, nth) => {
    const seat = ((nth + (answered ? 2 : 1)) % 4) as VisualSeat;
    return { gameSeatIndex: seat, visualSeat: seat, displayId: NAMES[seat], isAI: false, tile: played, declaredNumber: nth === 0 ? 5 : undefined };
  });

/** The table with those tiles on it. */
function tableOf(tile: DominoTile, shown: Shown): MpGameTableView {
  const { down, over, answered } = shown;
  const trick = trickOf(tile, shown);
  const whole = down === 4;
  const seats = NAMES.map<MpTableSeat>((displayId, seat) => ({
    gameSeatIndex: seat,
    visualSeat: seat as VisualSeat,
    displayId,
    avatar: `avatar-0${seat + 1}`,
    title: undefined,
    rankBadge: undefined,
    isViewer: seat === 0,
    isAI: false,
    isHost: false,
    isActive: seat === 0,
    isDealer: seat === 1,
    // The player on the right plays the third tile, the player's own is the fourth.
    handCount: seat === 3 && down < 3 ? 7 : 6,
    bid: 2,
    tricksWon: over && seat === 0 ? 2 : 1,
    totalScore: 40 + seat * 10,
    connectionState: "connected",
    status: "active"
  }));
  const hand = [...REST];
  if (down < (answered ? 3 : 4)) hand.splice(PLACE_IN_HAND, 0, tile);
  return {
    phase: over && whole ? "roundEnd" : "playing",
    currentRound: 3,
    totalRounds: 7,
    completedTrickCount: over ? (whole ? 7 : 6) : whole ? 5 : 4,
    seats,
    viewerSeat: seats[0],
    viewerHand: hand,
    viewerValidTileKeys: hand.map(tileKey),
    // As the server sends it: a whole trick is a finished one, and the table holds it for a while.
    trick: whole ? [] : trick,
    lastCompletedTrick: whole ? trick : undefined,
    lastTrickWinnerSeatIndex: undefined,
    leadTile: UNDER[0],
    requiredNumber: 5,
    isTrumpLead: false,
    isAceLead: false,
    isViewerTurn: true,
    turnAction: "move",
    deadlineAt: undefined,
    turnId: "turn",
    preGameStartsAt: undefined,
    winnerSeatIndex: undefined,
    standingsSeatOrder: [],
    pot: 0
  };
}

export function SlamTable({ locale }: { readonly locale: Locale }) {
  const labels = getAppStrings(locale);
  const audio = useAudioSettings();
  const phone = useIsPhonePortrait();
  const layout = useStageContainLayout();
  const [effect, setEffect] = useState<Effect>("Emerald Wave");
  const [kind, setKind] = useState<Kind>("Trump");
  const [turnsUp, setTurnsUp] = useState<TurnsUp>("Nobody");
  const [before, setBefore] = useState<keyof typeof OPEN_BEFORE>("None");
  const [shown, setShown] = useState<Shown>({ down: 3, over: false, answered: false });
  const { cues, onCue, run } = useSteps();

  const tile = TILES[kind];
  const table = { ...tableOf(tile, shown), ...lightningOf(tile, shown, turnsUp, OPEN_BEFORE[before]) };

  /** Puts the table back as it was, and then plays the trick's last tiles from the `first`, `gap` ms apart. */
  const play = (first: number, gap: number, { over = false, answered = false } = {}): void => {
    setShown({ down: first - 1, over, answered });
    run(Array.from({ length: 5 - first }, (_, at) => () => setShown({ down: first + at, over, answered })), gap);
  };
  const playAndTake = (): void => {
    setShown({ down: 3, over: false, answered: false });
    run([false, true].map((taken) => () => setShown({ down: 4, over: false, answered: false, taken })), HELD_MS);
  };

  const taken = table.seats.map(({ bid, tricksWon }) => ({ bid, taken: tricksWon }));
  const isOwn = shown.down === (shown.answered ? 3 : 4);
  const decides = kind === "Decides a bid" && isOwn;
  const moment = slamMoment(isOwn ? tile : shown.down === 4 ? ANSWER : UNDER[shown.down - 1]!, {
    trick: UNDER.slice(0, shown.down - 1),
    // The bid of the tile's own player is passed by one with this trick.
    seats: decides ? taken.map((seat, nth) => (nth === 0 ? { bid: 1, taken: 2 } : seat)) : taken,
    taker: decides ? 0 : null
  });

  const seen = roomMoment(table);
  const landing = useLanding(seen, { effect: EFFECTS[effect], moment, nth: shown.down }, onCue, roomLightning(table));

  const onTable = {
    labels,
    table,
    lightning: landing.lightning,
    trick: shown.taken === true ? [] : trickOf(tile, shown),
    frozen: false,
    activeSeatIndex: 0,
    isViewerTurn: true,
    validTileKeys: new Set(table.viewerValidTileKeys),
    remainingSeconds: undefined,
    preGameSeconds: undefined,
    errorToast: null,
    onTileClick: noop,
    tableLogo: LOGO_SRC
  };

  return (
    <>
      {phone ? (
        <MpMobileTable {...onTable} viewerHand={table.viewerHand} onLeave={noop} />
      ) : (
        <MpDesktopTable {...onTable} audio={audio} stageLayout={layout} onShowRules={noop} onShowExit={noop} />
      )}
      <LightningNews labels={labels} revealed={landing.lightning.revealed} nameOf={(seat) => (seat === 0 ? null : NAMES[seat]!)} />
      <SlamEffect moment={seen} play={landing.play} live onCue={landing.onCue} />
      <section className={styles.panel} aria-label="Slams">
        <Choice name="Effect" of={EFFECTS} chosen={effect} onChoose={setEffect} />
        <Choice name="Tile" of={TILES} chosen={kind} onChoose={setKind} />
        <Choice name="Turns up" of={TURNS_UP} chosen={turnsUp} onChoose={setTurnsUp} />
        <Choice name="Open before" of={OPEN_BEFORE} chosen={before} onChoose={setBefore} />
        <button type="button" onClick={() => play(4, 0)}>Slam</button>
        <button type="button" onClick={playAndTake}>Slam, and the trick is taken</button>
        <button type="button" onClick={() => play(3, 50)}>Two, 50 ms apart</button>
        <button type="button" onClick={() => play(3, ANSWER_MS, { answered: true })}>Slam, and a bot answers</button>
        <button type="button" onClick={() => play(4, 0, { over: true })}>Last of the round</button>
        <output ref={cues} />
      </section>
    </>
  );
}
