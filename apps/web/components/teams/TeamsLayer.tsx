"use client";

import { parseCrest } from "@domino-poker/shared";
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { useSocial } from "../../lib/social/useSocial";
import { useSwitches } from "../../lib/switches/useSwitches";
import { TEAMS_NAME } from "../../lib/teams/brand";
import { HALL_CREST_WIDTH, HEAD_CREST_WIDTH } from "../../lib/teams/crest";
import type { TeamState } from "../../lib/teams/model";
import { backToTitle, BesideLayer, OverLayer, TITLE_ID } from "../../lib/teams/overLayer";
import { sizeOf, type SceneSize } from "../../lib/teams/newLevel";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { teamTexts, type TeamTexts } from "../../lib/teams/texts";
import { ChatFilmContext, useChatFilm } from "../../lib/teams/useChatFilm";
import { useFlights, type Flights } from "../../lib/teams/useFlights";
import { useFounding } from "../../lib/teams/useFounding";
import { useHasNoHall, useIsPhone } from "../../lib/teams/useIsPhone";
import { useNewLevel, type Scene } from "../../lib/teams/useNewLevel";
import { useTeam, type Account, type Team } from "../../lib/teams/useTeam";
import { WardrobeContext, type Wardrobe } from "../../lib/teams/wardrobe";
import { isSoldTheme } from "../../lib/theme";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { useTheme } from "../../lib/useTheme";
import { MotionOfLook } from "../background/BackgroundMotion";
import { layerOrigin, useLayerEscape } from "../boss/arenaLayer";
import type { ArenaOrigin } from "../cup/CupArena";
import { Dialog } from "../Dialog";
import { useFilmsSeen } from "../live/Film";
import { PlayerWindows } from "../profile/PlayerWindows";
import { HelpIcon } from "../RulesDialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { OnlineSign } from "../ui/OnlineSign";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { Presence, PresenceContext } from "../usePresence";
import { Bank } from "./Bank";
import { Contributions } from "./Contributions";
import { Crystal } from "./Crystal";
import { Ends } from "./DisbandDialog";
import { NameOnMarble, StandingCrest } from "./Founding";
import { HonouredCrest } from "./CrestPicture";
import { Crest } from "./LobbyCrest";
import { Members } from "./Members";
import { Hall, NewTeam, NoTeam, type NewTeamProps, type NoTeamProps } from "./NoTeam";
import { Requests } from "./Requests";
import { TeamChat } from "./TeamChat";
import { TeamRulesDialog } from "./TeamRulesDialog";

export interface TeamsLayerProps {
  readonly auth: Account;
  readonly audio: AudioSettings;
  /** Where what the crystal opens is put on. */
  readonly store: Wardrobe;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly origin: ArenaOrigin;
  /** The code of the leader's link the player came by. */
  readonly invite: string | null;
  readonly onSignIn: NoTeamProps["onSignIn"];
  readonly onClose: () => void;
}

/**
 * Teams over the lobby, as the cup's layer is (its look is the cup's `.cupArena`, and teams.css). The layer is one and
 * the same whatever it has to show: what the server says, or that Teams was switched off, also while somebody looks.
 */
