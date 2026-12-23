/** The small robot that stands for a bot wherever players are listed; `atTable`: in its seat's empty circle, above the name. */
export function BotMark({ atTable = false }: { readonly atTable?: boolean }) {
  return (
    <span className={atTable ? "cupSeatBot atTable" : "cupSeatBot"} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        <rect x="5" y="8" width="14" height="11" rx="3" />
        <rect x="11" y="3" width="2" height="5" />
        <circle cx="9.5" cy="13" r="1.6" fill="var(--cup-layer)" />
        <circle cx="14.5" cy="13" r="1.6" fill="var(--cup-layer)" />
      </svg>
    </span>
  );
}
