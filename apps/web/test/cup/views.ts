import { cup, type CupErrorCode } from "@domino-poker/shared";
import { keyOf } from "../publicKey";

/**
 * Cup views for tests, built by the same shared function the server uses, so a
 * test can never hold a view the server could not send.
 */

/** Saturday 10:00 in Riga. */
export const START = Date.parse("2026-12-19T08:00:00Z");
export const OPENS = START - cup.CUP_CONFIG.checkInWindowMs;
export const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
export const FEE = cup.CUP_CONFIG.entryFee;

const CUP = cup.newCup(WEDNESDAY);

export interface ViewInput {
  readonly state?: cup.CupState;
  readonly now?: number;
  readonly entry?: cup.EntryState;
  readonly balance?: number;
  readonly standing?: cup.CupStanding;
  readonly guest?: boolean;
  readonly entries?: number;
  readonly checkedIn?: number;
  readonly cancelReason?: cup.CupCancelReason;
  /** Who gave to the prizes, the most first. */
  readonly patrons?: readonly (cup.Patron | cup.GonePatron)[];
  /** What the account itself gave. */
  readonly gave?: number;
  /** The cup that was settled last, as the database holds it. */
  readonly last?: cup.OverCup;
  /** What the rows of that cup say of the account. */
  readonly myLast?: cup.AccountInCup;
}

/** So many patrons, each with less than the one before. */
export function patronsOf(count: number): cup.Patron[] {
  const names = ["domino_wolf", "Ilze", "Long_Name_Of_20_Char", "kauls77", "Aleks77", "Cids", "Janis", "Zane", "Oskars", "Elina", "Rolands", "Baiba"];
  const amounts = [1_250_000, 1_000_000, 500_000, 300_000, 250_000];
  return Array.from({ length: count }, (_, index) => {
    const name = names[index % names.length]! + (index < names.length ? "" : index);
    return { publicKey: keyOf(name), name, avatar: `avatar-${String((index % 38) + 1).padStart(2, "0")}`, amount: amounts[index] ?? 50_000 };
  });
}

const WEEK = 7 * 24 * 60 * 60_000;
const PREVIOUS = cup.newCup(WEDNESDAY - WEEK);
const OVER = {
  id: PREVIOUS.id,
  localStart: PREVIOUS.localStart,
  timeZone: PREVIOUS.timeZone,
  startsAt: PREVIOUS.startsAt,
  entryFee: PREVIOUS.entryFee,
  guarantee: PREVIOUS.guarantee
};

/** Last week's cup, paid: 18 fees in a pool of 560,000, 17 at the start. */
export const LAST_PAID: Extract<cup.OverCup, { state: "paid" }> = {
  ...OVER,
  state: "paid",
  field: { entries: 18, checkedIn: 17 },
  seedCommitment: "ab".repeat(32),
  seed: "cd".repeat(32),
  places: [
    { place: 1, publicKey: keyOf("domino_wolf"), name: "domino_wolf", prize: 280_000 },
    { place: 2, publicKey: keyOf("Ilze"), name: "Ilze", prize: 140_000 },
    { place: 3, publicKey: keyOf("Marta"), name: "Marta", prize: 84_000 },
    { place: 4, publicKey: keyOf("kauls77"), name: "kauls77", prize: 56_000 }
  ]
};

/** Last week's cup, cancelled: five checked in where nine are needed. */
export const LAST_REFUNDED: Extract<cup.OverCup, { state: "refunded" }> = {
  ...OVER,
  state: "refunded",
  field: { entries: 6, checkedIn: 5 },
  seedCommitment: "ab".repeat(32),
  seed: "cd".repeat(32),
  cancelReason: "below_min_field"
};

const paidFee = { at: PREVIOUS.startsAt - WEEK / 7, amount: FEE, refunded: false };

/** What the rows of the last cup say of the account, by how the cup went for it. */
export const lastAs = {
  finalist: (place: number, prize: number): cup.AccountInCup => ({
    entry: { attempt: 1, state: "finalist" },
    payment: paidFee,
    standing: { kind: "finalist", place },
    prize
  }),
  eliminated: (stage: number): cup.AccountInCup => ({
    entry: { attempt: 1, state: "eliminated" },
    payment: paidFee,
    standing: { kind: "eliminated", stage },
    prize: undefined
  }),
  noShow: { entry: { attempt: 1, state: "no_show" }, payment: paidFee, standing: undefined, prize: undefined },
  refunded: { entry: { attempt: 1, state: "registered" }, payment: { ...paidFee, refunded: true }, standing: undefined, prize: undefined }
} satisfies Record<string, cup.AccountInCup | ((...args: never[]) => cup.AccountInCup)>;

export function viewOf(input: ViewInput = {}): cup.CupView {
  const entries = input.entries ?? 22;
  const given = input.patrons ?? [];
  const donated = cup.donatedInAll(given.map((patron) => cup.donationAmount(patron.amount)));
  return cup.cupView({
    cup: { ...CUP, state: input.state ?? "registration", cancelReason: input.cancelReason ?? null },
    field: { entries, checkedIn: input.checkedIn ?? 0, ...(donated === undefined ? {} : { donated }) },
    patrons: given.length === 0 ? undefined : { count: given.length, top: given.slice(0, cup.TOP_PATRONS) },
    now: input.now ?? WEDNESDAY,
    last: input.last,
    ...(input.guest === true
      ? {}
      : {
          account: {
            entry: input.entry === undefined ? undefined : { attempt: 1, state: input.entry },
            balance: input.balance ?? 50_000,
            standing: input.standing,
            donated: input.gave === undefined ? undefined : cup.donationAmount(input.gave),
            last: input.myLast
          }
        })
  });
}

export const refusal = (code: CupErrorCode): { readonly kind: "refused"; readonly code: CupErrorCode } => ({
  kind: "refused",
  code
});
