import type { SeasonId } from "@domino-poker/shared";
import type { ReactNode } from "react";

/** One arm of the snowflake, one petal, one ray: the rest of a glyph is the same, turned. */
const turned = (times: number, part: ReactNode): ReactNode =>
  Array.from({ length: times }, (_, at) => <g key={at} transform={`rotate(${(360 / times) * at} 12 12)`}>{part}</g>);

const GLYPHS: Readonly<Record<SeasonId, ReactNode>> = {
  winter: <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">{turned(6, <path d="M12 12V2.5M9.2 4.4 12 7l2.8-2.6" />)}</g>,
  spring: (
    <>
      {turned(5, <path d="M12 11.5C8 9 8.4 3.6 10.6 2.4L12 4l1.4-1.6C15.6 3.6 16 9 12 11.5Z" />)}
      <circle cx="12" cy="12" r="1.9" className="seasonGlyphHeart" />
    </>
  ),
  summer: (
    <>
      <circle cx="12" cy="12" r="4.6" />
      {turned(8, <path d="m12 1.5 1.5 4.3h-3Z" />)}
    </>
  ),
  autumn: <path d="M12 1.5c1.1 1.2 2 2.3 2.2 3.7 1.3-.6 2.5-.5 3.6.1-.2 1.5-.8 2.6-1.9 3.5 1.5.1 2.7.8 3.6 2-.9 1.4-2.1 2.2-3.7 2.5 1.1.7 1.7 1.7 1.9 3-1.8.7-3.4.5-4.9-.5V22.5h-1.6v-6.7c-1.5 1-3.1 1.2-4.9.5.2-1.3.8-2.3 1.9-3-1.6-.3-2.8-1.1-3.7-2.5.9-1.2 2.1-1.9 3.6-2-1.1-.9-1.7-2-1.9-3.5 1.1-.6 2.3-.7 3.6-.1C10 3.8 10.9 2.7 12 1.5Z" />
};

/** The mark of a season: on its goods, and small in what drifts through its scene. */
export function SeasonGlyph({ season }: { readonly season: SeasonId }) {
  return (
    <svg className="seasonGlyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {GLYPHS[season]}
    </svg>
  );
}