export function TeamsLayer({ auth, audio, store, labels, locale, origin, invite, onSignIn, onClose }: TeamsLayerProps) {
  const presence = useContext(PresenceContext);
  const t = useMemo(() => teamTexts(locale), [locale]);
  const isOn = useSwitches().isOn("teams");
  const corner = useRef<HTMLDivElement>(null);
  const look = useTheme();
  // The lobby of a look of the store goes on behind the layer, with all that moves on it. The others have a hall there, which stands still.
  const isLobbyBehind = isSoldTheme(look);
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const [beside, setBeside] = useState<Element | null>(null);
  const [isGrown, setIsGrown] = useState(false);

  const playClick = (): void => audio.play("uiClick");
  const press = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const leave = press(onClose);
  // Focus moves into the layer as it opens, to the way back.
  useEffect(() => corner.current?.querySelector<HTMLElement>("button:last-child")?.focus({ preventScroll: true }), []);
  useLayerEscape(leave);

  return (
    <PlayerWindows labels={labels} playClick={playClick}>
      <section className="cupArena teamsLayer" data-state={presence} data-ground={isLobbyBehind ? "lobby" : "hall"} style={layerOrigin(origin)} aria-labelledby={TITLE_ID} inert={presence === "closing"}>
        <div className="cupStage" data-grown={isGrown || undefined} onAnimationEnd={({ target, currentTarget }) => (target === currentTarget ? setIsGrown(true) : undefined)}>
          <div className="cupPanel" data-frame="corners">
            {isLobbyBehind ? <MotionOfLook look={look} screen="lobby" /> : null}
            <div ref={corner} className="tmCorner">
              {isOn ? (
                <IconButton label={t("rules")} title={t("rules")} onClick={press(() => setIsRulesOpen(true))}>
                  <HelpIcon />
                </IconButton>
              ) : null}
              <IconButton label={labels.close} onClick={leave}>
                <CloseIcon />
              </IconButton>
            </div>
            {isOn ? (
              <BesideLayer.Provider value={beside}>
                <WardrobeContext.Provider value={store}>
                  <Screen auth={auth} invite={invite} onSignIn={onSignIn} t={t} labels={labels} locale={locale} playClick={playClick} />
                </WardrobeContext.Provider>
              </BesideLayer.Provider>
            ) : (
              <Said>
                <p role="status">{t("teamsOff")}</p>
              </Said>
            )}
          </div>
        </div>
      </section>
      <Presence open={isRulesOpen && isOn}>
        <TeamRulesDialog audio={audio} labels={labels} t={t} onClose={() => setIsRulesOpen(false)} />
      </Presence>
      <div ref={setBeside} className="tmBeside" />
    </PlayerWindows>
  );
}

/** What the parts share beside the state of the team. */
type Given = Pick<PartProps<unknown>, "t" | "labels" | "locale" | "playClick">;

/** All the server has said is asked for here, once for the whole screen. */
function Screen({ auth, invite, onSignIn, ...given }: Given & Pick<TeamsLayerProps, "auth" | "invite" | "onSignIn">) {
  const { state, press, onWay, refresh } = useTeam(auth, invite);
  const founding = useFounding(state, { press, refresh });
  useFocusAfter(founding.isOn);
  const shared = { ...given, press, onWay };
  const wasOutside = useWasOutside(state.role);
  if (founding.isOn) return <NewTeamPage {...given} onWay={onWay} founding={founding} />;
  switch (state.role) {
    case "member":
    case "leader":
      return (
        <>
          <Room key={state.teamId} {...shared} state={state} isFounded={founding.shown === state.teamId} />
          <OtherTeam {...given} team={wasOutside ? null : state.otherTeam} />
        </>
      );
    case "guest":
    case "none":
      return (
        <>
          <Head />
          <div className="cupBody tmBody">
            <NoTeam {...shared} state={state} refresh={refresh} onSignIn={onSignIn} onFound={founding.open} />
          </div>
        </>
      );
    default:
      return <NotYet {...given} role={state.role} refresh={refresh} />;
  }
}

/** Whoever was let into a team while they looked knows of the other one. */
function useWasOutside(role: TeamState["role"]): boolean {
  const [wasOutside, setWasOutside] = useState(false);
  if (role === "none" && !wasOutside) setWasOutside(true);
  return wasOutside;
}

const NewTeamPage = (props: NewTeamProps) => (
  <>
    <Head title={props.founding.founded?.name ?? props.t("newTeam")} />
    <div className="cupBody tmBody">
      <NewTeam {...props} />
    </div>
  </>
);

/** Back where the page of a new team was opened, or on with the first thing a new leader has to do; behind a phone's tabs at the tab. */
const AFTER_FOUNDING = '.tmFounding > .uiButton, .tmFree button, .tmTabs [aria-selected="true"]';

/** That page takes along what had the focus. */
function useFocusAfter(isFounding: boolean): void {
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !isFounding) document.querySelector<HTMLElement>(AFTER_FOUNDING)?.focus({ preventScroll: true });
    was.current = isFounding;
  }, [isFounding]);
}

