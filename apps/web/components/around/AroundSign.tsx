/** A sign for each thing the others can be at, so that no part of the bar is told by its shade alone. */
const SIGNS = {
  play: <path d="M3.5 1.8v8.4L10.5 6z" />,
  done: <path d="m1.8 6.4 2.9 2.9 5.5-6.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  wait: <path d="M2.5 1h7v1.6L7 6l2.5 3.4V11h-7V9.4L5 6 2.5 2.6z" />,
  ahead: <circle cx="6" cy="6" r="3.9" fill="none" stroke="currentColor" strokeWidth="1.8" />
} as const;
export type SignName = keyof typeof SIGNS;

/** The three shades of the panel (around.css): the look's own colour, less of it, and the empty ground of a bar. */
export type Shade = "full" | "half" | "empty";

export function AroundSign({ name, shade }: { readonly name: SignName; readonly shade: Shade }) {
  return (
    <svg className="aroundSign" data-shade={shade} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      {SIGNS[name]}
    </svg>
  );
}
