"use client";

import { TEAM_CONFIG } from "@domino-poker/shared";
import { useEffect, useId, useState, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { bonusesTo } from "../../lib/teams/bonuses";
import { SAFE } from "../../lib/teams/brand";
import { crystalPictures } from "../../lib/teams/crystalPictures";
import type { Leader } from "../../lib/teams/model";
import { fine, loss, partingOf } from "../../lib/teams/parting";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { withNodes } from "../../lib/teams/withNodes";
import { Dialog } from "../Dialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { ReasonField } from "./AmountDialog";
import { About, ASK, Ask, AskDialog, Coins, Disband, Question } from "./DisbandDialog";
import { Crest } from "./LobbyCrest";
import type { MemberWindowProps } from "./MemberMenu";

/** What the window shows: both ways of a leader, or the one there is or was chosen. */
type Step = "ways" | "leave" | "disband";

/** A leader who is not alone can also end the team for all, as long as nobody has. */
const hasWays = (state: InTeam): state is Leader => state.role === "leader" && state.members.length > 1 && state.may.disband;

/** The player leaves their team. A leader is shown first that there are two ways to go. */
export function LeaveDialog({ mate: _me, onDone, onClose, ...part }: MemberWindowProps) {
  const titleId = useId();
  const { step, setStep } = useStep(part.state, titleId, onDone);
  const choose = (next: Step) => (): void => {
    part.playClick();
    setStep(next);
  };
  const given = { part, titleId, onDone, onClose };
  return (
    <Dialog ariaLabelledBy={titleId} className={ASK} onEscape={onClose}>
      {step === "leave" ? <Leave {...given} /> : step === "disband" ? <Disband {...given} /> : <Ways {...given} onLeave={choose("leave")} onDisband={choose("disband")} />}
    </Dialog>
  );
}

function useStep(state: InTeam, titleId: string, onOver: () => void): { readonly step: Step; readonly setStep: (step: Step) => void } {
  const [step, setStep] = useState<Step>(hasWays(state) ? "ways" : "leave");
  // The two ways are not both there any more: another button must not come under the hand.
  const isOver = step !== "leave" && !hasWays(state);
  useEffect(() => {
    if (isOver) onOver();
  });
  // The window stays, and what was pressed in it is gone: the keyboard goes on from the button that does nothing.
  useEffect(() => {
    if (step !== "ways") document.getElementById(titleId)?.parentElement?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [step, titleId]);
  return { step, setStep };
}

interface StepProps {
  readonly part: PartProps<InTeam>;
  readonly titleId: string;
  readonly onDone: () => void;
  readonly onClose: () => void;
}

function Ways({ part: { state, t, labels }, titleId, onLeave, onDisband, onClose }: StepProps & { readonly onLeave: () => void; readonly onDisband: () => void }) {
  const next = state.role === "leader" ? state.nextLeader : null;
  return (
    <div className="dialogScroll">
      <header className="cupDialogHead">
        <Question id={titleId} words={t("leaveAsk")} name={state.name} />
        <IconButton size="sm" label={labels.close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="tmWays">
        <Way picture={next === null ? <Crest code={state.crest} width={72} /> : <Face state={state} of={next} isCrowned />} title={t("leaveWay")} onPick={onLeave}>
          {next === null ? null : t("leaveNextLeader", { name: next.name })}
        </Way>
        <Way picture={<img className="tmSafe" src={SAFE} alt="" draggable={false} />} title={t("disbandWay")} onPick={onDisband}>
          {t("disbandWayMeans", { count: TEAM_CONFIG.disbandDays })}
        </Way>
      </div>
    </div>
  );
}

function Way({ picture, title, onPick, children }: { readonly picture: ReactNode; readonly title: string; readonly onPick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" onClick={onPick}>
      <span className="tmWayPicture">{picture}</span>
      <span>
        <b>{title}</b>
        <small>{children}</small>
      </span>
      <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m9 5 7 7-7 7" />
      </svg>
    </button>
  );
}

function Leave({ part, ...window }: StepProps) {
  const { state, t, locale } = part;
  const { first, terms } = partingOf(state, t);
  const about =
    first.coins === null ? (
      <About picture={<Crest code={state.crest} width={96} />}>{t(first.says)}</About>
    ) : (
      <About picture={first.says === "leaveInvested" ? <img src={crystalPictures(state.level).still} alt="" draggable={false} /> : <img className="tmSafe" src={SAFE} alt="" draggable={false} />}>
        {withNodes(t(first.says), { coins: <Coins coins={first.coins} locale={locale} /> })}
      </About>
    );
  const says = (
    <>
      {about}
      <Going state={state} t={t} />
    </>
  );
  return <Ask part={part} question={t("leaveAsk")} about={says} terms={terms} deed="leave" body={{ teamId: state.teamId }} whom={state.name} stay={t("stay")} go={t("leaveTeam")} isLoss {...window} />;
}

/** What the crystal has opened is the team's: whoever leaves has none of it any more. */
function Going({ state: { level }, t }: Pick<PartProps<InTeam>, "state" | "t">) {
  const going = bonusesTo(level);
  if (going.length === 0) return null;
  return (
    <div className="tmGoing">
      <p>{t("leaveLose")}</p>
      {going.map(({ bonus: { name }, icon }) => (
        <img key={name} src={icon.still} alt={name} title={name} width={72} height={72} draggable={false} />
      ))}
    </div>
  );
}

/** The leader removes a member, who reads the reason if there is one. */
export function RemoveDialog({ mate, onDone, onClose, ...part }: MemberWindowProps) {
  const { state, t, labels, locale } = part;
  const { player, invested = 0 } = mate;
  const [reason, setReason] = useState("");
  const share = "removal" in mate ? (mate.removal?.share ?? 0) : 0;
  const name = <b>{player.name}</b>;
  const why = reason.trim();
  return (
    <AskDialog
      part={part}
      question={t("removeAsk")}
      about={<About picture={<Face state={state} of={player} />}>{share === 0 ? withNodes(t("removeNoShare"), { name }) : withNodes(t("removeShare"), { name, coins: <Coins coins={share} locale={locale} /> })}</About>}
      terms={invested > 0 ? [fine(t("removeInvested", { name: player.name, coins: invested }))] : []}
      deed="remove"
      body={{ teamId: state.teamId, player: player.u, ...(why === "" ? {} : { reason: why }) }}
      whom={player.name}
      stay={labels.cancel}
      go={t("remove")}
      isLoss
      onDone={onDone}
      onClose={onClose}
    >
      <ReasonField label={t("removeReason")} value={reason} t={t} onType={setReason} />
    </AskDialog>
  );
}

/** The leader makes a member the leader, and is a member then. */
export function HandOverDialog({ mate: { player }, onDone, onClose, ...part }: MemberWindowProps) {
  const { state, t, labels } = part;
  return (
    <AskDialog
      part={part}
      question={t("handOverAsk")}
      about={<About picture={<Face state={state} of={player} isCrowned />}>{withNodes(t("handOverLose"), { name: <b>{player.name}</b> })}</About>}
      terms={[fine(t("handOverMeans")), ...(state.closes === null ? [] : [loss(t("handOverCloses"))])]}
      deed="leader"
      body={{ teamId: state.teamId, player: player.u }}
      whom={player.name}
      stay={labels.cancel}
      go={t("makeLeader")}
      onDone={onDone}
      onClose={onClose}
    />
  );
}

/** A member's face; crowned: they lead once it is done. */
function Face({ state, of, isCrowned = false }: { readonly state: InTeam; readonly of: InTeam["members"][number]["player"]; readonly isCrowned?: boolean }) {
  const loadout = state.members.find(({ player }) => player.u === of.u)?.loadout;
  return (
    <span className="tmFace">
      <PlayerAvatar place="lobby" src={avatarUrl(of.avatar)} loadout={loadout} />
      {isCrowned ? <img src="/assets/teams/crest/T52-crown.avif" alt="" draggable={false} /> : null}
    </span>
  );
}
