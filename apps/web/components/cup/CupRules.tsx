"use client";

import type { CupRuleSection } from "../../lib/cup/rulesDoc";

/** The rules, as the document `cupRules` builds. */
export function CupRules({ sections }: { readonly sections: readonly CupRuleSection[] }) {
  return (
    <div className="cupRules">
      {sections.map((section) => (
        <section key={section.id}>
          <h3>{section.title}</h3>
          {section.blocks.map((block, index) => {
            if (block.kind === "text") {
              return <p key={index}>{block.text}</p>;
            }
            if (block.kind === "list") {
              return (
                <ul key={index}>
                  {block.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              );
            }
            return (
              <dl key={index}>
                {block.terms.map(([term, meaning]) => (
                  <div key={term}>
                    <dt>{term}</dt>
                    <dd>{meaning}</dd>
                  </div>
                ))}
              </dl>
            );
          })}
        </section>
      ))}
    </div>
  );
}
