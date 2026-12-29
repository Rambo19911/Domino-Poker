import { TEAM_CONFIG } from "@domino-poker/shared";

import type { LeaderMailSender, Mail } from "../auth/EmailSender.js";
import { failureKind } from "../cup/failureKind.js";
import type { Absence, LeaderNotice, TeamStore } from "../storage/TeamStore.js";
import { DAY_MS } from "../time/utcDay.js";
import { LEADER_MAIL } from "./leaderMailTexts.js";

const { warnDays, awayDays } = TEAM_CONFIG;
/** So long after its day the mail still names the right number of days, to the nearest one. Whoever could not be written to until then is not written to. */
const LATE_MS = DAY_MS / 2;

const toBeTold = (now: number): Absence => ({ after: now - warnDays * DAY_MS - LATE_MS, until: now - warnDays * DAY_MS });

/** What a leader who has been away for `warnDays` reads. `gameUrl`: where the game is, without a slash at its end. */
export function leaderMail({ team, language }: Pick<LeaderNotice, "team" | "language">, gameUrl: string): Mail {
  const holes = { team, days: String(awayDays - warnDays), url: `${gameUrl}/#teams` };
  // All in one go: what is put in is not looked through again.
  const filled = (text: string): string => text.replace(/\{(team|days|url)\}/gu, (_, hole: keyof typeof holes) => holes[hole]);
  const { subject, body } = LEADER_MAIL[language];
  return { subject: filled(subject), text: filled(body) };
}

export interface LeaderMailOptions {
  readonly sender: LeaderMailSender;
  /** Whether mails of Teams may go out now. */
  readonly isOn: () => boolean;
  readonly gameUrl: string;
}

/**
 * Tells leaders by mail that the team is about to get another. A mail can not be taken back, so that it was sent is written
 * down before it is: whatever happens between the two, there is none rather than a second one.
 */
export class LeaderMails {
  /** The mail service has failed in this round. */
  private isServiceDown = false;

  constructor(
    private readonly options: LeaderMailOptions & {
      readonly store: Pick<TeamStore, "withAbsentLeader" | "noticeToLeader">;
      readonly clock: () => number;
      readonly log: (line: string) => void;
    }
  ) {}

  /** A round begins: the teams whose leaders may have to be told now. */
  async due(): Promise<readonly string[]> {
    this.isServiceDown = false;
    return this.options.isOn() ? this.options.store.withAbsentLeader(toBeTold(this.options.clock())) : [];
  }

  /** Rejects only if the database fails: then no mail was sent. */
  async write(teamId: string): Promise<void> {
    const { store, sender, isOn, gameUrl, clock, log } = this.options;
    // Each mail a failing service is given is lost: one in a round is enough to see whether it is there again.
    if (this.isServiceDown || !isOn()) return;
    const now = clock();
    const notice = await store.noticeToLeader(teamId, toBeTold(now), now);
    if (notice === undefined) return;
    try {
      await sender.sendLeaderMail(notice.email, leaderMail(notice, gameUrl));
    } catch (error) {
      this.isServiceDown = true;
      log(`[teams] a mail to a leader was not taken (${failureKind(error)}). It is not sent again`);
    }
  }
}
