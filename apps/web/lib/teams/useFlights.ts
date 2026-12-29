"use client";

import type { PublicKey } from "@domino-poker/shared";
import { useContext, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { PresenceContext } from "../../components/usePresence";
import { bringCoin, coinFlight, endFlights, seenAt } from "../effects/coinFlight";
import { crownFlight, type CrownPlaces } from "../effects/crownFlight";
import { useSocialNews } from "../social/useSocial";
import type { NewLeader } from "./crown";
import type { InTeam, PartProps } from "./parts";
import type { Body, Deed, Said } from "./teamsApi";
import type { Team } from "./useTeam";

export interface Flights {
  /** The presses, after which the coins they have moved fly. */
  readonly press: Team["press"];
  /** The player has just seen that somebody else leads now. */
  readonly onNewLeader: (leader: NewLeader) => void;
}

/**
 * What flies in the screen of a team: own coins into the safe or the crystal, those of the bank to whoever gets them, and the
 * crown to a new leader. All of it has happened already, and nothing waits for it. What was done with the keyboard sends nothing
 * off. The coins of the crystal fly when `useIncome` says so (`crystalPays`).
 */
export function useFlights({ state, press }: Pick<PartProps<InTeam>, "state" | "press">): Flights {
  const last = useLastPress();
  const team = useRef(state);
  useEffect(() => {
    team.current = state;
  });
  const isClosing = useContext(PresenceContext) === "closing";
  useEffect(() => (isClosing ? endFlights() : undefined), [isClosing]);
  useEffect(() => {
    bringCoin();
    return endFlights;
  }, []);
  useGiftsToMe(state);
  const crown = useCrown(state);
  return {
    press: async (deed, body) => {
      // As they were when it was pressed: a request that was answered is not in the team any more.
      const [{ isByHand, isInChat }, now] = [last.current, team.current];
      const outcome = await press(deed, body);
      if (outcome.ok && isByHand) moveCoins({ deed, body, said: outcome.said } as Done, now, isInChat);
      return outcome;
    },
    onNewLeader: (leader) => {
      if (leader.by !== meIn(state) || last.current.isByHand) crown(leader);
    }
  };
}

export const meIn = ({ members }: InTeam): PublicKey | undefined => members.find(({ isMe }) => isMe)?.player.u;

interface LastPress {
  readonly isByHand: boolean;
  readonly isInChat: boolean;
}

/** What was pressed last on the page since the screen is there. */
function useLastPress(): RefObject<LastPress> {
  const last = useRef<LastPress>({ isByHand: true, isInChat: false });
  useEffect(() => {
    // The keyboard's press counts no clicks.
    const note = ({ detail, target }: MouseEvent): void => void (last.current = { isByHand: detail > 0, isInChat: target instanceof Element && target.closest(".tmChat") !== null });
    document.addEventListener("click", note, true);
    return () => document.removeEventListener("click", note, true);
  }, []);
  return last;
}

// ---- coins ----

const find = <Part extends Element = Element>(selector: string): Part | null => document.querySelector<Part>(selector);
export const safe = (): Element | null => find(".tmBank > .tmSafe");
/** The first line of the window for own coins: what one has. */
const ownPurse = (): Element | null => find(".tmAmount .tmSums dd");
/** Where the coins of the crystal go in and come out. */
export const heart = (): Element | null => find(".tmCrystal > .tmHeart");
const rowOf = (u: PublicKey | null): string => `.tmMembers [data-u="${u}"]`;
const faceOf = (u: PublicKey): Element | null => find(`${rowOf(u)} .cupAvatar`);

/** The crystal pays the bank. */
export const crystalPays = (coins: number): void => coinFlight(heart(), [safe()], coins);

/** A press the server has done. */
type Done = { readonly [D in Deed]: { readonly deed: D; readonly body: Body<D>; readonly said: Said<D> } }[Deed];

function moveCoins({ deed, body, said }: Done, { members, requests }: InTeam, isInChat: boolean): void {
  switch (deed) {
    case "deposit":
      return coinFlight(ownPurse(), [safe()], body.amount);
    case "invest":
      return coinFlight(ownPurse(), [heart()], said.amount);
    case "give":
      return coinFlight(safe(), body.player === null ? members.map(({ player }) => faceOf(player.u)) : [faceOf(body.player as PublicKey)], body.amount);
    case "grant": {
      const asked = requests.filter(({ requestId }) => body.items.some((item) => item.requestId === requestId));
      return coinFlight(safe(), asked.map(({ requestId, player }) => faceAt(requestId, player.u, isInChat)), Math.max(...body.items.map(({ amount }) => amount)));
    }
  }
}

/** The face of whoever has asked: where the leader has said yes, or else where it is seen. */
function faceAt(requestId: string, u: PublicKey, isInChat: boolean): Element | null {
  const inList = find(`.tmRequests [data-request="${requestId}"] .cupAvatar`);
  const inChat = find(`.tmChat [data-request="${requestId}"]`)?.closest("[data-seq]")?.firstElementChild ?? null;
  return [...(isInChat ? [inChat, inList] : [inList, inChat]), faceOf(u)].find((face) => seenAt(face) !== null) ?? null;
}

/** The leader gives something to whoever plays here. */
function useGiftsToMe(state: InTeam): void {
  const me = meIn(state);
  useSocialNews((message) => {
    if (message.type !== "SOCIAL_TEAM_LINE" || me === undefined) return;
    const { line } = message;
    if (line.kind !== "gaveEach" && !(line.kind === "granted" && line.player.u === me)) return;
    // What the leader gives themself has flown after the press.
    if (line.by !== null && line.by.u !== me) coinFlight(safe(), [faceOf(me)], line.amount);
  });
}

// ---- the crown ----

/** So long after it has come the screen has opened, and has been looked at for a moment. */
export const OPENS_MS = 1_000;

/** From nobody it does not fly: that is so when it is not known who led, or when they lead again. */
const placesOf = ({ from, to }: NewLeader): CrownPlaces => ({
  crown: find<HTMLImageElement>(`${rowOf(to)} .tmMate > img`),
  newName: find(`${rowOf(to)} .tmMate > span`),
  oldName: from === to ? null : find(`${rowOf(from)} .tmMate > span`)
});

/** Hears of a new leader, and lets the crown fly when the list of the members shows them too. */
function useCrown({ members }: InTeam): (leader: NewLeader) => void {
  const due = useRef<NewLeader | null>(null);
  const cameAt = useRef(Infinity);
  const leads = members.find(({ isLeader }) => isLeader)?.player.u ?? null;
  const settle = (): void => {
    const now = due.current;
    if (now === null || now.to !== leads) return;
    due.current = null;
    crownFlight(placesOf(now), Math.max(0, cameAt.current + OPENS_MS - performance.now()));
  };
  const latest = useRef(settle);
  useLayoutEffect(() => {
    latest.current = settle;
  });
  useLayoutEffect(() => {
    cameAt.current = performance.now();
  }, []);
  // Before the crown is seen beside the new name.
  useLayoutEffect(() => latest.current(), [leads]);
  return (leader) => {
    due.current = { ...leader, from: due.current?.from ?? leader.from };
    latest.current();
  };
}
