import { TEAM_CONFIG } from "@domino-poker/shared";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { useSteadyOrder } from "../../lib/friends/useSteadyOrder";
import type { Offer, Outside } from "../../lib/teams/model";
import type { PartProps } from "../../lib/teams/parts";
import { refusalText } from "../../lib/teams/refusals";
import { useDeeds, type Deeds } from "../../lib/teams/useDeeds";
import type { Press, Team } from "../../lib/teams/useTeam";
import { shortDays } from "../../lib/text/format";
import { EmptyPlace } from "../decor/EmptyPlace";
import { Button } from "../ui/Button";
import { Crest } from "./LobbyCrest";

/** As wide as a crest is in a row (teams.css): the server's smallest picture is sharp there. */
const CREST_WIDTH = 48;

export interface TeamListProps extends PartProps<Outside>, Pick<Team, "refresh"> {}

/** The teams one can join: first those that were asked and have not answered. A row stays where it is for as long as Teams is open. */
export function TeamList(props: TeamListProps) {
  const { state, t, locale } = props;
  const deeds = useDeeds(props);
  const isKnown = typeof state.list === "object";
  const wanted = [...state.asked, ...(isKnown ? state.list.teams : [])].map((team) => ({ ...team, u: team.teamId }));
  const teams = useSteadyOrder(wanted, true);
  // The one team there is stands by itself, for the player came by its link.
  if (isKnown && teams.length === 0 && state.list.empty === null) return null;
  return (
    <section className="tmTeams" aria-labelledby="teams-join" aria-busy={state.list === "asking" || undefined}>
      <h3 id="teams-join">{t("join")}</h3>
      {isKnown && state.list.waits !== null ? <p className="tmWaits">{t("joinAgainIn", { count: state.list.waits })}</p> : null}
      {teams.length === 0 ? null : (
        <ul>
          {teams.map((team) => (
            <TeamRow key={team.teamId} team={team} deeds={deeds} {...props} />
          ))}
        </ul>
      )}
      <NoRows {...props} hasRows={teams.length > 0} />
      <NotDoneLine {...deeds} locale={locale} />
    </section>
  );
}

/** Why the last press was not done. Not in the row: that may be gone with the answer. */
function NotDoneLine({ notDone, locale }: Pick<Deeds, "notDone"> & Pick<TeamListProps, "locale">) {
  if (notDone === null) return null;
  return (
    <p className="tmNotDone" role="alert">
      <b>{notDone.about}</b> {refusalText(locale, notDone.deed, notDone.refused)}
    </p>
  );
}

/** Why there are no teams to choose from. */
function NoRows({ state: { list }, t, labels, playClick, refresh, hasRows }: TeamListProps & { readonly hasRows: boolean }) {
  if (list === "failed")
    return (
      <div className="tmNobody">
        <p role="alert">{t("listFailed")}</p>
        <Button className="cupAction" variant="secondary" onClick={() => { playClick(); refresh(); }}>
          {labels.leaderboardRetry}
        </Button>
      </div>
    );
  if (list === "asking" || list.empty === null || hasRows) return null;
  return <EmptyPlace place="noTeams">{t(list.empty === "noneYet" ? "noTeamsYet" : "noTeams")}</EmptyPlace>;
}

function TeamRow({ team, deeds, t, labels, locale }: Pick<TeamListProps, "t" | "labels" | "locale"> & { readonly team: Offer; readonly deeds: Deeds }) {
  const nameId = useId();
  const isAsked = team.standing === "asked";
  return (
    <li data-asked={isAsked || undefined}>
      <span className="tmCrest">
        <Crest code={team.crest} width={CREST_WIDTH} />
      </span>
      <span className="tmWho">
        <span className="tmName">
          <b id={nameId}>{team.name}</b> <small>[{team.tag}]</small>
        </span>
        <small>{isAsked ? waitsFor(team, t) : t("level", { level: team.level })}</small>
      </span>
      {isAsked ? null : <Places team={team} t={t} />}
      <AskButton team={team} nameId={nameId} deeds={deeds} t={t} labels={labels} locale={locale} />
    </li>
  );
}

export const waitsFor = ({ leader }: Offer, t: TeamListProps["t"]): string => (leader === null ? t("waitingForLeader") : t("waitingFor", { name: leader.name }));

/** How many are in the team, of how many. */
export function Places({ team: { members }, t }: { readonly team: Pick<Offer, "members">; readonly t: TeamListProps["t"] }) {
  const max = TEAM_CONFIG.maxMembers;
  return (
    <span className="tmPlaces" role="img" aria-label={t("membersOf", { members, max })}>
      {members} / {max}
    </span>
  );
}

interface AskButtonProps extends Pick<TeamListProps, "t" | "labels" | "locale"> {
  readonly team: Offer;
  /** The element with the name of the team. */
  readonly nameId: string;
  readonly deeds: Deeds;
  /** Whoever came for this team is led on to it, if what they pressed before is gone. */
  readonly isWanted?: boolean;
}

/** The one thing to be done about a team: to ask it, to take that back, or to wait for the day. None where the team can not be asked. */
export function AskButton(props: AskButtonProps): ReactNode {
  const { team, nameId, t, locale } = props;
  const id = useId();
  const named = { id, "aria-labelledby": `${id} ${nameId}` };
  switch (team.standing) {
    case "full":
    case "asleep":
      return null;
    case "waits": {
      const said = t("applyIn", { count: team.days });
      return (
        <Button {...named} className="cupAction" variant="text" disabled aria-label={said} title={said}>
          {shortDays(locale, team.days)}
        </Button>
      );
    }
    default:
      return <AskOrTakeBack {...props} named={named} />;
  }
}

/** The team is being asked, or that is being taken back. */
const isAbout = (teamId: string) => ({ deed, body }: Press): boolean => (deed === "apply" || deed === "apply/cancel") && "teamId" in body && body.teamId === teamId;

/** One button for both, so that the keyboard stays on it. */
function AskOrTakeBack({ team: { teamId, name, standing }, named, deeds, t, labels, isWanted = false }: AskButtonProps & { readonly named: object }) {
  const button = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (isWanted && isNothingFocused()) button.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [isWanted]);
  const isBusy = deeds.isOnWay(isAbout(teamId));
  const ask = { deed: "apply", word: t("apply"), variant: "secondary" } as const;
  const takeBack = { deed: "apply/cancel", word: labels.cancel, variant: "text" } as const;
  const [now, other] = standing === "asked" ? [takeBack, ask] : [ask, takeBack];
  const go = (): void => {
    if (!isBusy) void deeds.act(now.deed, { teamId }, name);
  };
  return (
    <span ref={button} className="tmAsk" data-other={other.word}>
      <Button {...named} className="cupAction" variant={now.variant} aria-busy={isBusy || undefined} onClick={go}>
        {now.word}
      </Button>
    </span>
  );
}

/** What is on its way out does not count. */
function isNothingFocused(): boolean {
  const now = document.activeElement;
  return now === null || now === document.body || now.closest("[inert]") !== null;
}