/** To who is in a team and has opened the link of another: told once, for all else they see is their own. */
function OtherTeam({ team, t, labels, playClick }: Given & { readonly team: InTeam["otherTeam"] }) {
  const [isRead, setIsRead] = useState(false);
  const close = (): void => {
    playClick();
    setIsRead(true);
  };
  return (
    <OverLayer>
      <Presence open={team !== null && !isRead}>
        {team === null ? null : (
          <Dialog ariaLabelledBy="other-team-title" className="alertDialog linkDialog otherTeam" onEscape={close}>
            <Crest code={team.crest} width={96} />
            <h2 id="other-team-title">
              {team.name}
              <small> [{team.tag}]</small>
            </h2>
            <p>{t("refusedInTeam")}</p>
            <div className="dialogActions">
              <Button onClick={close}>{labels.ok}</Button>
            </div>
          </Dialog>
        )}
      </Presence>
    </OverLayer>
  );
}

/** So long nothing is said of an answer that is on its way. Without a network the page goes on asking who plays here for a minute. */
const QUIET_MS = 4_000;
/** The team is asked for again and again: it comes by itself once the network is back. */
const ASK_AGAIN_MS = 5_000;

/** Nothing to show yet, or no answer. What came may also be more than this page knows of: a page loaded anew does. */
function NotYet({ role, refresh, t, playClick }: Given & Pick<Team, "refresh"> & { readonly role: Extract<TeamState, { readonly role: "asking" | "failed" }>["role"] }) {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    if (role === "failed") {
      const again = setInterval(refresh, ASK_AGAIN_MS);
      return () => clearInterval(again);
    }
    const late = setTimeout(() => setIsLate(true), QUIET_MS);
    return () => clearTimeout(late);
  }, [role, refresh]);
  if (role === "asking" && !isLate) return <Said isBusy />;
  const loadAgain = (): void => {
    playClick();
    window.location.reload();
  };
  return (
    <Said>
      <p role="alert">{t("loadFailed")}</p>
      <Button className="cupAction" variant="secondary" onClick={loadAgain}>
        {t("loadAgain")}
      </Button>
    </Said>
  );
}

/** The head without a team. */
function Head({ title = TEAMS_NAME }: { readonly title?: string }) {
  return (
    <header className="cupHead tmHead">
      <h2 id={TITLE_ID} tabIndex={-1}>
        {title}
      </h2>
    </header>
  );
}

/** The layer with a few words in the middle, or with none. */
function Said({ isBusy = false, children }: { readonly isBusy?: boolean; readonly children?: ReactNode }) {
  return (
    <>
      <Head />
      <div className="cupBody tmBody tmSaid" aria-busy={isBusy || undefined}>
        {children}
      </div>
    </>
  );
}

const TABS = ["chat", "bank", "crystal", "members"] as const;
type Tab = (typeof TABS)[number];
const TABS_BASE = "teams";

/** Whoever has left, or was removed while they looked, had the keyboard on something of that team. */
const goneWithTeam = (): void => {
  if (document.activeElement === document.body) backToTitle();
};

interface RoomProps extends PartProps<InTeam> {
  /** It was founded here a moment ago: the hall is on the page already, and all the rest comes to it. */
  readonly isFounded: boolean;
}

/** The team: all its parts side by side round the hall, or on a phone behind tabs, and without the hall. */
function Room({ isFounded, ...room }: RoomProps) {
  const { press, onNewLeader } = useFlights(room);
  const props = { ...room, press };
  const { state, t, playClick } = props;
  useEffect(() => goneWithTeam, []);
  const isPhone = useIsPhone();
  const [tab, setTab] = useState<Tab>("chat");
  const pick = (next: Tab): void => {
    playClick();
    setTab(next);
  };
  return (
    <>
      <header className="cupHead tmHead" data-tabs={isPhone || undefined} data-founded={isFounded || undefined}>
        <span className="tmHeadCrest">
          <HonouredCrest code={state.crest} width={HEAD_CREST_WIDTH} rank={state.rank} />
        </span>
        <div className="tmTitle">
          <h2 id={TITLE_ID} tabIndex={-1}>
            {state.name}
          </h2>
          <TagAndOnline state={state} t={t} />
        </div>
        {isPhone ? <PhoneTabs state={state} t={t} tab={tab} onPick={pick} /> : <Ends {...props} />}
      </header>
      {isPhone ? <Ends {...props} /> : null}
      {isPhone ? (
        <div className="cupBody tmBody" id={panelId(TABS_BASE, tab)} role="tabpanel" aria-labelledby={tabId(TABS_BASE, tab)}>
          <OneTab {...props} tab={tab} />
        </div>
      ) : (
        <div className="cupBody tmBody" data-founded={isFounded || undefined}>
          <SideBySide {...props} isFounded={isFounded} onNewLeader={onNewLeader} />
        </div>
      )}
    </>
  );
}

