import type { MatchCancel, MatchSettlement } from "./ClassicStore.js";
import type { Rules, Seats } from "./room.js";
import type { Effect, MatchPlayer } from "./roomEvents.js";

/**
 * A room's effects as the shell carries them out (pure). Each effect stands
 * alone except the steps of one match that must land in the books together,
 * which become one action each:
 *
 *   - `bank` + `startMatch`               → `begin`  (the match row and its bank);
 *   - `settleBank` + `payout`s + `burn`   → `settle` (one transaction), first,
 *     whenever the step ended the match at its table, money or not;
 *   - `cancelMatch` + `burn`              → `cancel` (the refunds stay refunds).
 *
 * Which fees a match banked is the shell's memory (`matchEntries`): a fee that
 * is not paid out of the bank or refunded was forfeited.
 */

type Folded = "bank" | "startMatch" | "settleBank" | "payout" | "burn" | "cancelMatch";

export type Action =
  | Exclude<Effect, { readonly kind: Folded }>
  | {
      readonly kind: "begin";
      readonly matchId: string;
      readonly rules: Rules;
      readonly target: number;
      readonly pot: number;
      readonly entryIds: readonly string[];
      readonly players: Seats<MatchPlayer>;
    }
  | { readonly kind: "settle"; readonly settlement: MatchSettlement }
  | { readonly kind: "cancel"; readonly cancel: MatchCancel };

type Of<K extends Effect["kind"]> = Extract<Effect, { readonly kind: K }>;

const ofKind =
  <K extends Effect["kind"]>(kind: K) =>
  (effect: Effect): effect is Of<K> =>
    effect.kind === kind;

/**
 * `endedMatch`: the match this step ended at its table, if it did.
 * `matchEntries`: the fees a match banked when it began.
 */
export function planEffects(effects: readonly Effect[], endedMatch: string | undefined, matchEntries: (matchId: string) => readonly string[]): readonly Action[] {
  const actions: Action[] = endedMatch === undefined ? [] : [{ kind: "settle", settlement: settlementOf(effects, endedMatch, matchEntries(endedMatch)) }];
  for (const effect of effects) {
    actions.push(...actionOf(effect, effects, matchEntries));
  }
  return actions;
}

function actionOf(effect: Effect, effects: readonly Effect[], matchEntries: (matchId: string) => readonly string[]): readonly Action[] {
  switch (effect.kind) {
    case "startMatch":
      return [beginOf(effect, effects)];
    case "cancelMatch":
      return [{ kind: "cancel", cancel: cancelOf(effect.matchId, effects, matchEntries(effect.matchId)) }];
    case "bank":
    case "settleBank":
    case "payout":
    case "burn":
      return [];
    default:
      return [effect];
  }
}

function beginOf(start: Of<"startMatch">, effects: readonly Effect[]): Action {
  const bank = effects.filter(ofKind("bank")).find((effect) => effect.matchId === start.matchId);
  return { kind: "begin", matchId: start.matchId, rules: start.rules, target: start.target, pot: bank?.pot ?? 0, entryIds: bank?.entryIds ?? [], players: start.players };
}

function burnedIn(effects: readonly Effect[], matchId: string): number {
  return effects.filter(ofKind("burn")).find((effect) => effect.matchId === matchId)?.amount ?? 0;
}

function settlementOf(effects: readonly Effect[], matchId: string, banked: readonly string[]): MatchSettlement {
  const paid = effects.filter(ofKind("settleBank")).find((effect) => effect.matchId === matchId)?.entryIds ?? [];
  const payouts = effects
    .filter(ofKind("payout"))
    .filter((effect) => effect.matchId === matchId)
    .map(({ ref, userId, amount }) => ({ ref, userId, amount }));
  return { matchId, paid, forfeited: banked.filter((entryId) => !paid.includes(entryId)), payouts, burned: burnedIn(effects, matchId) };
}

function cancelOf(matchId: string, effects: readonly Effect[], banked: readonly string[]): MatchCancel {
  const refunded = new Set(effects.filter(ofKind("refund")).map((effect) => effect.entryId));
  return { matchId, forfeited: banked.filter((entryId) => !refunded.has(entryId)), burned: burnedIn(effects, matchId) };
}
