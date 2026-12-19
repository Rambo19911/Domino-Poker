/**
 * The chat's speech bubble: the MP lobby's chat button and a cup table's phone
 * chat button. With `dots` it holds three dots (`.chatIconDot`), which the
 * table's button sets moving while lines wait unread. Colour from
 * `currentColor` (see `.iconSvg`).
 */
export function ChatIcon({ dots = false }: { readonly dots?: boolean }) {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5 8.38 8.38 0 0 1 8.5 8.5Z" />
      {dots ? (
        <>
          <circle className="chatIconDot" cx="8.5" cy="11.5" r="1.1" />
          <circle className="chatIconDot" cx="12.5" cy="11.5" r="1.1" />
          <circle className="chatIconDot" cx="16.5" cy="11.5" r="1.1" />
        </>
      ) : null}
    </svg>
  );
}
