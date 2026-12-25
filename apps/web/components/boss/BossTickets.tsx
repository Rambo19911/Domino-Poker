"use client";

import { BOSS_TICKET_ROUNDS, BOSS_TICKETS, type BossTicketTier } from "@domino-poker/shared";
import { useState, type ReactNode } from "react";

import { bossLadder, nextBossTitle, TICKET_TIERS, ticketAction, type LadderStep, type ShownTicketList, type TicketAction } from "../../lib/boss/ticketCards";
import type { TicketProblem } from "../../lib/boss/ticketStore";
import type { BossTickets as Tickets } from "../../lib/boss/useBossTickets";
import { cupTexts } from "../../lib/cup/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { ShopMessages } from "../../lib/locales/shop/types";
import { artPath, COIN_PICTURE } from "../../lib/store/shopArt";
import { shopTexts, type ShopTexts } from "../../lib/store/texts";
import { numberFor } from "../../lib/text/numberFor";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { CoinGif } from "../CoinGif";
import { Dialog } from "../Dialog";
import { firstClick, firstPress } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { TicketOutcome } from "./TicketOutcome";

const NAMES: Readonly<Record<BossTicketTier, keyof ShopMessages>> = { silver: "ticketSilver", obsidian: "ticketObsidian" };
const ABOUTS: Readonly<Record<BossTicketTier, keyof ShopMessages>> = { silver: "ticketSilverAbout", obsidian: "ticketObsidianAbout" };

const aboutTicket = (text: ShopTexts, tier: BossTicketTier): string => text(ABOUTS[tier], { rounds: BOSS_TICKET_ROUNDS, points: BOSS_TICKETS[tier].points });

interface TicketsProps {
  readonly tickets: Tickets;
  /** The account's coins; null for a guest, and until known. */
  readonly balance: number | null;
  readonly audio: Pick<AudioSettings, "play">;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Starts the game of the open ticket. */
  readonly onPlay: () => void;
  readonly onLogin: () => void;
}

/** The arena's tickets: what the points they bring are for, and the tickets: a game for points, bought with coins. Nothing of them is drawn while the server has none. */
export function BossTickets(props: TicketsProps) {
  const { tickets, labels: t, locale } = props;
  const text = shopTexts(locale);
  const { list } = tickets;
  if (list.kind === "unknown" || list.kind === "absent") return null;
  return (
    <>
      <div className="bossChallengesHead">
        <h3 id="boss-tickets-title">{text("ticketsTitle")}</h3>
        <span>{text("ticketsFor")}</span>
      </div>
      {list.kind === "failed" ? (
        <div className="bossFailed">
          <p className="dailyError" role="alert">{text("ticketsFailed")}</p>
          <Button className="cupAction" variant="secondary" onClick={() => void tickets.load()}>{text("tryAgain")}</Button>
        </div>
      ) : (
        <TicketList {...props} list={list} />
      )}
      {tickets.problem === null || tickets.problem === "short" ? null : <p className="dailyError" role="alert">{problemText(tickets.problem, t, locale)}</p>}
    </>
  );
}

function problemText(problem: Exclude<TicketProblem, "short">, t: AppStrings, locale: Locale): string {
  const text = shopTexts(locale);
  switch (problem) {
    case "noAnswer":
      return text("ticketNoAnswer");
    case "notStarted":
      return text("ticketNotStarted");
    case "alreadyOpen":
      return text("ticketAlreadyOpen");
    case "signedOut":
      return cupTexts(locale)("failSignedOut");
    case "limited":
      return t.authErrorRateLimited;
    case "other":
      return t.authErrorGeneric;
  }
}

