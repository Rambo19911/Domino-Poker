import type { Metadata } from "next";

import { PublicFigure } from "../../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { PublicSections, PublicToc } from "../../../../components/public/PublicSections";
import { classicPageTexts } from "../../../../lib/classic/pageTexts";
import { classicRulesPage } from "../../../../lib/classic/rulesPage";
import { publicPageMetadata, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";

// Classic Domino's public rules page (J24), in every language of the game. The rules
// are NOT written here: `classicRulesPage` gives the rules dialog's own sections, with
// their numbers from `CLASSIC_CONFIG`. Here is only the order of the page's parts.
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

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>
      <PublicToc label={classicPageTexts(doc.locale)("contents")} sections={page.sections} />
      <PublicFigure image={page.table} />
      <PublicSections sections={page.sections} />
    </PublicPageShell>
  );
}
