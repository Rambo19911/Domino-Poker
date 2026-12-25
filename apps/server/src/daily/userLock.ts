/** Runs the work given for one account one after the other, also after work that failed. Accounts do not wait for each other. */
export type UserLock = <T>(userId: string, work: () => Promise<T>) => Promise<T>;

/** It holds within this process alone: what must never happen twice needs the database's own guard as well. */
export function createUserLock(): UserLock {
  const chains = new Map<string, Promise<void>>();
  return (userId, work) => {
    const run = (chains.get(userId) ?? Promise.resolve()).then(work);
    const tail = run.then(
      () => undefined,
      () => undefined
    );
    chains.set(userId, tail);
    void tail.then(() => {
      if (chains.get(userId) === tail) {
        chains.delete(userId);
      }
    });
    return run;
  };
}
