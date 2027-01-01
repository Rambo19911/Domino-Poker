import type { GameSwitch, SuspiciousPlayer, TeamSign } from "./api";
import { OUTAGE_TEXT, type AdminCup, type AdminCupOverview } from "./cup";
import { partName, playerHref, teamHref, teamTitle } from "./format";
import { phaseText, resultText, type AdminUpdate } from "./update";

/** One thing the admin should look at, and where. */
export interface Attention {
  readonly text: string;
  readonly href: string;
  /** Something is wrong, not only under way. */
  readonly alarm: boolean;
}

/** `null`: the part is off, or the server gave no answer; then the page has to say that. */
export interface AttentionSources {
  readonly update: AdminUpdate | null;
  readonly cup: AdminCupOverview | null;
  readonly switches: readonly GameSwitch[] | null;
  readonly suspicious: readonly SuspiciousPlayer[] | null;
  /** Whose name or tag no team is given today. */
  readonly teams: readonly TeamSign[] | null;
  /** How many reports of letters are open. */
  readonly reports: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The alarms first. */
export function attentionOf({ update, cup, switches, suspicious, teams, reports }: AttentionSources): readonly Attention[] {
  const all = [...(update === null ? [] : ofUpdate(update)), ...(cup === null ? [] : ofChallenge(cup)), ...(switches ?? []).filter(({ on }) => !on).map(ofSwitch), ...(suspicious ?? []).map(ofPlayer), ...(teams ?? []).map(ofTeam), ...ofReports(reports ?? 0)];
  return [...all.filter(({ alarm }) => alarm), ...all.filter(({ alarm }) => !alarm)];
}

function ofUpdate(update: AdminUpdate): readonly Attention[] {
  const href = "/update";
  const { title, tone } = phaseText(update, update.serverNow);
  const last = update.lastResult === null ? null : resultText(update.lastResult, update);
  return [
    ...(update.pending === null ? [] : [{ text: title, href, alarm: tone === "alarm" }]),
    ...(last?.alarm === true ? [{ text: last.text, href, alarm: true }] : [])
  ];
}

function ofChallenge({ now, conductor, cups }: AdminCupOverview): readonly Attention[] {
  const outage = conductor.outage === "none" ? [] : [{ text: `Challenge: ${OUTAGE_TEXT[conductor.outage]}`, alarm: true }];
  return [...outage, ...cups.flatMap((cup) => ofCup(cup, now) ?? [])].map((one) => ({ ...one, href: "/cup" }));
}

/** What a settlement that cannot end by itself is called by the server. */
const STUCK: ReadonlySet<string | undefined> = new Set(["stop", "wait", "wait_donations"]);

function ofCup({ id, state, halted, settlement, startsAt, localStart, entries }: AdminCup, now: number): Omit<Attention, "href"> | null {
  if (halted !== null) return { text: `Challenge ${id} is halted`, alarm: true };
  if (STUCK.has(settlement?.kind)) return { text: `Challenge ${id} waits to be settled`, alarm: true };
  if (state === "running") return { text: "Challenge is running", alarm: false };
  const isAhead = state === "registration" || state === "check_in";
  return isAhead && startsAt > now && startsAt - now < DAY_MS ? { text: `Challenge starts at ${localStart.slice(11)} (${entries} registered)`, alarm: false } : null;
}

const ofSwitch = ({ key }: GameSwitch): Attention => ({ text: `Switched off: ${partName(key)}`, href: "/switches", alarm: false });

const ofPlayer = ({ id, username, failedAttempts }: SuspiciousPlayer): Attention => ({
  text: `${username}: ${failedAttempts} failed logins in 7 days`,
  href: `${playerHref(id)}#logins`,
  alarm: false
});

const ofTeam = (team: TeamSign): Attention => ({
  text: `Team ${teamTitle(team)}: its name or tag may not be used any more`,
  href: `${teamHref(team.id)}#name`,
  alarm: false
});

const ofReports = (open: number): readonly Attention[] => (open === 0 ? [] : [{ text: `Reports of letters: ${open} open`, href: "/reports", alarm: false }]);
