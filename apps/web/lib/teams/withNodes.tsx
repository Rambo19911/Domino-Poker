import type { ReactNode } from "react";

/** One hole of a text, with the signs that touch it; in French the last one stands after a space. */
const HOLE = /([^\s{}]*)\{(\w+)\}([^\s{}]*(?:\s[?!:;])?)/u;

/**
 * A text with more than letters in its holes, as a name in bold or a sum in gold. `text`: from `t`, which leaves a hole as it
 * is when it is given nothing for it. The signs that touch a hole stay in one line with it: no row begins with a comma.
 */
export function withNodes(text: string, nodes: Readonly<Record<string, ReactNode>>): ReactNode {
  const found = HOLE.exec(text);
  if (found === null) return text;
  const [whole, before, name, after] = found as unknown as readonly [string, string, string, string];
  return (
    <>
      {text.slice(0, found.index)}
      <span className="tmWhole">
        {before}
        {nodes[name]}
        {after}
      </span>
      {withNodes(text.slice(found.index + whole.length), nodes)}
    </>
  );
}
