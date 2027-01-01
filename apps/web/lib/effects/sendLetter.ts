import { LOGO_SRC } from "../site";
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

/** Words that were sent, written on the paper of the contact form (settings.css): it lies over the middle of `place` and flies off from there. */
export async function sendWords(words: string, place: HTMLElement): Promise<void> {
  if (!effectsAllowed()) return;
  const stamp = Object.assign(new Image(44, 44), { className: "contactStamp", alt: "", src: LOGO_SRC });
  const text = Object.assign(document.createElement("textarea"), { value: words, tabIndex: -1 });
  const field = Object.assign(document.createElement("label"), { className: "contactField" });
  const sheet = Object.assign(document.createElement("div"), { className: "contactLetter writtenLetter", ariaHidden: "true" });
  field.append(text);
  sheet.append(stamp, field);
  await stamp.decode().catch(() => undefined);
  // The window may be closed by now.
  if (!place.isConnected) return;
  // Only its picture is ever seen: the sheet goes before anything is drawn.
  const { left, top, width, height } = place.getBoundingClientRect();
  Object.assign(sheet.style, { left: `${left + width / 2}px`, top: `${top + height / 2}px`, maxWidth: `${width - 32}px` });
  document.body.append(sheet);
  text.style.height = `${text.scrollHeight}px`;
  sendLetter(sheet);
  sheet.remove();
}
