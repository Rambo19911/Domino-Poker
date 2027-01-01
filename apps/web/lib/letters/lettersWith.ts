/** Names the talk of an account (`me`, its public key) with another: a letter begun in one place is found again in every other. */
export const lettersWith = (me: string, other: string): string => `letters ${me} ${other}`;
