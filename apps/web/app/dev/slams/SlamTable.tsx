"use client";

import { tileKey, type DominoTile } from "@domino-poker/core";
import { useCallback, useEffect, useRef, useState } from "react";

import { MpDesktopTable } from "../../../components/mp/MpDesktopTable";
import { MpMobileTable } from "../../../components/mp/MpMobileTable";
import { SlamEffect } from "../../../components/SlamEffect";
import { roomMoment } from "../../../lib/audio/tableMoment";
import { getAppStrings, type Locale } from "../../../lib/i18n";
import { useIsPhonePortrait } from "../../../lib/mobileStage";
import { useStageContainLayout } from "../../../lib/mp/desktopStage";
import type { MpGameTableView, MpTableSeat, MpTrickPlay, VisualSeat } from "../../../lib/mp/gameTableView";
import type { Point } from "../../../lib/slam/geometry";
import { slamMoment } from "../../../lib/slam/moment";
import type { SlamCue } from "../../../lib/slam/player";
import { stagePlaces, tableTiles } from "../../../lib/slam/tableTiles";
import { LOGO_SRC } from "../../../lib/site";
import { useAudioSettings } from "../../../lib/useAudioSettings";
import styles from "./slams.module.css";

const EFFECTS = { "Plain knock": null, "Emerald Wave": "slam.emerald-wave", "Golden Sparks": "slam.gold-sparks" } as const;

/** One tile for each row of the rule in `lib/slam/moment.ts`. */
const TILES = {
  "Plain tile": { side1: 5, side2: 4 },
  Ace: { side1: 5, side2: 5 },
  Trump: { side1: 1, side2: 3 },
  "Top trump": { side1: 1, side2: 1 },
  "Decides a bid": { side1: 6, side2: 5 }
} as const;

type Effect = keyof typeof EFFECTS;
type Kind = keyof typeof TILES;

const NAMES = ["Marta", "Cids", "Aleks77", "Anna"];
/** What lies in the trick before; the last of them is slammed too. */
const UNDER: readonly DominoTile[] = [{ side1: 5, side2: 2 }, { side1: 5, side2: 0 }, { side1: 1, side2: 5 }];
const REST: readonly DominoTile[] = [{ side1: 6, side2: 6 }, { side1: 4, side2: 4 }, { side1: 2, side2: 0 }, { side1: 6, side2: 0 }, { side1: 3, side2: 2 }, { side1: 4, side2: 2 }];
/** The played one lies in the middle of the hand. */
const PLACE_IN_HAND = 3;

const noop = (): void => undefined;

/** The first `down` tiles of a trick; the player's own is the last. */
const trickOf = (tile: DominoTile, down: number): readonly MpTrickPlay[] =>
  [...UNDER, tile].slice(0, down).map((played, nth) => {
    const seat = ((nth + 1) % 4) as VisualSeat;
    return { gameSeatIndex: seat, visualSeat: seat, displayId: NAMES[seat], isAI: false, tile: played, declaredNumber: nth === 0 ? 5 : undefined };
  });

/** The table with those tiles on it. `over`: it is the last trick of its round. */
function tableOf(tile: DominoTile, down: number, over: boolean): MpGameTableView {
  const trick = trickOf(tile, down);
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
    handCount: 6,
    bid: 2,
    tricksWon: over && seat === 0 ? 2 : 1,
    totalScore: 40 + seat * 10,
    connectionState: "connected",
    status: "active"
  }));
  const hand = [...REST];
  if (!whole) hand.splice(PLACE_IN_HAND, 0, tile);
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

/** Where the `nth` tile of the trick lay: the player's own in the hand, the one before in the hand of the player on the right. */
function whereFrom(nth: number): Point | null {
  const table = tableTiles(document);
  const place = nth === 4 ? table?.hand[PLACE_IN_HAND] : table?.others.at(-1);
  return !table || !place ? null : stagePlaces(table.stage).centreOf(place);
}

export function SlamTable({ locale }: { readonly locale: Locale }) {
  const labels = getAppStrings(locale);
  const audio = useAudioSettings();
  const phone = useIsPhonePortrait();
  const layout = useStageContainLayout();
  const [effect, setEffect] = useState<Effect>("Emerald Wave");
  const [kind, setKind] = useState<Kind>("Trump");
  const [shown, setShown] = useState({ down: 3, over: false, from: null as Point | null });
  /** Written straight onto the page: drawing the table again as a tile strikes would be measured with the effect. */
  const cues = useRef<HTMLOutputElement | null>(null);
  const startedAt = useRef(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  const tile = TILES[kind];
  const table = tableOf(tile, shown.down, shown.over);

  /** Puts the table back as it was, and then plays the trick's last tiles from the `first`, `gap` ms apart. */
  const play = (first: number, gap: number, over: boolean): void => {
    timers.current.forEach(window.clearTimeout);
    setShown({ down: first - 1, over, from: null });
    if (cues.current) cues.current.textContent = "";
    timers.current = Array.from({ length: 5 - first }, (_, at) =>
      window.setTimeout(() => {
        if (at === 0) startedAt.current = performance.now();
        setShown({ down: first + at, over, from: whereFrom(first + at) });
      }, 100 + at * gap)
    );
  };

  const onCue = useCallback(({ cue, heard }: SlamCue): void => {
    const at = Math.round(performance.now() - startedAt.current);
    if (cues.current) cues.current.textContent += `${cues.current.textContent ? ", " : ""}${cue}${heard ? "" : " (silent)"} ${at} ms`;
  }, []);

  const taken = table.seats.map(({ bid, tricksWon }) => ({ bid, taken: tricksWon }));
  const decides = kind === "Decides a bid" && shown.down === 4;
  const moment = slamMoment(shown.down === 4 ? tile : UNDER[shown.down - 1]!, {
    trick: UNDER.slice(0, shown.down - 1),
    // The bid of the tile's own player is passed by one with this trick.
    seats: decides ? taken.map((seat, nth) => (nth === 0 ? { bid: 1, taken: 2 } : seat)) : taken,
    taker: decides ? 0 : null
  });

  const onTable = {
    labels,
    table,
    trick: trickOf(tile, shown.down),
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
      <SlamEffect
        moment={roomMoment(table)}
        play={{ effect: EFFECTS[effect], moment, nth: shown.down, from: shown.from }}
        live
        onCue={onCue}
      />
      <section className={styles.panel} aria-label="Slams">
        <Choice name="Effect" of={EFFECTS} chosen={effect} onChoose={setEffect} />
        <Choice name="Tile" of={TILES} chosen={kind} onChoose={setKind} />
        <button type="button" onClick={() => play(4, 0, false)}>Slam</button>
        <button type="button" onClick={() => play(3, 50, false)}>Two, 50 ms apart</button>
        <button type="button" onClick={() => play(4, 0, true)}>Last of the round</button>
        <output ref={cues} />
      </section>
    </>
  );
}

function Choice<Name extends string>({ name, of, chosen, onChoose }: { readonly name: string; readonly of: Readonly<Record<Name, unknown>>; readonly chosen: Name; readonly onChoose: (name: Name) => void }) {
  return (
    <label>
      {name}
      <select value={chosen} onChange={(event) => onChoose(event.target.value as Name)}>
        {Object.keys(of).map((each) => (
          <option key={each}>{each}</option>
        ))}
      </select>
    </label>
  );
}
