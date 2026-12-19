/** The small robot that stands for a bot's seat wherever the cup lists one. */
export function BotMark() {
  return (
    <span className="cupSeatBot" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        <rect x="5" y="8" width="14" height="11" rx="3" />
        <rect x="11" y="3" width="2" height="5" />
        <circle cx="9.5" cy="13" r="1.6" fill="var(--cup-layer)" />
        <circle cx="14.5" cy="13" r="1.6" fill="var(--cup-layer)" />
      </svg>
    </span>
  );
}
