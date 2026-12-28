import { TEAM_CONFIG } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { absentSince, nextLeader, type TeamMate } from "../../src/teams/nextLeader.js";

const DAY = 86_400_000;
const MINUTE = 60_000;
const AWAY = TEAM_CONFIG.awayDays * DAY;
const NOW = Date.UTC(2027, 0, 15);

/** Somebody who was here a minute ago, and joined as the first letter of their name says. */
const mate = (userId: string, change: Partial<TeamMate> = {}): TeamMate => ({ userId, joinedAt: userId.charCodeAt(0), onlineSince: undefined, lastSeenAt: NOW - MINUTE, isBanned: false, ...change });
const away = (days = 0): Partial<TeamMate> => ({ lastSeenAt: NOW - AWAY - days * DAY });
const leads = (leaderId: string, ...members: readonly TeamMate[]) => nextLeader(members, leaderId, NOW - AWAY)?.userId;

describe("nextLeader", () => {
  it("the leader stays until they are away for ten days, however fresh the others are", () => {
    const [ann, bob] = [mate("ann", { lastSeenAt: NOW - AWAY + 1 }), mate("bob", { onlineSince: NOW })];
    expect(leads("ann", bob, ann)).toBe("ann");
    expect(leads("ann", bob, { ...ann, lastSeenAt: NOW - AWAY })).toBe("bob");
    // Here without a break for longer than that: `lastSeenAt` is not asked.
    expect(leads("ann", bob, { ...ann, ...away(), onlineSince: NOW - AWAY })).toBe("ann");
  });

  it("who is here comes first, of them who came last; then who was seen last, who joined first, and the id", () => {
    const here = (userId: string, since: number) => mate(userId, { onlineSince: NOW - since * MINUTE, lastSeenAt: NOW - since * MINUTE });
    const ranks = [here("fay", 1), here("eve", 2), mate("dan", { lastSeenAt: NOW }), mate("cat"), { ...mate("gil"), userId: "a", joinedAt: 200 }, { ...mate("hal"), userId: "b", joinedAt: 200 }, mate("ivy", away()), mate("jon", away(1))];
    for (const [rank, first] of ranks.entries()) {
      const rest = ranks.slice(rank);
      expect(leads("gone", ...rest), first.userId).toBe(first.userId);
      expect(leads("gone", ...rest.reverse()), first.userId).toBe(first.userId);
    }
  });

  it("where all are away the leader stays, and whoever comes first leads", () => {
    const [ann, bob, cat] = [mate("ann", away(3)), mate("bob", away(2)), mate("cat", away(1))];
    expect(leads("ann", ann, bob, cat)).toBe("ann");
    expect(leads("ann", ann, { ...bob, onlineSince: NOW }, cat)).toBe("bob");
    expect(leads("ann", { ...ann, onlineSince: NOW }, bob, cat)).toBe("ann");
    // The leader is gone: the freshest of those who are left.
    expect(leads("ann", bob, cat)).toBe("cat");
  });

  it("who is banned leads nobody, also where all others are away, but for a team in which all are banned", () => {
    const banned = { isBanned: true };
    const ann = mate("ann", { ...banned, onlineSince: NOW });
    expect(leads("ann", ann, mate("bob"), mate("cat", { lastSeenAt: NOW }))).toBe("cat");
    expect(leads("ann", ann, mate("bob", away(1)), mate("cat", away(2)))).toBe("bob");
    expect(leads("bob", ann, mate("bob", away()))).toBe("bob");
    expect(leads("bob", ann, mate("bob", { ...banned, ...away() }))).toBe("bob");
    expect(leads("gone", mate("bob", { ...banned, ...away() }), ann)).toBe("ann");
    expect(leads("gone")).toBeUndefined();
  });

  it("where it can not be told who is away nobody is, and who is banned or gone is followed all the same", () => {
    const [ann, bob, cat] = [mate("ann", { lastSeenAt: 0 }), mate("bob", { lastSeenAt: 1 }), mate("cat", { lastSeenAt: 2 })];
    const leader = (...members: readonly TeamMate[]) => nextLeader(members, "ann", -Infinity)?.userId;
    expect([leader(cat, bob, ann), leader({ ...ann, isBanned: true }, bob, cat), leader(bob, cat)]).toEqual(["ann", "cat", "cat"]);
  });

  it("no team is without a leader, nor led by somebody absent while another is fresh: 4,000 of them for 400 days, with two silences", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
    const wrong: string[] = [];
    let [changes, nights] = [0, 0];
    for (let team = 0; team < 4_000; team += 1) {
      // Half of them come every few days at most.
      let members = Array.from({ length: 1 + Math.floor(random() * TEAM_CONFIG.maxMembers) }, (_, n) => ({ ...mate(`p${n}`, { joinedAt: n, lastSeenAt: 0 }), habit: random() * random() }));
      let leaderId = "p0";
      const silences = [60 + Math.floor(random() * 80), 230 + Math.floor(random() * 80)];
      for (let day = 1; day <= 400; day += 1) {
        const now = day * DAY;
        const isSilent = silences.some((from) => day >= from && day < from + 60);
        members = members.map((one) => {
          const comes = !isSilent && random() < one.habit;
          const lastSeenAt = comes ? now - Math.floor(random() * DAY) : one.lastSeenAt;
          return { ...one, lastSeenAt, onlineSince: comes && random() < 0.2 ? lastSeenAt : undefined, isBanned: random() < (one.isBanned ? 0.9 : 0.001) };
        });
        if (members.length > 1 && random() < 0.002) {
          const goneId = random() < 0.3 ? leaderId : members.at(-1)!.userId;
          members = members.filter(({ userId }) => userId !== goneId);
        }

        const next = nextLeader(members, leaderId, now - AWAY);
        const isFresh = (one: TeamMate) => !one.isBanned && (one.onlineSince !== undefined || now - one.lastSeenAt < AWAY);
        const before = members.find(({ userId }) => userId === leaderId);
        const isAsleep = !members.some(isFresh);
        const say = (what: string) => wrong.push(`team ${team}, day ${day}: ${what}`);
        if (next === undefined || !members.includes(next)) {
          say("nobody leads");
          break;
        }
        if (!isAsleep && !isFresh(next)) say("led by somebody absent");
        if (before !== undefined && next !== before && (isFresh(before) || (isAsleep && !before.isBanned))) say("the leader was changed for nothing");
        if (next.isBanned && members.some(({ isBanned }) => !isBanned)) say("led by somebody banned");
        if (nextLeader([...members].reverse(), next.userId, now - AWAY) !== next) say("another one, asked again");
        changes += Number(next !== before);
        nights += Number(isAsleep);
        leaderId = next.userId;
      }
    }
    expect(wrong).toEqual([]);
    // Else it would have proved nothing.
    expect(changes).toBeGreaterThan(5_000);
    expect(nights).toBeGreaterThan(100_000);
  });
});

describe("absentSince", () => {
  const start = (at: number, lastSightBefore: number | null) => ({ at, lastSightBefore });

  it("nobody is away in the first two minutes of the server: everybody is still coming back", () => {
    const began = start(NOW, NOW - MINUTE);
    expect([absentSince(NOW, began), absentSince(NOW + 2 * MINUTE - 1, began)]).toEqual([-Infinity, -Infinity]);
    expect(absentSince(NOW + 2 * MINUTE, began)).toBe(NOW + 2 * MINUTE - AWAY);
  });

  it("nor on the first day after one or more on which nobody could be seen", () => {
    for (const lastSight of [NOW - DAY, NOW - 30 * DAY, null]) {
      const began = start(NOW, lastSight);
      expect(absentSince(NOW + DAY - 1, began)).toBe(-Infinity);
      expect(absentSince(NOW + DAY, began)).toBe(NOW + DAY - AWAY);
    }
    expect(absentSince(NOW + 2 * MINUTE, start(NOW, NOW - DAY + 1))).toBe(NOW + 2 * MINUTE - AWAY);
  });
});
