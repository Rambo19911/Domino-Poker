/** An address an account logged in from. */
export interface LoginAddress {
  readonly userId: string;
  readonly ip: string;
}

export interface SharedAddress {
  /** The addresses it shares, in order. */
  readonly ips: readonly string[];
  /** The other accounts seen at any of them, in order. */
  readonly with: readonly string[];
}

/**
 * Which of a group of accounts logged in from an address another one of the group did: ask with an account's id;
 * `undefined` for one that shares none, or of whom no address is known. Only a mark for the admin: a shared address
 * is no proof (a family, a school, a phone company), so nothing may be done by it.
 */
export function sharedAddresses(logins: Iterable<LoginAddress>): (userId: string) => SharedAddress | undefined {
  const accountsAt = new Map<string, Set<string>>();
  const addressesOf = new Map<string, Set<string>>();
  for (const { userId, ip } of logins) {
    accountsAt.set(ip, (accountsAt.get(ip) ?? new Set()).add(userId));
    addressesOf.set(userId, (addressesOf.get(userId) ?? new Set()).add(ip));
  }
  return (userId) => {
    const ips = [...(addressesOf.get(userId) ?? [])].filter((ip) => accountsAt.get(ip)!.size > 1).sort();
    if (ips.length === 0) return undefined;
    const seen = new Set(ips.flatMap((ip) => [...accountsAt.get(ip)!]));
    return { ips, with: [...seen].filter((other) => other !== userId).sort() };
  };
}
