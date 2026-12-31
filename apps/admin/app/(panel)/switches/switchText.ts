import type { GameSwitch, SwitchesView } from "@/lib/api";
import { partName, utc } from "@/lib/format";

import type { DialogPlan } from "../ConfirmDialog";

/** The words of the switches page. */

export const nameOf = ({ key }: GameSwitch): string => partName(key);

/** `isNow`: the server answers. Otherwise it is only what was true when it did. */
export function summaryOf(switches: readonly GameSwitch[], isNow: boolean): string {
  const off = switches.filter(({ on }) => !on).map(nameOf);
  if (off.length === 0) return isNow ? "Everything is on." : "When it last answered, everything was on.";
  return `${isNow ? "Switched off now" : "When it last answered, this was switched off"}: ${off.join(", ")}.`;
}

export const loadText = (load: number | null): string => (load === null ? "not known here" : `${Math.round(load * 100)}%`);

export interface Beside {
  readonly text: string;
  /** Somebody has to do something about it. */
  readonly isHot: boolean;
}

const BESIDE: Readonly<Record<string, (view: SwitchesView) => Beside>> = {
  social: ({ connections }) => ({ text: `Connections: ${connections}`, isHot: false }),
  analyst: ({ queue }) => ({ text: `Queue: ${queue}`, isHot: false }),
  puzzles: ({ puzzleStock }) => stockOf(puzzleStock)
};

/** New puzzles take hours to make, so it is told long before the last day. */
const DAYS_TO_MAKE_NEW_ONES = 60;

function stockOf({ until, daysLeft }: SwitchesView["puzzleStock"]): Beside {
  const text = until === null ? "No puzzles yet" : `New ones until ${until.replace(/^(\d{4})(\d{2})(\d{2})$/u, "$1-$2-$3")}`;
  return { text, isHot: daysLeft <= DAYS_TO_MAKE_NEW_ONES };
}

/** What the server has to do for this part, or has left for it; `null` where nothing is counted. */
export const besideOf = ({ key }: GameSwitch, view: SwitchesView): Beside | null => BESIDE[key]?.(view) ?? null;

const sinceText = ({ lastChange }: GameSwitch): string => (lastChange === null ? "" : ` since ${utc(lastChange.changedAt)} UTC: “${lastChange.reason}”`);

/** What the dialog says before `part` is switched to what it is not now. */
export function planOf(part: GameSwitch): DialogPlan {
  const name = nameOf(part);
  return part.on
    ? {
        title: `Switch off ${name}?`,
        body: [`What players see then: ${part.whenOff}.`, "It is off at once. Nothing is deleted, and it can be switched on again at any time."],
        confirm: "Switch off",
        needsNote: true,
        danger: true
      }
    : {
        title: `Switch on ${name} again?`,
        body: [`It has been off${sinceText(part)}.`, "It is on at once. Pages that are open follow by themselves, the last of them after some minutes."],
        confirm: "Switch on",
        danger: false
      };
}

/** The server takes a reason of 3 to 300 characters. */
const REASON = { min: 3, max: 300 };

/** Why the server would not take this reason. Of an empty one nothing is said: nobody has begun to write. */
export function reasonProblem(reason: string): string | null {
  const { length } = reason.trim();
  if (length > REASON.max) return `The reason is too long: ${length} characters, and ${REASON.max} is the most.`;
  return length > 0 && length < REASON.min ? `The reason needs at least ${REASON.min} characters.` : null;
}

/** What has happened to a switch since the admin saw it as `seen`, whoever did it; `null`: nothing. */
export function usedSince(seen: GameSwitch, { switches }: SwitchesView): string | null {
  const now = switches.find(({ key }) => key === seen.key);
  if (now === undefined || now.lastChange?.changedAt === seen.lastChange?.changedAt) return null;
  return `${nameOf(now)} was switched after this window was opened. It has been ${now.on ? "on" : "off"}${sinceText(now)}. Go back to see it as it is now.`;
}
