import { letterPicture } from "./letterPicture";
import { effectsAllowed } from "./motion";

/** A letter that was sent: its picture folds up and flies off over the top of the window. */
export function sendLetter(letter: HTMLElement): void {
  if (!effectsAllowed() || typeof letter.animate !== "function") return;
  const { left, top, width, height } = letter.getBoundingClientRect();
  const picture = letterPicture(letter, { left, top, width, height }, Math.min(window.devicePixelRatio || 1, 2));
  picture.className = "sentLetter";
  picture.setAttribute("aria-hidden", "true");
  Object.assign(picture.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  document.body.append(picture);
  picture
    .animate(
      [
        { transform: "none", opacity: 1, easing: "cubic-bezier(0.3, 0, 0.2, 1)" },
        { transform: "translateY(8px) scale(0.52, 0.34)", opacity: 1, offset: 0.4, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
        { transform: `translate(${width * 0.22}px, ${-(top + height)}px) scale(0.3, 0.2) rotate(9deg)`, opacity: 0.9 }
      ],
      { duration: 900, fill: "forwards" }
    )
    .finished.finally(() => picture.remove())
    .catch(() => undefined);
}
