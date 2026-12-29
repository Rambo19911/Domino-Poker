"use client";

import { teamBehindLinkSchema, teamListSchema, type TeamBehindLink, type TeamList } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { LatestAnswer, useLatestAnswer } from "../friends/latestAnswer";
import type { Viewer } from "../friends/viewer";
import { Kept } from "../social/Kept";
import { useSocialNews } from "../social/useSocial";
import { useSwitches } from "../switches/useSwitches";
import { HALL_CREST_WIDTH, HEAD_CREST_WIDTH } from "./crest";
import { mine } from "./mine";
import { isTeamNews, teamState, type AllHeard, type TeamState } from "./model";
import { doTeamDeed, type Body, type Deed, type Outcome } from "./teamsApi";
import { useIsPhone } from "./useIsPhone";
import { useSteadyCrest } from "./useSteadyCrest";

const list = new LatestAnswer<TeamList>("/teams/list", teamListSchema);

/** One press of the player, with what it is about. */
export type Press = { readonly [D in Deed]: { readonly deed: D; readonly body: Body<D> } }[Deed];

/** The presses whose end the page does not show yet, whichever window they were made in. */
class PressesOnWay extends Kept<readonly Press[]> {
  constructor() {
    super([]);
  }

  add(press: Press): void {
    this.become([...this.get(), press]);
  }

  end(press: Press): void {
    this.become(this.get().filter((one) => one !== press));
  }
}
const pressesOnWay = new PressesOnWay();

export interface Team {
  readonly state: TeamState;
  /**
   * Does something in Teams. The answer comes as soon as the server gives it, or says why not; a guest is refused at once.
   * `body` names the team, the member and the request that were on the screen: a press that comes late then does nothing to others.
   */
  readonly press: <D extends Deed>(deed: D, body: Body<D>) => Promise<Outcome<D>>;
  /** What was pressed and is not to be seen in `state` yet: its button can not be pressed meanwhile. */
  readonly onWay: readonly Press[];
  /** Asks for everything again. */
  readonly refresh: () => void;
}

/** Of the account, what Teams needs. */
export type Account = Pick<UseAuthUser, "status" | "user" | "getToken" | "applyBalance" | "refresh">;
/** Who plays here: `null` is a guest; `undefined`: it is not known yet. */
type Who = Viewer | null | undefined;

/**
 * All that is known of the player's team, or of the teams they can join, for as long as Teams is open; once for the whole
 * screen, which hands it on to its windows. `code`: of the leader's link they came by.
 */
export function useTeam(auth: Account, code: string | null): Team {
  const who = whoPlays(auth);
  const { heard, link, refresh } = useHeard(who, code);
  useTeamNews(who?.token ?? null, refresh);
  useWithPayouts(refresh);
  const press = usePress(auth, who, link);
  const onWay = useSyncExternalStore(pressesOnWay.subscribe, pressesOnWay.get, pressesOnWay.get);
  return { state: useSteady(teamState(who && who.key, heard, useMinute())), press, onWay, refresh };
}

/** Behind a phone's tabs there is no hall. */
const PHONE_WIDTHS = [HEAD_CREST_WIDTH];
const WIDTHS = [HEAD_CREST_WIDTH, HALL_CREST_WIDTH];

/** Another crest of the same team takes the place of the last one when its pictures are here; all else is shown as it is. */
function useSteady(state: TeamState): TeamState {
  const team = state.role === "member" || state.role === "leader" ? state : null;
  const crest = useSteadyCrest(team && team.teamId, team && team.crest, useIsPhone() ? PHONE_WIDTHS : WIDTHS);
  return team === null || crest === null ? state : { ...team, crest };
}

function whoPlays({ status, user, getToken }: Account): Who {
  if (status === "loading") return undefined;
  const token = getToken();
  return status === "anonymous" || user === null || token === undefined ? null : { token, key: user.publicKey };
}

type LinkedTeam = LatestAnswer<TeamBehindLink>;

/** The news is heard in one place, for all that is asked (`useTeamNews`). */
const noNews = (): boolean => false;

