export interface Section {
  readonly href: string;
  readonly label: string;
}

export interface SectionGroup {
  /** `null`: the first page, which stands alone. */
  readonly name: string | null;
  readonly sections: readonly Section[];
}

/** The panel's menu, the same on every page. */
export const SECTION_GROUPS: readonly SectionGroup[] = [
  { name: null, sections: [{ href: "/overview", label: "Overview" }] },
  {
    name: "Statistics",
    sections: [
      { href: "/visits", label: "Visits" },
      { href: "/accounts", label: "Accounts" },
      { href: "/coins", label: "Coins" }
    ]
  },
  {
    name: "People",
    sections: [
      { href: "/players", label: "Players" },
      { href: "/teams", label: "Teams" },
      { href: "/reports", label: "Reports" },
      { href: "/bans", label: "Bans" },
      { href: "/moderation", label: "Chat" }
    ]
  },
  {
    name: "Game",
    sections: [
      { href: "/cup", label: "Challenge" },
      { href: "/update", label: "Updates" },
      { href: "/switches", label: "Switches" }
    ]
  },
  { name: "Admin", sections: [{ href: "/audit", label: "Audit" }] }
];

/** The section a page belongs to: a player's page to the players. */
export function sectionOf(pathname: string): Section | null {
  const isIn = ({ href }: Section): boolean => pathname === href || pathname.startsWith(`${href}/`);
  return SECTION_GROUPS.flatMap(({ sections }) => sections).find(isIn) ?? null;
}
