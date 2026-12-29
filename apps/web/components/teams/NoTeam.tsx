import { TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { useContext, useEffect, useId, useState, type ReactNode } from "react";

import { useFriendWords } from "../../lib/friends/useFriendWords";
import { CoinsContext } from "../../lib/store/CoinsContext";
import type { Guest, Offer, Outside } from "../../lib/teams/model";
import type { PartProps } from "../../lib/teams/parts";
import { refusalText } from "../../lib/teams/refusals";
import { useDeeds } from "../../lib/teams/useDeeds";
import type { Team } from "../../lib/teams/useTeam";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { CoinIcon } from "../CoinIcon";
import { Button } from "../ui/Button";
import { Crest } from "./LobbyCrest";
import { AskButton, Places, TeamList, waitsFor } from "./TeamList";
import { TeamShow } from "./TeamShow";

export interface NoTeamProps extends PartProps<Guest | Outside>, Pick<Team, "refresh"> {
  /** Opens the window to register. `reason`: why there has to be an account; null: the words for it have not come. */
  readonly onSignIn: (reason: string | null) => void;
}

/** For who is in no team: the team they came for by its leader's link, or what it is to be in one; what it takes to found one, and the teams one can join. */
export function NoTeam(props: NoTeamProps) {
  const { state } = props;
  const [isFounding, setIsFounding] = useState(false);
  const turnTo = (page: boolean) => (): void => {
    props.playClick();
    setIsFounding(page);
  };
  if (state.role === "guest")
    return (
      <div className="tmNone">
        <Front {...props} foot={null} />
      </div>
    );
  if (isFounding) return <NewTeam {...props} onBack={turnTo(false)} />;
  return (
    <div className="tmNone">
      <Endings state={state} t={props.t} press={props.press} />
      <Front {...props} foot={<Founding {...props} onFound={turnTo(true)} />} />
      <TeamList {...props} state={state} />
    </div>
  );
}

/** The team is put together here: its name, its tag and its crest. */
function NewTeam({ t, onBack }: NoTeamProps & { readonly onBack: () => void }) {
  return (
    <section className="tmNew" aria-labelledby="teams-new">
      <h3 id="teams-new">{t("newTeam")}</h3>
      <Button className="cupAction" variant="text" onClick={onBack}>
        {t("back")}
      </Button>
    </section>
  );
}

// ---- what stands in front ----

const FRONT_ID = "teams-front";

/** The left side, or on a phone the first. `foot`: what an account has there; a guest has the way to one. */
function Front({ foot, ...props }: NoTeamProps & { readonly foot: ReactNode }) {
  const { state, t } = props;
  const { link } = state;
  if (link !== null && typeof link === "object") return <Invited {...props} team={link} foot={foot} />;
  return (
    <section className="tmFront" aria-labelledby={FRONT_ID} aria-busy={link === "asking" || undefined}>
      {link === "asking" ? null : <NoSuchTeam {...props} link={link} />}
      <Hall>{null}</Hall>
      {link === "asking" ? null : <TeamShow titleId={FRONT_ID} t={t} locale={props.locale} playClick={props.playClick} />}
      {link === "asking" ? null : (foot ?? <Register {...props} team={null} />)}
    </section>
  );
}

/** Where the link leads to no team, or nobody could say to which. */
function NoSuchTeam({ link, t, labels, playClick, refresh }: NoTeamProps & { readonly link: "gone" | "failed" | null }) {
  if (link === null) return null;
  if (link === "gone") return <p className="tmTold" role="status">{t("linkTeamGone")}</p>;
  return (
    <div className="tmTold">
      <p role="alert">{t("loadFailed")}</p>
      <Button className="cupAction" variant="secondary" onClick={() => { playClick(); refresh(); }}>
        {labels.leaderboardRetry}
      </Button>
    </div>
  );
}

/** The team of the leader's link: its crest on the marble, whose it is, and the button to ask it. */
function Invited({ team, foot, ...props }: NoTeamProps & { readonly team: Offer; readonly foot: ReactNode }) {
  const { state, t, labels, locale } = props;
  const nameId = useId();
  const deeds = useDeeds(props);
  const { notDone } = deeds;
  const isGuest = state.role === "guest";
  const canAsk = team.standing === "free" || team.standing === "asked";
  return (
    <section className="tmFront" data-invited="" aria-labelledby={FRONT_ID}>
      <Hall>
        <Crest code={team.crest} width={512} />
      </Hall>
      <div className="tmInvited">
        <h3 id={FRONT_ID}>
          <span id={nameId}>{team.name}</span> <small>[{team.tag}]</small>
        </h3>
        <p className="tmFacts">
          {team.leader === null ? null : (
            <span>
              {t("leader")} <b>{team.leader.name}</b>
            </span>
          )}
          <Places team={team} t={t} />
        </p>
        <WhyNot team={team} t={t} />
        {isGuest && canAsk ? <Register {...props} team={team.name} /> : <AskButton team={team} nameId={nameId} deeds={deeds} t={t} labels={labels} isWanted />}
        {notDone !== null && canAsk ? <p role="alert">{refusalText(locale, notDone.deed, notDone.refused)}</p> : null}
      </div>
      {foot ?? (canAsk ? null : <Register {...props} team={null} />)}
    </section>
  );
}

/** What there is to know of the team before one presses, or why one can not. */
function WhyNot({ team, t }: { readonly team: Offer; readonly t: NoTeamProps["t"] }) {
  switch (team.standing) {
    case "free":
      return null;
    case "asked":
      return <p>{waitsFor(team, t)}</p>;
    case "full":
      return <p>{t("linkTeamFull")}</p>;
    case "asleep":
      return <p>{t("linkTeamAsleep", { days: TEAM_CONFIG.awayDays })}</p>;
    case "waits":
      return <p>{t("joinAgainIn", { count: team.days })}</p>;
  }
}

/** A guest's way to an account. `team`: the one they came for. */
function Register({ team, labels, locale, playClick, onSignIn }: NoTeamProps & { readonly team: string | null }) {
  const words = useFriendWords(true, locale);
  const go = (): void => {
    playClick();
    onSignIn(words === null ? null : team === null ? words("reasonTeam") : words("reasonTeamLink", { team }));
  };
  return (
    <Button className="cupAction tmMain" variant="secondary" onClick={go}>
      {labels.register}
    </Button>
  );
}

/** The hall, and what stands on its marble. */
export function Hall({ children }: { readonly children: ReactNode }) {
  return (
    <div className="tmStage">
      <i className="tmHall" />
      <div className="tmArt">{children}</div>
    </div>
  );
}

// ---- founding ----

/** The button with its price, and beside it how far the player is with the coins for it. */
function Founding({ t, locale, onFound }: NoTeamProps & { readonly onFound: () => void }) {
  const { balance } = useContext(CoinsContext);
  return (
    <div className="tmFounding">
      {balance !== null && balance < TEAM_PRICE ? <Saved balance={balance} t={t} locale={locale} /> : null}
      <Button className="cupAction tmMain" variant="secondary" disabled={balance === null || balance < TEAM_PRICE} onClick={onFound}>
        {t("create")}
        <span className="tmCoins">
          <CoinIcon />
          {formatNumber(locale, TEAM_PRICE)}
        </span>
      </Button>
    </div>
  );
}

function Saved({ balance, t, locale }: Pick<NoTeamProps, "t" | "locale"> & { readonly balance: number }) {
  return (
    <div className="tmSaved">
      <span className="tmCoins">
        <CoinGif />
        {formatNumber(locale, balance)}
      </span>
      <span className="tmCoins">
        {t("needMore", { missing: TEAM_PRICE - balance })}
        <CoinIcon />
      </span>
      <div className="tmBar" role="progressbar" aria-label={t("youHave")} aria-valuemin={0} aria-valuenow={balance} aria-valuemax={TEAM_PRICE}>
        <i style={{ transform: `scaleX(${balance / TEAM_PRICE})` }} />
      </div>
    </div>
  );
}

// ---- how it ended ----

type Unread = Pick<Outside, "ended" | "refusedBy">;

/** How it ended with the player's last team, and which teams did not let them in: told once. */
function Endings({ state, t, press }: Pick<PartProps<Outside>, "state" | "t" | "press">) {
  const { ended, refusedBy } = useReadOnce(state, press);
  // Whoever has asked such a team again waits for its next answer.
  const asked = new Set([...state.asked, ...(isTeam(state.link) ? [state.link] : [])].filter(({ standing }) => standing === "asked").map(({ teamId }) => teamId));
  const refusals = refusedBy.filter(({ teamId }) => !asked.has(teamId));
  if (ended === null && refusals.length === 0) return null;
  return (
    <div className="tmEnded" role="status">
      {ended === null ? null : <Ending ended={ended} t={t} />}
      {refusals.map(({ teamId, name }) => (
        <p key={teamId}>{t("notLetIn", { team: name })}</p>
      ))}
    </div>
  );
}

const isTeam = (link: Outside["link"]): link is Offer => link !== null && typeof link === "object";

const ENDED = { removed: "youWereRemoved", closed: "teamClosed", saved: "teamSaved" } as const;

function Ending({ ended, t }: { readonly ended: NonNullable<Unread["ended"]>; readonly t: NoTeamProps["t"] }) {
  const reason = ended.how === "removed" ? ended.reason : null;
  const share = ended.how === "saved" ? 0 : ended.share;
  return (
    <>
      <p>
        <b>{t(ENDED[ended.how], { team: ended.team })}</b>
      </p>
      {reason === null ? null : (
        <p>
          <q>{reason}</q>
        </p>
      )}
      {share === 0 ? null : (
        <p className="tmCoins">
          {t("yourShare", { coins: share })}
          <CoinIcon />
        </p>
      )}
    </>
  );
}

/** The server hears at once that it was read, and tells it no more; here it stays for as long as Teams is open. */
function useReadOnce({ ended, refusedBy }: Unread, press: Team["press"]): Unread {
  const [read, setRead] = useState<Unread>({ ended, refusedBy });
  const come = refusedBy.filter(({ teamId }) => !read.refusedBy.some((one) => one.teamId === teamId));
  const isNewer = ended !== null && ended.at !== read.ended?.at;
  if (isNewer || come.length > 0) setRead({ ended: isNewer ? ended : read.ended, refusedBy: [...read.refusedBy, ...come] });

  const at = ended?.at;
  useEffect(() => {
    if (at !== undefined) void press("seen", { ended: at });
  }, [at, press]);
  const by = refusedBy.map(({ teamId }) => teamId).join(" ");
  useEffect(() => {
    if (by !== "") by.split(" ").forEach((teamId) => void press("apply/read", { teamId }));
  }, [by, press]);
  return read;
}