/** What the server says to `who`. The teams one can join are asked for only by who is in none; whoever is in one is told that a link leads to another. */
function useHeard(who: Who, code: string | null): { readonly heard: AllHeard; readonly link: LinkedTeam; readonly refresh: () => void } {
  const token = who?.token ?? null;
  const own = useLatestAnswer(mine, token, noNews);
  const isOutside = own.said?.role === "none";
  const listed = useLatestAnswer(list, isOutside ? token : null, noNews);
  const link = useMemo((): LinkedTeam => new LatestAnswer(`/teams/by-invite/${code}`, teamBehindLinkSchema), [code]);
  const linked = useLatestAnswer(link, code !== null && (who === null || own.said !== null) ? tokenOf(who) : null, noNews);

  const [askMine, askList, askLink] = [own.refresh, listed.refresh, linked.refresh];
  const refresh = useCallback(() => [askMine, askList, askLink].forEach((ask) => ask()), [askMine, askList, askLink]);
  return { heard: { mine: own, list: listed, link: code === null ? null : linked }, link, refresh };
}

/** A guest's is empty: a request with it carries none. */
const tokenOf = (who: Who): string => who?.token ?? "";

function usePress({ getToken, applyBalance, refresh: askForPurse }: Account, who: Who, link: LinkedTeam): Team["press"] {
  const [token, key] = [who?.token, who?.key];
  return useCallback(
    async <D extends Deed>(deed: D, body: Body<D>): Promise<Outcome<D>> => {
      if (token === undefined || key === undefined) return { ok: false, refused: { error: "signedOut" } };
      const press = { deed, body } as Press;
      pressesOnWay.add(press);
      const before = pursesTold;
      const outcome = await doTeamDeed({ token, key }, deed, body);
      // Meanwhile somebody else may play here: neither the coins nor the team are theirs.
      const isStillHere = getToken() === token;
      if (isStillHere) tellPurse(deed, outcome, { isNewest: before === pursesTold, applyBalance, askForPurse });
      void (isStillHere ? askAnew(token, link) : Promise.resolve()).finally(() => pressesOnWay.end(press));
      return outcome;
    },
    [token, key, link, getToken, applyBalance, askForPurse]
  );
}

/** Asks for whatever the page shows of Teams. */
const askAnew = (token: string, link: LinkedTeam): Promise<unknown> =>
  Promise.all([mine.ask(token), ...[list, link].map((shown) => (shown.known(token) === null ? null : shown.ask(token)))]);

/** Deeds after which the player may have other coins than before. */
const MOVES_COINS: ReadonlySet<Deed> = new Set<Deed>(["create", "deposit", "grant", "give"]);

/** How many answers have said by now what is in the purse. */
let pursesTold = 0;

interface Purse {
  /** No other answer has told of it since this was pressed. Of two that cross nobody knows which number is the later one. */
  readonly isNewest: boolean;
  readonly applyBalance: (next: number) => void;
  readonly askForPurse: () => void;
}

function tellPurse(deed: Deed, outcome: Outcome<Deed>, { isNewest, applyBalance, askForPurse }: Purse): void {
  if (outcome.ok && "balance" in outcome.said && isNewest) {
    pursesTold += 1;
    return applyBalance(outcome.said.balance);
  }
  // Coins may have gone although no answer came, or have come to the leader who gave them.
  if (MOVES_COINS.has(deed)) askForPurse();
}

/** What one deed changes is told in several messages: they make one question. */
const GATHER_MS = 100;

/** Asks anew a moment after the social line has told that what is known is old. */
function useTeamNews(token: string | null, refresh: () => void): void {
  const soon = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useSocialNews((message) => {
    if (soon.current !== undefined || !isTeamNews(message, mine.known(token))) return;
    soon.current = setTimeout(() => {
      soon.current = undefined;
      refresh();
    }, GATHER_MS);
  });
}

/** Asks anew when payouts are switched off or on again: what the leader may do is the server's to say. */
function useWithPayouts(refresh: () => void): void {
  const isOn = useSwitches().isOn("teamPayouts");
  const known = useRef(isOn);
  useEffect(() => {
    if (known.current === isOn) return;
    known.current = isOn;
    refresh();
  }, [isOn, refresh]);
}

const MINUTE_MS = 60_000;

/** The time, anew each minute: on a page that stays open a day ends too. */
function useMinute(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}
