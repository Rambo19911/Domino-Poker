"use client";

/** The button that gives something on to others, with the sign for it before its word. */
export function ShareButton({ label, className, onPress }: { readonly label: string; readonly className: string; readonly onPress: () => void }) {
  return (
    <button className={`shareButton ${className}`} type="button" onClick={onPress}>
      <ShareSign />
      {label}
    </button>
  );
}

export const ShareSign = () => (
  <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 15V3.5" />
    <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
    <path d="M5 12.5v8h14v-8" />
  </svg>
);
