/** A letter as it is read (an emoji made of several characters is one), and the how-manieth of its line it is: they come one after another. */
export interface Letter {
  readonly sign: string;
  readonly nth: number;
}

const signsOf = (text: string): readonly string[] =>
  typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), ({ segment }) => segment) : [...text];

/** The words of a line, letter by letter; a line breaks only between them. */
export function wordsOf(text: string): readonly (readonly Letter[])[] {
  let nth = 0;
  return text.split(" ").map((word) => {
    const letters = signsOf(word).map((sign) => ({ sign, nth: nth++ }));
    // The space after it takes its turn too.
    nth++;
    return letters;
  });
}
