import { PublicFigure } from "../../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { PublicSections, PublicToc } from "../../../../components/public/PublicSections";
import { publicMetadataOf, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";
import { pyramidPageTexts } from "../../../../lib/pyramid/pageTexts";
import { pyramidRulesPage } from "../../../../lib/pyramid/rulesPage";

// The public page about the Daily Pyramid, in every language of the game and in every
// build. The rules are NOT written here: `pyramidRulesPage` gives the sections of the
// game's own rules window. Here is only the order of the page's parts.

export function generateStaticParams() {
  return publicStaticParams("dailyPyramid");
}

export const generateMetadata = publicMetadataOf("dailyPyramid");

export default async function DailyPyramidPage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const doc = await resolvePublicDocument(params, "dailyPyramid");
  const page = pyramidRulesPage(doc.locale);

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>
      <PublicToc label={pyramidPageTexts(doc.locale)("contents")} sections={page.sections} />
      <PublicFigure image={page.table} />
      <PublicSections sections={page.sections} />
    </PublicPageShell>
  );
}
