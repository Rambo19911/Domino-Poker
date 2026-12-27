import { byWorth, type WaitingReward } from "./waiting";

/** A box in the lobby. It is the same one from when it comes until it is gone, whatever is dealt into it meanwhile. */
export interface Box {
  readonly nth: number;
  readonly reward: WaitingReward;
  /**
   * `pressed`: its reward is asked for, and it opens when it is its turn. `leaving`: its coins fly, and its place is free.
   * `gone`: nobody sees it, and it is kept only until the server no longer names its reward.
   */
  readonly is: "standing" | "pressed" | "leaving" | "gone";
  /** What the server paid for it; nothing, when it was taken elsewhere. Null as long as there is no answer. */
  readonly paid: number | null;
  /** So many of these coins have come into the purse. */
  readonly home: number;
  /** Where the row stood when it was pressed: beside the purse, and not among the buttons. */
  readonly onPhone: boolean;
}

/** All the boxes, the nearest to the buttons first, and what the server says waits. */
export interface Row {
  readonly boxes: readonly Box[];
  readonly waiting: readonly WaitingReward[];
  /** The number of the next box. */
  readonly next: number;
}

export const EMPTY_ROW: Row = { boxes: [], waiting: [], next: 1 };

/** Whoever they were for has logged out. The numbers go on: a press that still waits for its turn must not find a box of whoever comes next. */
export const emptied = ({ next }: Row): Row => ({ ...EMPTY_ROW, next });

export const isAtWork = ({ is }: Box): boolean => is === "pressed" || is === "leaving";
const hasPlace = ({ is }: Box): boolean => is === "standing" || is === "pressed";

const withBox = (row: Row, nth: number, change: (box: Box) => Box): Row => ({ ...row, boxes: row.boxes.map((box) => (box.nth === nth ? change(box) : box)) });

/** The server has said what waits: a new reward gets a box, and a box whose reward is no longer there goes, unless it is just being opened. */
export function filled({ boxes, next }: Row, waiting: readonly WaitingReward[]): Row {
  const stay = boxes.filter((box) => isAtWork(box) || waiting.some(({ id }) => id === box.reward.id));
  const fresh = waiting.filter(({ id }) => !stay.some(({ reward }) => reward.id === id)).map((reward, more): Box => ({ nth: next + more, reward, is: "standing", paid: null, home: 0, onPhone: false }));
  return { boxes: [...stay, ...fresh].sort((one, other) => byWorth(one.reward, other.reward)), waiting, next: next + fresh.length };
}

export const pressed = (row: Row, nth: number, onPhone: boolean): Row => withBox(row, nth, (box) => ({ ...box, is: "pressed", onPhone }));

/** Its reward is claimed now. Of those that are paid in an order it gets the first, and that one's box gets what was in it. */
export function dealt(row: Row, nth: number): Row {
  const mine = row.boxes.find((box) => box.nth === nth);
  if (mine?.reward.turn === undefined) return row;
  const first = row.boxes.filter(({ reward, paid }) => reward.turn !== undefined && paid === null).reduce((one, other) => (other.reward.turn! < one.reward.turn! ? other : one), mine);
  return withBox(withBox(row, first.nth, (box) => ({ ...box, reward: mine.reward })), nth, (box) => ({ ...box, reward: first.reward }));
}

/** The server has paid so much for it. When nobody sees it open any more, it is gone with that. */
export const paid = (row: Row, nth: number, coins: number): Row => withBox(row, nth, (box) => ({ ...box, paid: coins, is: isAtWork(box) ? box.is : "gone" }));

export const arrived = (row: Row, nth: number, home: number): Row => withBox(row, nth, (box) => ({ ...box, home }));

export const leaves = (row: Row, nth: number): Row => withBox(row, nth, (box) => ({ ...box, is: "leaving" }));

/** It is gone, or it stands shut in its place again, for nothing came. */
export function over(row: Row, nth: number): Row {
  const next = withBox(row, nth, (box) => (box.paid === null ? { ...box, is: "standing" } : { ...box, is: "gone" }));
  return filled(next, row.waiting);
}

/** The lobby was left, or is built anew: no coins fly any more. */
export const left = (row: Row): Row => row.boxes.filter(isAtWork).reduce((now, { nth }) => over(now, nth), row);

/** What is paid and has not come into the purse yet. */
export const onTheWay = ({ boxes }: Row): number => boxes.filter(isAtWork).reduce((sum, { paid, home }) => sum + (paid ?? 0) - home, 0);

/** So many stand side by side at most: a phone has room for no more beside its purse. */
const MOST = { computer: 8, phone: 2 };

/** How many places there are in a room so many pixels wide. One there always is. */
export function placesIn(room: number, place: number, onPhone: boolean): number {
  const fit = place > 0 ? Math.floor(room / place) : 1;
  return Math.max(1, Math.min(fit, onPhone ? MOST.phone : MOST.computer));
}

/** A box that is on the page. */
export interface Seat {
  readonly box: Box;
  /** From 0. One that is leaving is still drawn at its place, and the next one has it already. */
  readonly place: number;
  /** How many more wait for whom there is no place: the last one says it. */
  readonly more: number;
}

/** Who stands where. Whoever has been pressed stays, also when there is less room than there was. */
export function seatsOf({ boxes }: Row, places: number): readonly Seat[] {
  const inRow = boxes.filter(hasPlace);
  const shown = inRow.filter(({ is }, place) => place < places || is === "pressed");
  return boxes.flatMap((box, at) => {
    if (box.is !== "leaving" && !shown.includes(box)) return [];
    const place = boxes.slice(0, at).filter((before) => shown.includes(before)).length;
    return [{ box, place, more: box === shown.at(-1) ? inRow.length - shown.length : 0 }];
  });
}
