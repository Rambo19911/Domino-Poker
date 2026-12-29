/** What the presentation of Teams shows: a film, and its last picture by itself, for where films do not play. */
const filmOf = (name: string) => ({ film: `/assets/teams/film/${name}.avif`, poster: `/assets/teams/film/${name}-poster.webp` }) as const;

/** By what each tells of. */
export const FILMS = { crest: filmOf("V01-crest"), bank: filmOf("V02-safe"), crystal: filmOf("V03-crystal") } as const;
