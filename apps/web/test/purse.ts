import type { TellPurse } from "../lib/auth/usePurse";

/** A purse that only hands on what it is told. */
export const purseOf =
  (told: (sum: number) => void = () => undefined): TellPurse =>
  (sum) => {
    told(sum);
    return () => undefined;
  };

/** A purse that writes down what it shows, one after another: a sum as it is told, without its prize, and then with it. */
export function writtenPurse(): { readonly shown: number[]; readonly tell: TellPurse } {
  const shown: number[] = [];
  const tell: TellPurse = (sum, prize = 0) => {
    shown.push(sum - prize);
    return () => void shown.push(sum);
  };
  return { shown, tell };
}
