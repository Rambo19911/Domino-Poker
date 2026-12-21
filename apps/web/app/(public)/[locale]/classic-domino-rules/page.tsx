import type { Metadata } from "next";

import { PublicFigure } from "../../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { classicPageTexts } from "../../../../lib/classic/pageTexts";
import type { ClassicRuleBlock } from "../../../../lib/classic/rulesDoc";
import { classicRulesPage } from "../../../../lib/classic/rulesPage";
import { publicPageMetadata, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";

// Classic Domino's public rules page (J24), in every language of the game. The rules
// are NOT written here: `classicRulesPage` gives the rules dialog's own sections, with
// their numbers from `CLASSIC_CONFIG`. Here is only the layout and the anchors.
//
// In a build without Classic (`NEXT_PUBLIC_CLASSIC_MODE` not "on") the registry has no
// document of this page: no address is prerendered, and every address is a 404.

export function generateStaticParams() {
  return publicStaticParams("classicRules");
}

export async function generateMetadata({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return publicPageMetadata(await resolvePublicDocument(params, "classicRules"));
}

export default async function ClassicRulesPage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const doc = await resolvePublicDocument(params, "classicRules");
  const page = classicRulesPage(doc.locale);
  const contents = classicPageTexts(doc.locale)("contents");

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>

      <nav className="publicToc" aria-label={contents}>
        <h2>{contents}</h2>
        <ol>
          {page.sections.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`}>{section.title}</a>
            </li>
          ))}
        </ol>
      </nav>

      <PublicFigure image={page.table} />

      {page.sections.map((section) => (
        <section className="publicSection publicSubSection" id={section.id} key={section.id}>
          <h2>{section.title}</h2>
          {section.blocks.map((block, index) => (
            <RuleBlock key={index} block={block} />
          ))}
        </section>
      ))}
    </PublicPageShell>
  );
}

function RuleBlock({ block }: { readonly block: ClassicRuleBlock }) {
  if (block.kind === "text") return <p>{block.text}</p>;
  return (
    <ul>
      {block.items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
