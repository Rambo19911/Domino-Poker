import type { Sheet } from "./crumple";

/** The words of a text in lines no wider than the page, its own line breaks kept. */
export function wrapLines(text: string, width: number, measure: (words: string) => number): readonly string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(" ")) {
      const longer = line === "" ? word : `${line} ${word}`;
      if (line !== "" && measure(longer) > width) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    return [...lines, line];
  });
}

/** Paints a letter as it stands on the page: its paper, its lines, its fields' words and its stamp. */
export function letterPicture(letter: HTMLElement, sheet: Sheet, density: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(sheet.width * density);
  canvas.height = Math.ceil(sheet.height * density);
  const pen = canvas.getContext("2d");
  if (pen === null) return canvas;
  // The dialog may be drawn smaller than it is: the picture is made in the letter's own pixels.
  const scale = sheet.width / letter.offsetWidth;
  pen.scale(density * scale, density * scale);
  pen.fillStyle = getComputedStyle(letter).backgroundColor;
  pen.fillRect(0, 0, letter.offsetWidth, letter.offsetHeight);
  const placeOf = (element: Element): Sheet => {
    const box = element.getBoundingClientRect();
    return { left: (box.left - sheet.left) / scale, top: (box.top - sheet.top) / scale, width: box.width / scale, height: box.height / scale };
  };
  for (const image of letter.querySelectorAll("img")) {
    const at = placeOf(image);
    pen.fillStyle = getComputedStyle(image).backgroundColor;
    pen.fillRect(at.left, at.top, at.width, at.height);
    if (image.complete && image.naturalWidth > 0) pen.drawImage(image, at.left, at.top, at.width, at.height);
  }
  for (const label of letter.querySelectorAll("label > span")) writeLines(pen, label, placeOf(label), [label.textContent ?? ""], 0);
  for (const field of letter.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) writeField(pen, field, placeOf(field));
  return canvas;
}

function writeField(pen: CanvasRenderingContext2D, field: HTMLInputElement | HTMLTextAreaElement, at: Sheet): void {
  const style = getComputedStyle(field);
  const line = Number.parseFloat(style.lineHeight) || at.height;
  pen.fillStyle = "rgb(60 44 20 / 0.16)";
  for (let y = at.top + line; y <= at.top + at.height + 0.5; y += line) pen.fillRect(at.left, y - 1, at.width, 1);
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  writeLines(pen, field, at, wrapLines(field.value, field.clientWidth, (words) => pen.measureText(words).width), field.scrollTop);
}

function writeLines(pen: CanvasRenderingContext2D, element: Element, at: Sheet, lines: readonly string[], scrolled: number): void {
  const style = getComputedStyle(element);
  const height = Number.parseFloat(style.lineHeight) || at.height;
  pen.save();
  pen.beginPath();
  pen.rect(at.left, at.top, at.width, at.height);
  pen.clip();
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  pen.fillStyle = style.color;
  pen.textBaseline = "middle";
  lines.forEach((words, index) => pen.fillText(words, at.left, at.top - scrolled + height * (index + 0.5)));
  pen.restore();
}
