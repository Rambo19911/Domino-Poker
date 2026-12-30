/**
 * A public page that is a document of sections (a game's rules): its table of
 * contents, the sections under their headings, tables and a list of facts. Server
 * components without a client directive, like the shell around them.
 *
 * The document is data the page is given: what a rule says is written where
 * the game says it, never here.
 */

/** A label and what it says. */
export type PublicFactPair = readonly [label: string, value: string];

export type PublicBlock =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] }
  | { readonly kind: "terms"; readonly terms: readonly PublicFactPair[] }
  | PublicTable;

/** Numbers side by side. The first cell of each row is its head. */
interface PublicTable {
  readonly kind: "table";
  readonly heads: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface PublicSection {
  /** The section's anchor: the table of contents links to it. */
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly PublicBlock[];
}

/** Label and value pairs: a `<dl>` is what they are. */
export function PublicFacts({ facts }: { readonly facts: readonly PublicFactPair[] }) {
  return (
    <dl className="publicFacts">
      {facts.map(([label, value]) => (
        <div className="publicFact" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The links to the sections, under the word the page's language has for "Contents". */
export function PublicToc({ label, sections }: { readonly label: string; readonly sections: readonly PublicSection[] }) {
  return (
    <nav className="publicToc" aria-label={label}>
      <h2>{label}</h2>
      <ol>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>{section.title}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PublicSections({ sections }: { readonly sections: readonly PublicSection[] }) {
  return (
    <>
      {sections.map((section) => (
        <section className="publicSection publicSubSection" id={section.id} key={section.id}>
          <h2>{section.title}</h2>
          {section.blocks.map((block, index) => (
            <Block key={index} block={block} title={section.title} />
          ))}
        </section>
      ))}
    </>
  );
}

/** `title`: of the section it stands in. */
function Block({ block, title }: { readonly block: PublicBlock; readonly title: string }) {
  if (block.kind === "text") return <p>{block.text}</p>;
  if (block.kind === "table") return <Table {...block} label={title} />;
  if (block.kind === "terms") return <PublicFacts facts={block.terms} />;
  return (
    <ul>
      {block.items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function Table({ heads, rows, label }: Pick<PublicTable, "heads" | "rows"> & { readonly label: string }) {
  return (
    <table className="publicTable" aria-label={label}>
      <thead>
        <tr>
          {heads.map((head) => (
            <th key={head} scope="col">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([head, ...cells]) => (
          <tr key={head}>
            <th scope="row">{head}</th>
            {cells.map((cell, nth) => (
              <td key={heads[nth + 1]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
