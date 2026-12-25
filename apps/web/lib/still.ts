import { buildSwitch } from "./buildSwitch";

declare global {
  interface Window {
    /** Set to "on" before the page loads by a browser test that looks at what moves; heard only where `NEXT_PUBLIC_STILL` is on. */
    __atmosphere?: "on" | undefined;
  }
}

/**
 * What is only decoration stands still: in the browser tests, which draw without a graphics card and would
 * time out otherwise. `next.config.ts` says it, and never in a production build.
 */
export function still(): boolean {
  return buildSwitch(process.env.NEXT_PUBLIC_STILL) && (typeof window === "undefined" || window.__atmosphere !== "on");
}