function TicketList({ tickets, list, balance, audio, labels: t, locale, onPlay, onLogin }: TicketsProps & { readonly list: ShownTicketList }) {
  const text = shopTexts(locale);
  const [asking, setAsking] = useState<BossTicketTier | null>(null);
  const cards = TICKET_TIERS.map((tier) => ({ tier, action: ticketAction(tier, list, { balance, pending: tickets.pending }) }));
  const asked = cards.find(({ tier }) => tier === asking);

  const buy = async (tier: BossTicketTier): Promise<void> => {
    audio.play("uiClick");
    if (await tickets.buy(tier)) audio.play("coinClaim");
    setAsking(null);
  };
  const press = (action: () => void) =>
    firstClick(() => {
      audio.play("uiClick");
      action();
    });

  return (
    <>
      <Ladder points={list.kind === "guest" ? null : list.points} text={text} />
      <ul className="bossChallenges" aria-labelledby="boss-tickets-title" onKeyDown={firstPress}>
        {cards.map(({ tier, action }) => (
          <li className="bossChallenge bossTicket" data-frame="corners" key={tier} data-tier={tier} data-status={action.kind === "play" ? "open" : undefined}>
            <img src={artPath(`ticket.${tier}`)} alt="" width={384} height={384} draggable={false} />
            <div className="bossChallengeWords">
              <h4>{text(NAMES[tier])}</h4>
              <p>{aboutTicket(text, tier)}</p>
              <TicketNote action={action} text={text} />
            </div>
            {buttonOf(tier, action)}
          </li>
        ))}
      </ul>
      {tickets.pending ? <div className="bossOutcome" role="status"><p>{text("bossSending")}</p></div> : <TicketOutcome result={tickets.result} labels={t} locale={locale} />}
      {list.kind === "guest" ? (
        <Button className="cupAction bossSignIn" variant="text" size="sm" onClick={onLogin}>{text("guestBuy")}</Button>
      ) : null}
      <Presence open={asked !== undefined && (asked.action.kind === "buy" || tickets.busy === "buy")}>
        {asked === undefined ? null : (
          <TicketConfirm
            tier={asked.tier}
            closesOld={asked.action.kind === "buy" && asked.action.closesOld}
            balance={balance ?? 0}
            busy={tickets.busy === "buy"}
            labels={t}
            locale={locale}
            onConfirm={() => void buy(asked.tier)}
            onCancel={() => setAsking(null)}
          />
        )}
      </Presence>
    </>
  );

  /** One button whatever the ticket is at, so that the focus stays on it as that changes. */
  function buttonOf(tier: BossTicketTier, action: TicketAction): ReactNode {
    const about = { "aria-description": `${text(NAMES[tier])}: ${aboutTicket(text, tier)}` };
    if (action.kind === "play") {
      return (
        <Button className="cupAction bossAction" loading={tickets.busy === "start"} disabled={tickets.busy !== null} onClick={press(onPlay)} {...about}>
          {action.lastStart ? t.continueGame : t.weeklyPlay}
        </Button>
      );
    }
    const forSale = action.kind === "buy" || action.kind === "signIn";
    return (
      <Button className="cupAction bossAction bossClaim" disabled={!forSale || tickets.busy !== null} onClick={press(action.kind === "signIn" ? onLogin : () => setAsking(tier))} {...about}>
        <span>{text("buy", { price: BOSS_TICKETS[tier].price })} <img src={COIN_PICTURE} alt="" draggable={false} /></span>
      </Button>
    );
  }
}

/** Where the player stands with the ticket, when there is more to say than its price. */
function TicketNote({ action, text }: { readonly action: TicketAction; readonly text: ShopTexts }) {
  const words = noteOf(action, text);
  return words === null ? null : <p className="bossTicketNote">{words}</p>;
}

function noteOf(action: TicketAction, text: ShopTexts): string | null {
  switch (action.kind) {
    case "play":
      return text(action.lastStart ? "ticketLastStart" : "ticketPaid");
    case "wait":
      return action.otherOpen ? text("ticketOtherOpen") : null;
    case "short":
      return text("needMore", { missing: action.missing });
    case "buy":
    case "signIn":
      return null;
  }
}