/** They tell of what is new in the chat while another part is seen. */
function PhoneTabs({ state, t, tab, onPick }: Pick<PartProps<InTeam>, "state" | "t"> & { readonly tab: Tab; readonly onPick: (tab: Tab) => void }) {
  const names: Readonly<Record<Tab, string>> = { chat: t("tabChat"), bank: t("bank"), crystal: t("tabCrystal"), members: t("members") };
  const unread = useSocial((now) => now?.unread.team ?? 0);
  const waits = tab !== "chat" && unread > 0;
  const label = waits ? `${state.name}. ${names.chat}: ${t("newBelow", { count: unread })}` : state.name;
  return <Tabs base={TABS_BASE} label={label} className={waits ? "tmTabs tmChatWaits" : "tmTabs"} tabs={TABS.filter((id) => id !== "crystal" || state.crystal !== undefined).map((id) => ({ id, label: names[id] }))} selected={tab} onSelect={onPick} />;
}

function TagAndOnline({ state, t }: { readonly state: InTeam; readonly t: TeamTexts }) {
  return (
    <p className="tmHeadWords">
      <b>[{state.tag}]</b>
      <OnlineSign said={t("onlineOf", { online: state.online, members: state.members.length })}>
        {state.online} / {state.members.length}
      </OnlineSign>
    </p>
  );
}

/** The chat stays while another tab is seen: it hears what is said, and the reader comes back to where they were. */
function OneTab({ tab, ...props }: PartProps<InTeam> & { readonly tab: Tab }) {
  return (
    <>
      <TeamChat {...props} isHidden={tab !== "chat"} />
      {tab === "chat" ? null : (
        <div className="tmPage">
          {tab === "bank" ? (
            <>
              <Bank {...props} />
              <Requests {...props} />
            </>
          ) : null}
          {tab === "crystal" ? (
            <>
              <CrystalByItself {...props} />
              <Contributions {...props} />
            </>
          ) : null}
          {tab === "members" ? <Members {...props} /> : null}
        </div>
      )}
    </>
  );
}

/** How large the crystal grows in this moment, for the room round it. */
const growing = (scene: Scene | null): SceneSize | undefined => (scene?.part === "film" || scene?.part === "words" ? sizeOf(scene.level) : undefined);

/** Its news waits until its tab is looked at. */
function CrystalByItself(props: PartProps<InTeam>) {
  return <Crystal {...props} newLevel={useNewLevel(props, useFilmsSeen())} />;
}

/** Only here the crown flies to a new leader: on a phone the chat that tells of one and the members are never seen together. */
function SideBySide({ onNewLeader, isFounded, ...props }: RoomProps & Pick<Flights, "onNewLeader">) {
  const { state } = props;
  const hasNoHall = useHasNoHall();
  const isSeen = useFilmsSeen();
  const newLevel = useNewLevel(props, isSeen && !hasNoHall);
  const chatFilm = useChatFilm(!isSeen || newLevel.scene !== null);
  const crestAndName = (
    <>
      {isFounded ? <StandingCrest design={parseCrest(state.crest)!} founded={state.crest} /> : <Crest code={state.crest} width={HALL_CREST_WIDTH} />}
      <NameOnMarble team={state} />
    </>
  );
  return (
    <ChatFilmContext.Provider value={chatFilm}>
      <div className="tmRoom" data-grows={growing(newLevel.scene)}>
        <div className="tmTeam">
          <div className="tmLists">
            <Bank {...props} isHeld={newLevel.isAhead && !hasNoHall} />
            <Requests {...props} />
            <Members {...props} />
          </div>
        </div>
        {state.crystal === undefined ? <Hall>{crestAndName}</Hall> : <Crystal {...props} newLevel={newLevel} founded={isFounded ? crestAndName : null} />}
        <TeamChat {...props} onNewLeader={onNewLeader} />
      </div>
    </ChatFilmContext.Provider>
  );
}
