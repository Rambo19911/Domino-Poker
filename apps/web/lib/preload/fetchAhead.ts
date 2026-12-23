/** Most files are small, so a far server's answers are what takes the time; yet so few that a file the player asks for meanwhile does not wait. */
const AT_A_TIME = 6;

/** Gets a file into the browser's cache, and says how many bytes it is. */
export type FetchFile = (path: string) => Promise<number>;

/**
 * Loads files before they are asked for, in their order, until about `budget` bytes have
 * come: what is over it stays out, so the nearest must come first. Each file is asked for once,
 * however often it is started again; one that does not come is left to the screen that shows it.
 */
export function createFetchAhead(fetchFile: FetchFile, budget: number): { readonly start: (paths: readonly string[]) => () => void } {
  const asked = new Set<string>();
  let spent = 0;
  return {
    /** Goes on until the returned function is called; the files on their way still come. */
    start: (paths) => {
      let stopped = false;
      // One iterator for all: each takes the next file that nobody has taken.
      const waiting = paths.values();
      const load = async (): Promise<void> => {
        for (const path of waiting) {
          if (stopped || spent >= budget) return;
          if (asked.has(path)) continue;
          asked.add(path);
          const bytes = await fetchFile(path).catch(() => 0);
          spent += bytes;
        }
      };
      for (let nth = 0; nth < AT_A_TIME; nth += 1) void load();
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
