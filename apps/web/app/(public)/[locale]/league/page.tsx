import { PublicFigure } from "../../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { PublicSections, PublicToc } from "../../../../components/public/PublicSections";
import { leaguePageTexts } from "../../../../lib/league/pageTexts";
import { leaguePage } from "../../../../lib/league/rulesPage";
import { publicMetadataOf, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";

// The public page about the weekly league, in every language of the game and in every
// build. Its rules are NOT written here: `leaguePage` gives the sections of the league's
// own rules window. Here is only the order of the page's parts.
//
// An admin can switch the league off while the game runs. The page is static and stays;
// the window its link opens then says that there are no new games for now.

export function generateStaticParams() {
  return publicStaticParams("league");
}

export const generateMetadata = publicMetadataOf("league");

export default async function LeaguePage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const doc = await resolvePublicDocument(params, "league");
  const page = leaguePage(doc.locale);

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>
      <p>{page.account}</p>
      <p className="publicNote">{page.coins}</p>
      <PublicToc label={leaguePageTexts(doc.locale)("contents")} sections={page.sections} />
      <PublicFigure image={page.window} />
      <PublicSections sections={page.sections} />
    </PublicPageShell>
  );
}
