import type { AdminCup, AdminCupOverview } from "../lib/cup";

/**
 * Cups as `GET /admin/cup` answers them. The server's own test parses every
 * fixture here with the schema it parses its answer with
 * (apps/server/test/cup/cupAdminContract.test.ts), so a shape the server would
 * never send cannot hide here.
 */

export const NOW = Date.UTC(2026, 11, 19, 8, 50);
const START = Date.UTC(2026, 11, 19, 8, 0);

export function cupOf(overrides: Partial<AdminCup> = {}): AdminCup {
  return {
    id: "cup-2026-W51",
    state: "registration",
    localStart: "2026-12-19T10:00",
    timeZone: "Europe/Riga",
    startsAt: START,
    rev: 1,
    entryFee: 20_000,
    guarantee: 200_000,
    entries: 3,
    checkedIn: 0,
    noShows: 0,
    fieldSize: null,
    prizePool: 260_000,
    prizes: [130_000, 65_000, 39_000, 26_000],
    halted: null,
    cancelReason: null,
    seedCommitment: null,
    seed: null,
    money: { feesHeld: 3, held: 60_000, refunded: 0, prizesPaid: 0 },
    stages: [],
    live: [],
    settlement: null,
    entryList: [
      { userId: "u-ann", name: "Ann", state: "registered", attempt: 1, outStage: null, finalPlace: null, prize: null, sharedIp: { ips: ["203.0.113.7"], with: ["u-ben"], sameTable: [] } },
      { userId: "u-ben", name: "Ben", state: "registered", attempt: 1, outStage: null, finalPlace: null, prize: null, sharedIp: { ips: ["203.0.113.7"], with: ["u-ann"], sameTable: [] } },
      { userId: "u-cat", name: "Cat", state: "registered", attempt: 1, outStage: null, finalPlace: null, prize: null, sharedIp: null }
    ],
    actions: {
      resume: { allowed: false, reason: "cup_not_halted" },
      retrySettlement: { allowed: false, reason: "cup_not_settling" },
      cancel: { allowed: true }
    },
    ...overrides
  };
}

export function overviewOf(cups: readonly AdminCup[], overrides: Partial<AdminCupOverview> = {}): AdminCupOverview {
  return {
    now: NOW,
    conductor: { owner: "4f1c2d7e-0000-4000-8000-000000000001", here: true, aliveAt: NOW - 1_500, expiresAt: NOW + 13_500, outage: "none" },
    journal: { since: NOW - 3_600_000, counts: { stop: 0, stall: 0, failure: 0, wait: 0, recovery: 0 }, recent: [] },
    cups: [...cups],
    ...overrides
  };
}

/** A running cup in its first stage: two tables live, one stuck past its move clock. */
export const RUNNING: AdminCup = cupOf({
  state: "running",
  rev: 3,
  entries: 9,
  checkedIn: 9,
  fieldSize: 9,
  prizePool: 380_000,
  prizes: [190_000, 95_000, 57_000, 38_000],
  seedCommitment: "9c1e5b0d4a7f2e8c3b6a1d0f9e8c7b6a5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a",
  money: { feesHeld: 9, held: 180_000, refunded: 0, prizesPaid: 0 },
  stages: [
    { index: 0, rule: "heats", players: 9, tables: 3, tablesDone: 1, rounds: 10, state: "running", startsAt: START },
    { index: 1, rule: "win", players: 4, tables: 1, tablesDone: 0, rounds: 10, state: "pending", startsAt: null }
  ],
  live: [
    { stage: 0, tableNo: 1, moment: "play", round: 4, watchers: 2, paused: false, stalled: null },
    { stage: 0, tableNo: 2, moment: "play", round: 3, watchers: 0, paused: false, stalled: { on: "move_clock", overdueMs: 12_000 } }
  ],
  entryList: [
    { userId: "u-ann", name: "Ann", state: "playing", attempt: 1, outStage: null, finalPlace: null, prize: null, sharedIp: { ips: ["203.0.113.7"], with: ["u-ben"], sameTable: ["u-ben"] } },
    { userId: "u-ben", name: "Ben", state: "playing", attempt: 1, outStage: null, finalPlace: null, prize: null, sharedIp: { ips: ["203.0.113.7"], with: ["u-ann"], sameTable: ["u-ann"] } }
  ]
});

/** The cup the conductor stopped: only resume and cancel apply. */
export const HALTED: AdminCup = cupOf({
  ...RUNNING,
  halted: "stage 0: 9 entries play, its tables seat 8",
  live: [],
  actions: { resume: { allowed: true }, retrySettlement: { allowed: false, reason: "cup_not_settling" }, cancel: { allowed: true } }
});

