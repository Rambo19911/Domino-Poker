import { TEAM_CONFIG, type MyTeam, type social, type TeamToJoin } from "@domino-poker/shared";

import { keyOf } from "../publicKey";

/** What a server says of teams, for tests: each answer whole, with only what the test is about named. */

type As<Role extends MyTeam["role"]> = Extract<MyTeam, { readonly role: Role }>;

export const HOUR = 3_600_000;
/** An afternoon, by the clock of who plays. */
export const NOW = new Date(2026, 11, 28, 15, 0).getTime();
/** So many days later at that hour. */
export const inDays = (days: number, hour = 15): number => new Date(2026, 11, 28 + days, hour, 0).getTime();

export const person = (name: string): social.Person => ({ u: keyOf(name), name, avatar: "avatar-01" });

const face = (name: string) => ({ teamId: `team-${name}`, name, tag: name.slice(0, 3).toUpperCase(), crest: "3-7-12-4-11-2-v1", level: 0 });
export const toJoin = (name: string, more: Partial<TeamToJoin> = {}): TeamToJoin => ({
  ...face(name),
  members: 4,
  isAwake: true,
  leader: { name: "Luna", seenAt: NOW - HOUR },
  applyFrom: null,
  ...more
});

export const outside = (more: Partial<As<"none">> = {}): As<"none"> => ({ role: "none", ended: null, applied: [], refusedBy: [], ...more });

const mate = (name: string, isLeader: boolean, isOnline: boolean): As<"member">["members"][number] => ({
  player: person(name),
  isLeader,
  presence: isOnline ? { online: true } : { online: false, seenAt: NOW - HOUR }
});
const own = () => ({ ...face("Owls"), bank: 1_000, requests: [], closes: null, payoutsFrom: null, depositNeeds: null });

/** Ann leads the Owls; Ben is in the team, and here; Cid is in it, and away. */
export const asMember = (more: Partial<As<"member">> = {}): As<"member"> => ({
  ...own(),
  role: "member",
  members: [mate("Ann", true, true), mate("Ben", false, true), mate("Cid", false, false)],
  may: { save: false, request: true },
  ...more
});
export const asLeader = (more: Partial<As<"leader">> = {}): As<"leader"> => ({
  ...own(),
  role: "leader",
  members: [
    { ...mate("Ann", true, true), canLead: false, removal: null },
    { ...mate("Ben", false, true), canLead: true, removal: { share: 100 } },
    { ...mate("Cid", false, false), canLead: false, removal: { share: 0 } }
  ],
  applicants: [person("Dan")],
  inviteCode: "K7QM2X",
  nextLeader: person("Ben"),
  may: { save: false, pay: true, disband: true, takeBack: false },
  ...more
});

export const wants = (name: string, amount = 50) => ({ requestId: `request-${name}`, player: person(name), amount, reason: "The cup", at: NOW });

export const FULL = TEAM_CONFIG.maxMembers;
