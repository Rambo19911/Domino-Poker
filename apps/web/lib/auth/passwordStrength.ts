export type StrengthLevel = "weak" | "fair" | "good" | "strong";

export interface PasswordStrength {
  /** 0 for nothing, 1 for as strong as the meter shows. */
  readonly share: number;
  readonly level: StrengthLevel;
  readonly meets: { readonly length: boolean; readonly cases: boolean; readonly digit: boolean; readonly symbol: boolean };
}

/** The server takes no shorter password (`passwordField`, apps/server/src/auth/authFields.ts). */
const MIN_LENGTH = 8;
/** Bits at which the meter is full. */
const FULL_BITS = 76;
const LEVELS: readonly (readonly [bits: number, level: StrengthLevel])[] = [
  [62, "strong"],
  [44, "good"],
  [26, "fair"]
];
const COMMON = /^(pass|qwert|letmein|admin|welcome|iloveyou|domino|parole)/iu;

/**
 * An estimate for the one who types, never a rule: the characters that say
 * something new, times the bits of the kinds of characters used. Repeats and
 * runs ("aaa", "123") count for little, and so does a well-known beginning.
 */
export function passwordStrength(password: string): PasswordStrength {
  const has = (kind: RegExp): boolean => kind.test(password);
  const [lower, upper, digit, symbol] = [has(/\p{Ll}/u), has(/\p{Lu}/u), has(/\d/u), has(/[^\p{L}\d]/u)];
  const pool = (lower ? 26 : 0) + (upper ? 26 : 0) + (digit ? 10 : 0) + (symbol ? 32 : 0);
  let told = 0;
  for (let index = 0; index < password.length; index += 1) told += newness(password, index);
  const bits = told * Math.log2(pool || 1) * (COMMON.test(password) ? 0.5 : 1);
  const long = password.length >= MIN_LENGTH;
  const level = LEVELS.find(([needed]) => bits >= needed)?.[1] ?? "weak";
  return {
    share: Math.min(1, bits / FULL_BITS),
    // One the server would refuse is weak, whatever it is made of.
    level: long ? level : "weak",
    meets: { length: long, cases: lower && upper, digit, symbol }
  };
}

function newness(password: string, index: number): number {
  if (index === 0) return 1;
  const code = password.charCodeAt(index);
  if (Math.abs(code - password.charCodeAt(index - 1)) <= 1) return 0.3;
  return index > 1 && code === password.charCodeAt(index - 2) ? 0.6 : 1;
}