/** A finished cup whose settlement waits for a fee a registration holds. */
export const WAITING: AdminCup = cupOf({
  ...RUNNING,
  state: "finished",
  rev: 4,
  live: [],
  stages: RUNNING.stages.map((stage) => ({ ...stage, state: "complete", tablesDone: stage.tables })),
  settlement: { kind: "wait", fees: [{ userId: "u-late", attempt: 1, amount: 20_000 }] },
  entryList: [...RUNNING.entryList, { userId: "u-late", name: "Late", state: "pending", attempt: 1, outStage: null, finalPlace: null, prize: null, sharedIp: null }],
  actions: { resume: { allowed: false, reason: "cup_not_halted" }, retrySettlement: { allowed: true }, cancel: { allowed: false, reason: "cup_being_paid" } }
});

/** A cup the admin cancelled, every fee returned, its seed public. */
export const REFUNDED: AdminCup = cupOf({
  id: "cup-2026-W50",
  state: "refunded",
  rev: 4,
  localStart: "2026-12-12T10:00",
  startsAt: START - 7 * 24 * 3_600_000,
  cancelReason: "admin",
  seedCommitment: RUNNING.seedCommitment,
  seed: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  money: { feesHeld: 0, held: 0, refunded: 60_000, prizesPaid: 0 },
  actions: { resume: { allowed: false, reason: "cup_not_halted" }, retrySettlement: { allowed: false, reason: "cup_not_settling" }, cancel: { allowed: false, reason: "cup_cancelled" } }
});

/** A cup in registration with two donations in its fund and one whose server stopped with the coins taken. */
export const DONATED: AdminCup = cupOf({
  prizePool: 410_000,
  prizes: [205_000, 102_500, 61_500, 41_000],
  donations: {
    given: 350_000,
    inPool: 150_000,
    burned: 150_000,
    returned: 0,
    list: [
      { userId: "u-ann", donationId: "d-1", name: "Ann", amount: 50_000, state: "confirmed", at: START - 3_600_000 },
      { userId: "u-giver", donationId: "d-1", name: "Giver", amount: 250_000, state: "confirmed", at: START - 3_000_000 },
      { userId: "u-late", donationId: "d-2", name: "Late", amount: 50_000, state: "pending", at: START - 2_000 }
    ]
  }
});

/** A finished cup whose settlement waits for a donation that did not get into the fund before the start. */
export const WAITING_DONATION: AdminCup = cupOf({
  ...WAITING,
  prizePool: 405_000,
  prizes: [202_500, 101_250, 60_750, 40_500],
  donations: {
    given: 100_000,
    inPool: 25_000,
    burned: 25_000,
    returned: 0,
    list: [
      { userId: "u-ann", donationId: "d-1", name: "Ann", amount: 50_000, state: "confirmed", at: START - 3_600_000 },
      { userId: "u-giver", donationId: "d-1", name: "Giver", amount: 50_000, state: "pending", at: START - 1_000 }
    ]
  },
  settlement: { kind: "wait_donations", donations: [{ userId: "u-giver", donationId: "d-1", amount: 50_000 }] },
  entryList: RUNNING.entryList
});

/** A cancelled cup that has returned its donation, whose giver has deleted the account since. */
export const DONATION_BACK: AdminCup = cupOf({
  ...REFUNDED,
  donations: { given: 50_000, inPool: 0, burned: 0, returned: 50_000, list: [{ userId: null, donationId: "d-1", name: "Former player", amount: 50_000, state: "refunded", at: REFUNDED.startsAt - 3_600_000 }] }
});

/** Every fixture, for the server's contract test. */
export const ALL_OVERVIEWS: readonly AdminCupOverview[] = [
  overviewOf([cupOf()]),
  overviewOf([RUNNING, REFUNDED], {
    journal: {
      since: NOW - 3_600_000,
      counts: { stop: 0, stall: 1, failure: 2, wait: 0, recovery: 1 },
      recent: [
        { at: NOW - 4_000, kind: "failure", line: "[cup] wake failed: error P0001", repeats: 40 },
        { at: NOW - 90_000, kind: "stall", line: "[cup] table cup-2026-W51/0/2: stuck 12 s past its move_clock, moved on", repeats: 1 }
      ]
    }
  }),
  overviewOf([HALTED], { conductor: { owner: "other-server", here: false, aliveAt: NOW - 90_000, expiresAt: NOW - 75_000, outage: "paused" } }),
  overviewOf([WAITING]),
  overviewOf([DONATED]),
  overviewOf([WAITING_DONATION, DONATION_BACK]),
  overviewOf([], { conductor: { owner: null, here: false, aliveAt: null, expiresAt: null, outage: "too_long" } })
];
