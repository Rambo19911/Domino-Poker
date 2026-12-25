import { PublicFigure } from "../../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { PublicSections, PublicToc } from "../../../../components/public/PublicSections";
import { fivesPageTexts } from "../../../../lib/fives/pageTexts";
import { fivesRulesPage } from "../../../../lib/fives/rulesPage";
import { publicMetadataOf, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";

// All Fives' public rules page, in every language of the game. The rules are not written
// here: `fivesRulesPage` gives the rules window's own sections.
//
// In a build without All Fives (`NEXT_PUBLIC_CLASSIC_FIVES` not "on", or Classic Domino
// off) the registry has no document of this page: every address is a 404.

export function generateStaticParams() {
  return publicStaticParams("fivesRules");
}

export const generateMetadata = publicMetadataOf("fivesRules");

export default async function AllFivesRulesPage({ params }: { readonly params: Promise<{ locale: string }> }) {
  const doc = await resolvePublicDocument(params, "fivesRules");
  const page = fivesRulesPage(doc.locale);

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>
      <PublicToc label={fivesPageTexts(doc.locale)("contents")} sections={page.sections} />
      <PublicFigure image={page.table} />
      <PublicSections sections={page.sections} />
    </PublicPageShell>
  );
}
