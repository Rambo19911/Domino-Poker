"use client";

import type { cup } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useLiveConnection } from "../../live/LiveConnection";
import type { LinkState, SharedConnection } from "../../live/sharedConnection";

import { CupLive, type CupLiveSnapshot, type ListAnswer, type PlayersPage, type PlayersQuery, type TableChannel } from "./cupLive";
import { EMPTY_LIVE, type LiveState } from "./liveState";
import { cupTopics, playedOf, shownStage } from "./topics";

/**
 * The cup's live data for the screens: the topics held, the state of the
 * socket, the stage the tables show, and the lists and tables on request.
 *
 * The cup holds the app's connection while the arena is open, and while the
 * account is in play wherever it is in the app (its table must be able to
 * reach it). Otherwise it follows nothing.
 */
export interface CupLiveApi {
  readonly link: LinkState;
  readonly state: LiveState;
  /** The stage the tables show; null while nothing is played. */
  readonly stage: number | null;
  /** Shows a stage; null follows the one being played. */
  showStage(index: number | null): void;
  players(query: PlayersQuery): Promise<ListAnswer<PlayersPage>>;
  champions(): Promise<ListAnswer<readonly cup.ChampionRow[]>>;
  /** For slice 5d: the cup's tables on the same socket. */
  readonly table: TableChannel;
}

const lives = new WeakMap<SharedConnection, CupLive>();

/** One cup per connection, however often React mounts what asks for it. */
function cupLiveOf(connection: SharedConnection): CupLive {
  const known = lives.get(connection);
  if (known !== undefined) return known;
  const live = new CupLive(connection);
  lives.set(connection, live);
  return live;
}

const IDLE: CupLiveSnapshot = { link: "idle", state: EMPTY_LIVE };
const noStore = (): (() => void) => () => undefined;
const idle = (): CupLiveSnapshot => IDLE;

export function useCupLive(options: {
  readonly enabled: boolean;
  /** Who looks; null while it is not known yet. */
  readonly identity: string | null;
  readonly signedIn: boolean;
  readonly arenaOpen: boolean;
  /** The account holds a seat, or is about to: checked in, playing, waiting for its next table. */
  readonly inPlay: boolean;
}): CupLiveApi | null {
  const { enabled, identity, signedIn, arenaOpen, inPlay } = options;
  const connection = useLiveConnection();
  const live = useMemo(() => (enabled && connection !== null ? cupLiveOf(connection) : null), [enabled, connection]);
  const snapshot = useSyncExternalStore(live?.subscribe ?? noStore, live?.getSnapshot ?? idle, live?.getSnapshot ?? idle);
  const [picked, setPicked] = useState<number | null>(null);

  const holding = live !== null && identity !== null && (arenaOpen || inPlay);
  const played = playedOf(snapshot.state);
  const stage = shownStage(played, picked);
  const myStage = snapshot.state.me?.data.seat?.stage ?? null;

  useEffect(() => {
    if (!holding || connection === null) return;
    return connection.hold("cup");
  }, [holding, connection]);

  // The same list again sends nothing: see `CupLive.follow`.
  useEffect(() => {
    live?.follow(holding ? cupTopics({ signedIn, arenaOpen, stage, myStage }) : []);
  }, [live, holding, signedIn, arenaOpen, stage, myStage]);

  useEffect(() => {
    live?.forgetMe();
  }, [live, identity]);

  const showStage = useCallback((index: number | null) => setPicked(index), []);

  return useMemo(
    () =>
      live === null
        ? null
        : {
            link: snapshot.link,
            state: snapshot.state,
            stage,
            showStage,
            players: (query: PlayersQuery) => live.players(query),
            champions: () => live.champions(),
            table: live.table
          },
    [live, snapshot, stage, showStage]
  );
}
