import type { Metadata } from "next";

import { PublicPageShell } from "../../../../components/public/PublicPageShell";
import { PublicFacts, PublicSections, PublicToc } from "../../../../components/public/PublicSections";
import { cupPageTexts } from "../../../../lib/cup/pageTexts";
import { cupRulesPage } from "../../../../lib/cup/rulesPage";
import { publicPageMetadata, publicStaticParams, resolvePublicDocument } from "../../../../lib/publicPage";

// The public page about the Weekly Cup, in every language of the game. Its rules are
// NOT written here: `cupRulesPage` gives the arena's own rules (without the sentences
// that point at the arena's screens), with their numbers from `CUP_CONFIG`. Here is
// only the order of the page's parts.
//
// In a build without the cup (`NEXT_PUBLIC_CUP_MODE` not "on") the registry has no
// document of this page: no address is prerendered, and every address is a 404.
//
// The page is static, so it names no date: the day, the hour and the zone of the
// weekly start are all it can keep true (the clock is read once, when the page is
// built, for the name the cup's zone has today). For the same reason it carries no `Event`
// structured data: an event needs the date of a start, and a page built once would
// name a start that has passed.

export function generateStaticParams() {
  return publicStaticParams("weeklyCup");
}

export async function generateMetadata({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return publicPageMetadata(await resolvePublicDocument(params, "weeklyCup"));
}

export default async function WeeklyCupPage({
  params
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const doc = await resolvePublicDocument(params, "weeklyCup");
  const page = cupRulesPage(doc.locale, Date.now());

  return (
    <PublicPageShell doc={doc}>
      <p className="publicLead">{page.lead}</p>
      <PublicFacts facts={page.facts} />
      <PublicToc label={cupPageTexts(doc.locale)("contents")} sections={page.sections} />
      <PublicSections sections={page.sections} />
    </PublicPageShell>
  );
}
