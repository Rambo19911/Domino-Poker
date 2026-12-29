import { canFly, drawStill, fly, seenAt, type Flying, type Point } from "./coinFlight";

/** So many times as large as it stands beside a name it is in the middle of its way. */
const LARGE = 2.6;
const LASTS_MS = 700;
const STEPS = 28;

/** Where the crown stands on the page already, and between whose names it goes. */
export interface CrownPlaces {
  readonly crown: HTMLImageElement | null;
  readonly newName: Element | null;
  readonly oldName: Element | null;
}

/**
 * The crown leaves the old leader's name and settles beside the new one's. `waits`: so long it still stands where it was.
 * It is the one on the page that waits there, and that is not seen while its picture is in the air.
 */
export function crownFlight({ crown, newName, oldName }: CrownPlaces, waits = 0): void {
  const [from, by, to] = [seenAt(oldName), seenAt(newName), seenAt(crown)];
  if (!canFly() || crown === null || from === null || by === null || to === null) return;
  const end = { x: to.left + to.width / 2, y: to.top + to.height / 2 };
  // Beside the old name it stood as it does beside the new one.
  const start = { x: from.right + end.x - by.right, y: from.top + from.height / 2 };
  const whole = waits + LASTS_MS;
  const before = `translate(${start.x - end.x}px, ${start.y - end.y}px)`;
  const stands = crown.animate(
    [
      { transform: before, opacity: 1, offset: 0 },
      { transform: before, opacity: 1, offset: waits / whole },
      { transform: before, opacity: 0, offset: waits / whole },
      { transform: before, opacity: 0, offset: 1 }
    ],
    { duration: whole }
  );
  fly([{ picture: drawStill(crown, to.width * LARGE), frames: crownWay(start, end), starts: 0, lasts: LASTS_MS }], [crown], { waits, meanwhile: [stands] });
}

/** It is lifted off, goes over in a bow beside the names, and is put down. */
function crownWay(from: Point, to: Point): Flying["frames"] {
  const [across, down] = [to.x - from.x, to.y - from.y];
  const aside = 26 + Math.abs(down) * 0.3;
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const time = step / STEPS;
    const way = time * time * (3 - 2 * time);
    const out = Math.sin(Math.PI * way);
    const [x, y] = [from.x + across * way + aside * out, from.y + down * way - 14 * out];
    const large = (1 + (LARGE - 1) * Math.sin(Math.PI * time) ** 0.8) / LARGE;
    return { transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${(16 * Math.sin(2 * Math.PI * way)).toFixed(1)}deg) scale(${large.toFixed(3)})`, opacity: 1 };
  });
}
