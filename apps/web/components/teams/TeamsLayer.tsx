"use client";

import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { useSwitches } from "../../lib/switches/useSwitches";
import { TEAMS_NAME } from "../../lib/teams/brand";
import type { TeamState } from "../../lib/teams/model";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { teamTexts, type TeamTexts } from "../../lib/teams/texts";
import { useTeam, type Account } from "../../lib/teams/useTeam";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { layerOrigin, useLayerEscape } from "../boss/arenaLayer";
import type { ArenaOrigin } from "../cup/CupArena";
import { HelpIcon } from "../RulesDialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { Presence, PresenceContext } from "../usePresence";
import { Bank } from "./Bank";
import { Crest } from "./LobbyCrest";
import { Members } from "./Members";
import { Hall, NoTeam, type NoTeamProps } from "./NoTeam";
import { Requests } from "./Requests";
import { TeamChat } from "./TeamChat";
import { TeamRulesDialog } from "./TeamRulesDialog";

const TITLE_ID = "teams-layer-title";

export interface TeamsLayerProps {
  readonly auth: Account;
  readonly audio: AudioSettings;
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
export function TeamsLayer({ auth, audio, labels, locale, origin, invite, onSignIn, onClose }: TeamsLayerProps) {
  const presence = useContext(PresenceContext);
  const t = useMemo(() => teamTexts(locale), [locale]);
  const isOn = useSwitches().isOn("teams");
  const corner = useRef<HTMLDivElement>(null);
  const [isRulesOpen, setIsRulesOpen] = useState(false);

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
    <>
      <section className="cupArena teamsLayer" data-state={presence} style={layerOrigin(origin)} aria-labelledby={TITLE_ID} inert={presence === "closing"}>
        <div className="cupStage">
          <div className="cupPanel" data-frame="corners">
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
            {isOn ? <Screen auth={auth} invite={invite} onSignIn={onSignIn} t={t} labels={labels} locale={locale} playClick={playClick} /> : (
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
    </>
  );
}

/** What the parts share beside the state of the team. */
type Given = Pick<PartProps<unknown>, "t" | "labels" | "locale" | "playClick">;

/** All the server has said is asked for here, once for the whole screen. */
function Screen({ auth, invite, onSignIn, ...given }: Given & Pick<TeamsLayerProps, "auth" | "invite" | "onSignIn">) {
  const { state, press, onWay, refresh } = useTeam(auth, invite);
  const shared = { ...given, press, onWay };
  switch (state.role) {
    case "member":
    case "leader":
      return <Room {...shared} state={state} />;
    case "guest":
    case "none":
      return (
        <>
          <Head />
          <div className="cupBody tmBody">
            <NoTeam {...shared} state={state} refresh={refresh} onSignIn={onSignIn} />
          </div>
        </>
      );
    default:
      return <NotYet {...given} role={state.role} />;
  }
}

/** Nothing to show yet, or no answer. What came may also be more than this page knows of: a page loaded anew does. */
function NotYet({ role, t, playClick }: Given & { readonly role: Extract<TeamState, { readonly role: "asking" | "failed" }>["role"] }) {
  if (role === "asking") return <Said isBusy />;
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
function Head() {
  return (
    <header className="cupHead tmHead">
      <h2 id={TITLE_ID}>{TEAMS_NAME}</h2>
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

/** Up to this width teams.css draws the layer for a phone: one part at a time. */
const PHONE = "(max-width: 820px)";

function subscribe(changed: () => void): () => void {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

const TABS = ["chat", "bank", "members"] as const;
type Tab = (typeof TABS)[number];
const TABS_BASE = "teams";

/** The team: all its parts side by side round the hall, or on a phone behind tabs, and without the hall. */
function Room(props: PartProps<InTeam>) {
  const { state, t, playClick } = props;
  const isPhone = useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches);
  const [tab, setTab] = useState<Tab>("chat");
  const pick = (next: Tab): void => {
    playClick();
    setTab(next);
  };
  const names: Readonly<Record<Tab, string>> = { chat: t("tabChat"), bank: t("bank"), members: t("members") };
  return (
    <>
      <header className="cupHead tmHead" data-tabs={isPhone || undefined}>
        <span className="tmHeadCrest">
          <Crest code={state.crest} width={58} />
        </span>
        <div className="tmTitle">
          <h2 id={TITLE_ID}>{state.name}</h2>
          <TagAndOnline state={state} t={t} />
        </div>
        {isPhone ? <Tabs base={TABS_BASE} label={state.name} className="tmTabs" tabs={TABS.map((id) => ({ id, label: names[id] }))} selected={tab} onSelect={pick} /> : null}
      </header>
      {isPhone ? (
        <div className="cupBody tmBody" id={panelId(TABS_BASE, tab)} role="tabpanel" aria-labelledby={tabId(TABS_BASE, tab)}>
          <OneTab {...props} tab={tab} />
        </div>
      ) : (
        <div className="cupBody tmBody">
          <SideBySide {...props} />
        </div>
      )}
    </>
  );
}

function TagAndOnline({ state, t }: { readonly state: InTeam; readonly t: TeamTexts }) {
  return (
    <p className="tmHeadWords">
      <b>[{state.tag}]</b>
      <span>
        <i aria-hidden="true" />
        {t("onlineOf", { online: state.online, members: state.members.length })}
      </span>
    </p>
  );
}

function OneTab({ tab, ...props }: PartProps<InTeam> & { readonly tab: Tab }) {
  if (tab === "chat") return <TeamChat {...props} />;
  return (
    <div className="tmPage">
      {tab === "bank" ? (
        <>
          <Bank {...props} />
          <Requests {...props} />
        </>
      ) : (
        <Members {...props} />
      )}
    </div>
  );
}

function SideBySide(props: PartProps<InTeam>) {
  return (
    <div className="tmRoom">
      <div className="tmTeam">
        <div className="tmLists">
          <Bank {...props} />
          <Requests {...props} />
          <Members {...props} />
        </div>
      </div>
      <Hall>
        <Crest code={props.state.crest} width={512} />
      </Hall>
      <TeamChat {...props} />
    </div>
  );
}