/** What boss points are for: the titles they unlock, how far the player is on the way to each, and that points stay. */
function Ladder({ points, text }: { /** Null for a guest, who has none to count. */ readonly points: number | null; readonly text: ShopTexts }) {
  const next = nextBossTitle(points ?? 0);
  return (
    <div className="bossPoints" data-frame="corners">
      {points === null ? null : (
        <p className="bossPointsNow">
          <strong>{text("bossPointsYours", { count: points })}</strong>
          <span>{next === undefined ? text("bossAllTitles") : text("bossNextTitle", { ...next })}</span>
        </p>
      )}
      <ol className="bossLadder" aria-label={text("sectionTitles")}>
        {bossLadder(points ?? 0).map((step, index) => (
          <Step key={step.name} step={step} trophy={index === 0} text={text} />
        ))}
      </ol>
      <p>{text("bossPointsKept")}</p>
    </div>
  );
}

/** `trophy`: the first point brings one too (the server's `trophy.boss-slayer`), unless a challenge has already. */
function Step({ step: { name, points, state, done }, trophy, text }: { readonly step: LadderStep; readonly trophy: boolean; readonly text: ShopTexts }) {
  const reached = state === "reached";
  return (
    <li data-state={state} aria-current={state === "next" ? "step" : undefined}>
      <span className="dailyProgressTrack" aria-hidden="true">
        <span className="dailyProgressFill" style={{ width: `${done * 100}%` }} />
      </span>
      <span className="bossStepName">{name}</span>
      <span className="bossStepPoints">
        {reached ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        ) : null}
        {reached ? text("bossStepEarned") : text(points === 1 ? "bossPointsOne" : "bossPointsMany", { count: points })}
        {trophy && !reached ? ` ${text("bossStepTrophy")}` : null}
      </span>
    </li>
  );
}

/** Asked before the coins go: what the ticket costs, what is left after it, and what it can and cannot bring. */
function TicketConfirm({ tier, closesOld, balance, busy, labels: t, locale, onConfirm, onCancel }: {
  readonly tier: BossTicketTier;
  readonly closesOld: boolean;
  readonly balance: number;
  readonly busy: boolean;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  const text = shopTexts(locale);
  const { price } = BOSS_TICKETS[tier];
  // The balance falls as the coins are taken, a moment before the window goes: what it said stays.
  const [after] = useState(balance - price);
  return (
    <Dialog ariaLabelledBy="boss-ticket-title" className="alertDialog cupConfirm bossConfirm" {...(busy ? {} : { onEscape: onCancel })}>
      <div className="dialogScroll">
        <h2 className="bossConfirmTitle" id="boss-ticket-title">
          <img src={artPath(`ticket.${tier}`)} alt="" width={384} height={384} draggable={false} />
          {text(NAMES[tier])}
        </h2>
        <dl className="cupConfirmSums">
          <Sum label={text("ticketPrice")} value={numberFor(t, price)} />
          <Sum label={cupTexts(locale)("confirmBalanceAfter")} value={numberFor(t, after)} />
        </dl>
        <ul className="cupConfirmTerms">
          <li>{aboutTicket(text, tier)}</li>
          <li data-warn="">{text("ticketOneGame")}</li>
          <li>{text("ticketIfLeft")}</li>
          {closesOld ? <li data-warn="">{text("ticketClosesOld")}</li> : null}
        </ul>
        <div className="dialogActions" onKeyDown={firstPress}>
          <Button variant="text" disabled={busy} onClick={onCancel}>{t.cancel}</Button>
          <Button className="cupAction bossClaim" loading={busy} onClick={firstClick(onConfirm)}>
            <span>{busy ? text("buying") : text("confirm", { price })}</span>
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Sum({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <CoinGif className="cupCoin" />
        {value}
      </dd>
    </div>
  );
}
