import { parseCrest, TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { useCallback, useContext, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";

import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { Locale } from "../../lib/i18n";
import { CoinsContext } from "../../lib/store/CoinsContext";
import { takenFrom } from "../../lib/teams/amount";
import { crestAddress } from "../../lib/teams/crest";
import type { Guest, Offer, Outside } from "../../lib/teams/model";
import { teamOf, useNewTeam, type NewTeam as Draft } from "../../lib/teams/newTeam";
import { OverLayer } from "../../lib/teams/overLayer";
import type { PartProps } from "../../lib/teams/parts";
import { refusalText } from "../../lib/teams/refusals";
import type { Refused } from "../../lib/teams/teamsApi";
import { useDeeds } from "../../lib/teams/useDeeds";
import type { Founding as FoundingOfTeam, TeamFace } from "../../lib/teams/useFounding";
import { useIsPhone } from "../../lib/teams/useIsPhone";
import { useOneWindow, type OneWindow } from "../../lib/teams/useOneWindow";
import { isInTheWay, standingText, useStanding, type Standing } from "../../lib/teams/useStanding";
import type { Team } from "../../lib/teams/useTeam";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { CoinIcon } from "../CoinIcon";
import { firstClick, firstPress } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";
import { Presence } from "../usePresence";
import { AmountDialog } from "./AmountDialog";
import { CrestEditor } from "./CrestEditor";
import { CrestPicture } from "./CrestPicture";
import { Crest } from "./LobbyCrest";
import { AskButton, Places, TeamList, waitsFor } from "./TeamList";
import { TeamShow } from "./TeamShow";

export interface NoTeamProps extends PartProps<Guest | Outside>, Pick<Team, "refresh"> {
  /** Opens the window to register. `reason`: why there has to be an account; null: the words for it have not come. */
  readonly onSignIn: (reason: string | null) => void;
  /** To the page on which a team is put together. */
  readonly onFound: () => void;
}

/** For who is in no team: the team they came for by its leader's link, or what it is to be in one; what it takes to found one, and the teams one can join. */
export function NoTeam(props: NoTeamProps) {
  const { state } = props;
  if (state.role === "guest")
    return (
      <div className="tmNone">
        <Front {...props} foot={null} />
      </div>
    );
  return (
    <div className="tmNone">
      <Endings state={state} t={props.t} press={props.press} />
      <Front {...props} foot={<Founding {...props} />} />
      <TeamList {...props} state={state} />
    </div>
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
function Founding({ t, locale, playClick, onFound }: NoTeamProps) {
  const { balance } = useContext(CoinsContext);
  return (
    <div className="tmFounding">
      {balance !== null && balance < TEAM_PRICE ? <Saved balance={balance} t={t} locale={locale} /> : null}
      <Button className="cupAction tmMain" variant="secondary" disabled={balance === null || balance < TEAM_PRICE} onClick={() => { playClick(); onFound(); }}>
        {t("create")}
        <Price locale={locale} />
      </Button>
    </div>
  );
}

const Price = ({ locale }: { readonly locale: Locale }) => (
  <span className="tmCoins">
    <CoinIcon />
    {formatNumber(locale, TEAM_PRICE)}
  </span>
);

const Missing = ({ coins, t }: Pick<NoTeamProps, "t"> & { readonly coins: number }) => (
  <span className="tmCoins">
    {t("needMore", { missing: coins })}
    <CoinIcon />
  </span>
);

function Saved({ balance, t, locale }: Pick<NoTeamProps, "t" | "locale"> & { readonly balance: number }) {
  return (
    <div className="tmSaved">
      <span className="tmCoins">
        <CoinGif />
        {formatNumber(locale, balance)}
      </span>
      <Missing coins={TEAM_PRICE - balance} t={t} />
      <div className="tmBar" role="progressbar" aria-label={t("youHave")} aria-valuemin={0} aria-valuenow={balance} aria-valuemax={TEAM_PRICE}>
        <i style={{ transform: `scaleX(${balance / TEAM_PRICE})` }} />
      </div>
    </div>
  );
}

export interface NewTeamProps extends Omit<PartProps<unknown>, "state" | "press"> {
  readonly founding: FoundingOfTeam;
}

/** A team is put together, beside its crest on the marble; and once it is founded, the crest comes together there. */
export function NewTeam({ founding, ...props }: NewTeamProps) {
  const { founded, press, leave } = founding;
  const isFounded = founded !== null;
  const { wish, change } = useNewTeam(isFounded);
  const team = founded ?? teamOf(wish);
  const page = useRef<HTMLElement>(null);
  const nameId = useId();
  const window = useOneWindow<TeamFace>();
  const [refusals, setRefusals] = useState(0);
  const { isWhole, onWhole, skip } = useShowing(founding, page);
  return (
    <section ref={page} className="tmNew" tabIndex={-1} {...(isFounded ? asFounded(nameId, skip) : {})}>
      <Hall>
        <CrestPicture design={parseCrest(team.crest) ?? wish.design} isComing={isFounded && !isWhole} onWhole={onWhole} />
        <p id={nameId} className="tmNewName" role={isFounded ? "status" : undefined} style={{ "--wide": wideOf(team.name) + 0.7 * wideOf(`[${team.tag}]`) } as CSSProperties}>
          {team.name} {team.tag === "" ? null : <small>[{team.tag}]</small>}
        </p>
      </Hall>
      {isFounded ? null : <Making {...props} wish={wish} change={change} refusals={refusals} onGo={window.openWith} onBack={leave} />}
      <OverLayer>
        <AskOnce {...props} window={window} isFounded={isFounded} press={press} onRefused={() => setRefusals((times) => times + 1)} />
      </OverLayer>
    </section>
  );
}

/** The window before the coins go. It goes away by itself once the team is founded. */
const AskOnce = ({ window, isFounded, ...props }: Omit<BeforeCoinsGoProps, "team" | "onClose"> & { readonly window: OneWindow<TeamFace>; readonly isFounded: boolean }) => (
  <Presence open={window.open !== null && !isFounded} key={window.nth}>
    {window.open === null ? null : <BeforeCoinsGo {...props} team={window.open} onClose={window.close} />}
  </Presence>
);

/** It is called by the name of the team then; and whoever has seen enough of the crest presses, and the team's page comes. */
const asFounded = (nameId: string, skip: () => void) => ({
  "data-founded": true,
  "aria-labelledby": nameId,
  onClick: skip,
  onKeyDown: (event: KeyboardEvent): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    skip();
  }
});

/** How wide words are at the most, in sizes of their font: capitals and the wide small letters take almost a square each. */
const wideOf = (words: string): number => [...words].reduce((sum, sign) => sum + (/[\p{Lu}\p{Lo}mwжмфшщыю]/u.test(sign) ? 1 : 0.62), 0);

/** So long the team is shown with its whole crest, before its page takes the place. */
const SHOWN_MS = 1_400;

/** What becomes of the page once the team is founded: its crest is whole at some time, stands there for a moment, and the team's own page comes. */
function useShowing({ founded, end }: FoundingOfTeam, page: RefObject<HTMLElement | null>) {
  const [isWhole, setIsWhole] = useState(false);
  const onWhole = useCallback(() => setIsWhole(true), []);
  const crest = founded?.crest;
  useEffect(() => {
    if (crest === undefined) return;
    page.current?.focus({ preventScroll: true });
    // The team's page shows it as the server has drawn it.
    new Image().src = crestAddress(crest, 512);
  }, [crest, page]);
  useEffect(() => {
    if (!isWhole) return undefined;
    const timer = setTimeout(end, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [isWhole, end]);
  const skip = (): void => {
    onWhole();
    end();
  };
  return { isWhole, onWhole, skip };
}

interface MakingProps extends Omit<NewTeamProps, "founding" | "onWay" | "labels">, Draft {
  /** With another number the name and the tag are judged anew. */
  readonly refusals: number;
  readonly onGo: (team: TeamFace) => void;
  readonly onBack: () => void;
}

/** All that is chosen and typed. */
function Making({ wish, change, refusals, onGo, onBack, t, locale, playClick }: MakingProps) {
  const isPhone = useIsPhone();
  const { missing, left } = takenFrom(useContext(CoinsContext).balance, TEAM_PRICE);
  const team = teamOf(wish);
  const standings = { name: useStanding("name", team.name, refusals), tag: useStanding("tag", team.tag, refusals) };
  const wrong = FIELDS.find((field) => isInTheWay(standings[field]));
  const [form, noteId] = [useRef<HTMLDivElement>(null), useId()];
  useFocusFirst(form, isPhone);

  const go = (): void => {
    if (wrong !== undefined) return inputs(form)[FIELDS.indexOf(wrong)]?.focus();
    if (left === null) return;
    playClick();
    onGo(team);
  };
  const back = (): void => {
    playClick();
    onBack();
  };
  return (
    <div ref={form} className="tmMaking">
      <Names wish={wish} standings={standings} onChange={change} t={t} locale={locale} />
      <CrestEditor design={wish.design} onPick={(design) => change({ design })} isPhone={isPhone} t={t} playClick={playClick} />
      <footer>
        <p id={noteId}>{missing > 0 ? <Missing coins={missing} t={t} /> : t("chosenOnce")}</p>
        <Button className="cupAction" variant="text" onClick={back}>
          {t("back")}
        </Button>
        <Button className="cupAction tmMain" variant="secondary" aria-disabled={wrong !== undefined || left === null} aria-describedby={noteId} onClick={go}>
          {t("createThis")}
          <Price locale={locale} />
        </Button>
      </footer>
    </div>
  );
}

const FIELDS = ["name", "tag"] as const;
type Field = (typeof FIELDS)[number];
const inputs = (form: RefObject<HTMLElement | null>): readonly HTMLInputElement[] => [...(form.current?.querySelectorAll<HTMLInputElement>(".tmNames input") ?? [])];

/** As the page comes, the keyboard is in the name; on a phone its keyboard would lie over half of the page. */
function useFocusFirst(form: RefObject<HTMLElement | null>, isPhone: boolean): void {
  useEffect(() => {
    const first = isPhone ? form.current?.closest<HTMLElement>(".tmNew") : inputs(form)[0];
    first?.focus({ preventScroll: true });
    // Only as it comes, not when a window is made narrower.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

interface NamesProps extends Pick<NewTeamProps, "t" | "locale"> {
  readonly wish: Draft["wish"];
  readonly standings: Readonly<Record<Field, Standing>>;
  readonly onChange: Draft["change"];
}

/** The name and the tag, and beside each whether a team can have it. */
function Names({ wish, standings, onChange, t, locale }: NamesProps) {
  const said = FIELDS.map((field) => {
    const standing = standings[field];
    const words = standingText(locale, standing) ?? undefined;
    // What is only not finished is no mistake, and is not told aloud with every sign.
    const isShort = standing.endsWith("too_short");
    return { field, words, isFree: standing === "free", isWrong: isInTheWay(standing) && !isShort, aloud: isShort || words === undefined ? "" : `${t(field)}: ${words}` };
  });
  return (
    <div className="tmNames">
      {said.map(({ field, words, isFree, isWrong }) => (
        <TextField
          key={field}
          className={isFree ? "tmFreeName" : undefined}
          label={t(field)}
          autoComplete="off"
          autoCapitalize={field === "tag" ? "characters" : "words"}
          spellCheck={false}
          value={wish[field]}
          onChange={({ currentTarget }) => onChange({ [field]: currentTarget.value })}
          {...(isWrong ? { error: words } : { hint: words })}
        />
      ))}
      <p className="srOnly" role="status">
        {said.map(({ aloud }) => aloud).join(" ")}
      </p>
    </div>
  );
}

interface BeforeCoinsGoProps extends Omit<NewTeamProps, "founding"> {
  readonly team: TeamFace;
  readonly press: Team["press"];
  readonly onClose: () => void;
  readonly onRefused: () => void;
}

/** The one press that costs ten million: what it is for, its price, what is left, and that nothing of it can be changed. */
function BeforeCoinsGo({ onClose, ...props }: BeforeCoinsGoProps) {
  const { team, t, labels, locale } = props;
  const { coins, missing, left, refused, isBusy, isOff, go } = useCreate(props);
  const [sumsId, noteId] = [useId(), useId()];
  const short = missing > 0 ? <Missing coins={missing} t={t} /> : null;
  return (
    <AmountDialog title={t("createAsk", { team: team.name, coins: TEAM_PRICE })} labels={labels} onClose={onClose} picture={<Face {...team} />}>
      <dl id={sumsId} className="tmSums">
        {([["youHave", coins], ["leftAfter", left]] as const).map(([words, sum]) =>
          sum === null ? null : (
            <div key={words}>
              <dt>{t(words)}</dt>
              <dd>{formatNumber(locale, sum)}</dd>
            </div>
          )
        )}
      </dl>
      <p id={noteId} className="tmNote">
        {t("chosenOnce")}
      </p>
      <div className="tmGo">
        {refused === undefined ? short : <p role="alert">{short ?? refusalText(locale, "create", refused)}</p>}
        <Button aria-disabled={isOff || isBusy} aria-busy={isBusy || undefined} aria-describedby={`${sumsId} ${noteId}`} onKeyDown={firstPress} onClick={firstClick(() => void go())}>
          {t("createThis")}
          <Price locale={locale} />
        </Button>
      </div>
    </AmountDialog>
  );
}

/** The press itself, and the numbers beside it. */
function useCreate({ team, press, onWay, playClick, onRefused }: Omit<BeforeCoinsGoProps, "onClose">) {
  const deeds = useDeeds({ press, onWay, playClick });
  const isBusy = deeds.isOnWay(({ deed }) => deed === "create");
  const refused = deeds.notDone?.refused;
  const { coins, hold } = usePurse(!isBusy && isSettled(refused));
  const { missing, left } = takenFrom(coins, TEAM_PRICE);
  const isOff = left === null || isOfName(refused);
  const go = async (): Promise<void> => {
    if (isBusy || isOff) return;
    hold();
    if (!(await deeds.act("create", team, team.name))) onRefused();
  };
  return { coins, missing, left, refused, isBusy, isOff, go };
}

/** What is in the purse. From `hold` on it stays as it was read, until the press `isSettled`. */
function usePurse(isSettled: boolean) {
  const { balance } = useContext(CoinsContext);
  const [read, setRead] = useState<number | null>(null);
  if (read !== null && isSettled) setRead(null);
  const coins = read ?? balance;
  return { coins, hold: () => setRead(coins) };
}

/** Another name is chosen on the page, not in the window. */
const isOfName = (refused: Refused | undefined): boolean => refused !== undefined && /^(?:name|tag)_/u.test(refused.error);

/** The server has given its word, and the purse is as it says. Without it nobody knows whether the team was founded: the coins that are missing then may be those it has cost. */
const isSettled = (refused: Refused | undefined): boolean => refused !== undefined && refused.error !== "noConnection" && refused.error !== "failed";

const Face = ({ name, tag, crest }: TeamFace) => (
  <>
    <CrestPicture design={parseCrest(crest)!} />
    <p className="tmFaceName">
      <b>{name}</b> <small>[{tag}]</small>
    </p>
  </>
);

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
