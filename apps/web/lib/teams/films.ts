import { RING } from "./bonuses";

/** What the presentation of Teams shows: a film, and its last picture by itself, for where films do not play. */
const filmOf = (name: string) => ({ film: `/assets/teams/film/${name}.avif`, poster: `/assets/teams/film/${name}-poster.webp` }) as const;

/**
 * By what each tells of. What the crystal opens is told by the film a member sees of Crystal Slam. It is longer than a scene,
 * and its picture is one out of the middle, with all its crystals: it stands there where nothing moves.
 */
export const FILMS = { crest: filmOf("V01-crest"), bank: filmOf("V02-safe"), crystal: filmOf("V03-crystal"), bonuses: RING.find(({ bonus }) => bonus.kind === "slam_fx")!.film, rank: filmOf("V04-podium") } as const;
