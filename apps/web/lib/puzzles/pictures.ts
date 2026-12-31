import { STAGES, type Stage } from "./layout";

export type PictureName = Stage["picture"] | "column";

export const pictureOf = (name: PictureName): string => `/assets/puzzles/${name}.avif`;
/** Where in the picture its lacquer is: that takes the colour of the look. */
export const lacquerOf = (name: PictureName): string => `/assets/puzzles/${name}-lacquer.avif`;

/** All that the stage is drawn with. Both stages: a phone that is turned has the other one. */
export const PUZZLE_PICTURES: readonly string[] = [STAGES.wide.picture, STAGES.tall.picture, "column" as const].flatMap((name) => [pictureOf(name), lacquerOf(name)]);
