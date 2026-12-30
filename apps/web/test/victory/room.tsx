import type { PublicLoadout } from "@domino-poker/shared";
import { act, render } from "@testing-library/react";
import { vi } from "vitest";

import { MpGameTable } from "../../components/mp/MpGameTable";
import { cupTableView } from "../../lib/cup/table/tableView";
import { getAppStrings } from "../../lib/i18n";
import { initialClientView } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame, seatsOf, type SeatFrameInput } from "../cup/table/messages";

const noop = (): void => undefined;
const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
export const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

export type Looks = Partial<Record<0 | 1 | 2 | 3, PublicLoadout>>;
export interface EndOfRoom {
  readonly play: (sound: string) => void;
  /** What the server says of the end beside its winner. */
  readonly more?: Partial<MpGameTableView>;
  /** The last tile is down, and the match goes on to its end. */
  readonly onLastTile?: () => void;
  /** The match is over, and its winner is not shown yet. */
  readonly onOver?: () => void;
}

/** A multiplayer room as its last tile is played, until its winner, who sits in seat 2 and is called Aleks77, is due. */
export async function endOfRoom(looks: Looks, { play, more = {}, onLastTile = noop, onOver = noop }: EndOfRoom) {
  const trick = [1, 2, 3, 0].map((playerIndex) => ({ playerIndex, tile: { side1: 6, side2: 6 } }));
  const seats = seatsOf(Object.fromEntries(Object.entries(looks).map(([seat, loadout]) => [seat, { loadout }])));
  const frame = (whole: boolean, over = false): SeatFrameInput => ({
    seats,
    game: { phase: over ? "gameEnd" : whole ? "roundEnd" : "playing", currentRound: 2, totalRounds: 2, completedTricks: Array.from({ length: whole ? 7 : 6 }, () => trick), currentTrick: whole ? [] : trick.slice(0, 3) }
  });
  const room = (input: SeatFrameInput, extra: Partial<MpGameTableView> = {}) => (
    <MpGameTable
      audio={{ play } as unknown as AudioSettings}
      labels={getAppStrings("en")}
      table={{ ...cupTableView(seatFrame(input), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }), ...extra }}
      view={{ ...initialClientView, connection: "connected" }}
      hint={hint}
      ownsBot={false}
      onSubmitBid={noop}
      onSubmitMove={noop}
      onExitToLobby={noop}
      onLeaveFinishedGame={noop}
    />
  );
  const view = render(room(frame(false)));
  view.rerender(room(frame(true)));
  await wait(800);
  onLastTile();
  view.rerender(room(frame(true, true), { winnerSeatIndex: 2, standingsSeatOrder: [2, 0, 1, 3], ...more }));
  await wait(0);
  onOver();
  await wait(300);
  return view;
}
