import { LOGO_SRC } from "../lib/site";

/**
 * The lobby's wheel, small, in the corner of a layer that grew out of it: the way
 * back to the lobby (the cup's layer, Classic Domino's rooms). Its look is the
 * cup's `.cupDock`; the layer sets where it sits.
 */
export function WheelDock({ label, caption, onClick }: { readonly label: string; readonly caption: string; readonly onClick: () => void }) {
  return (
    <button className="cupDock" type="button" aria-label={label} onClick={onClick}>
      <span className="cupDockWheel" aria-hidden="true">
        <svg viewBox="0 0 500 500">
          <path className="modeWheelArc top" d="M 6 235 A 245 245 0 0 1 494 235 L 394 235 A 145 145 0 0 0 106 235 Z" />
          <path className="modeWheelArc bottom" d="M 494 265 A 245 245 0 0 1 6 265 L 106 265 A 145 145 0 0 0 394 265 Z" />
        </svg>
        <img src={LOGO_SRC} alt="" draggable={false} />
      </span>
      <span className="cupDockCaption" aria-hidden="true">
        {caption}
      </span>
    </button>
  );
}
