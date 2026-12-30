import { moment, type Moment } from "./moment";
import { box, boxAt, eyePiece, type Point } from "./pieces";

/** So long the light is on its way: the tile is asked for as it comes to it. */
export const COMET_MS = 130;

/** A light leaves the button for the tile that was pressed; both are places on the stage. */
export function cometGoes(stage: HTMLElement, from: Point, to: Point): Moment {
  const [x, y] = [to[0] - from[0], to[1] - from[1]];
  const turn = `rotate(${(Math.atan2(y, x) * 180) / Math.PI}deg)`;
  const on = (part: number, long: number): string => `translate(${x * part}px, ${y * part}px) ${turn} scaleX(${long})`;
  const light = box("eyeComet", eyePiece("comet"));
  const scene = boxAt(from, "eyeScene", light);
  return moment(
    (timed) => {
      stage.append(scene);
      timed(light, [
        { at: 0, transform: on(0, 0.3), opacity: 0, easing: "ease-in" },
        { at: 0.32 * COMET_MS, transform: on(0.15, 1.2), opacity: 1 },
        { at: 0.78 * COMET_MS, transform: on(0.85, 1.5), opacity: 1, easing: "ease-out" },
        { at: COMET_MS, transform: on(1, 0.2), opacity: 0 }
      ]);
    },
    () => scene.remove()
  );
}
