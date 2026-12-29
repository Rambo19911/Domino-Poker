import { PublicFigure } from "../../../../components/public/PublicFigure";
import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { PublicScenes } from "../../../../components/public/PublicScenes";
import { PublicSections, PublicToc } from "../../../../components/public/PublicSections";
import { publicMetadataOf, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";
import { teamsPageTexts } from "../../../../lib/teams/pageTexts";
import { teamsPage } from "../../../../lib/teams/rulesPage";

// The public page about Teams, in every language of the game and in every build. Its
// scenes and its rules are NOT written here: `teamsPage` gives the words of the game's own
// presentation and of its rules window. Here is only the order of the page's parts.
//
// An admin can switch Teams off while the game runs. The page is static and stays; the
// link on it then opens the screen that says so.

export function generateStaticParams() {
  return publicStaticParams("teams");
}

export const generateMetadata = publicMetadataOf("teams");

export default async function TeamsPage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const doc = await resolvePublicDocument(params, "teams");
  const page = teamsPage(doc.locale);

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>
      <PublicScenes scenes={page.scenes} />
      <p className="publicNote">{page.coins}</p>
      <PublicToc label={teamsPageTexts(doc.locale)("contents")} sections={page.sections} />
      <PublicFigure image={page.hall} />
      <PublicSections sections={page.sections} />
    </PublicPageShell>
  );
}
