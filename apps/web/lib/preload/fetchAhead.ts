/** Most files are small, so a far server's answers are what takes the time; yet so few that a file the player asks for meanwhile does not wait. */
const AT_A_TIME = 6;

/** Gets a file into the browser's cache, and says how many bytes it is. */
export type FetchFile = (path: string) => Promise<number>;

/**
 * Loads files before they are asked for, in their order, until about `budget` bytes have
 * come: what is over it stays out, so the nearest must come first. Each file is asked for once,
 * however often it is started again; one that does not come is left to the screen that shows it.
 */
export function createFetchAhead(fetchFile: FetchFile, budget: number): { readonly start: (paths: readonly string[], large?: readonly string[]) => () => void } {
  const asked = new Set<string>();
  let spent = 0;
  return {
    /**
     * Goes on until the returned function is called; the files on their way still come. `large`: after all the others, one
     * at a time, so that a game that begins waits for no more than one of them.
     */
    start: (paths, large = []) => {
      let stopped = false;
      /** Each takes the next file that nobody has asked for. */
      const load = async (files: readonly string[]): Promise<void> => {
        for (const path of files) {
          if (stopped || spent >= budget) return;
          if (asked.has(path)) continue;
          asked.add(path);
          const bytes = await fetchFile(path).catch(() => 0);
          spent += bytes;
        }
      };
      void Promise.all(Array.from({ length: AT_A_TIME }, () => load(paths))).then(() => load(large));
      return () => {
        stopped = true;
      };
    }
  };
}

/** `force-cache`: a file loaded in an earlier visit is good enough, and nothing goes over the network. */
export const fetchFromBrowser: FetchFile = async (path) => {
  const response = await fetch(path, { priority: "low", cache: "force-cache" });
  return response.ok ? (await response.blob()).size : 0;
};
