import Link from "next/link";
import type { Ref } from "react";

import { SECTION_GROUPS, sectionOf } from "@/lib/sections";

export function Menu({
  ref,
  pathname,
  isInert,
  onPick,
  onSignOut
}: {
  readonly ref?: Ref<HTMLElement>;
  readonly pathname: string;
  readonly isInert: boolean;
  /** Also when the section picked is the one that is open. */
  readonly onPick: () => void;
  readonly onSignOut: () => void;
}) {
  const current = sectionOf(pathname);
  return (
    <nav id="menu" className="menu" ref={ref} aria-label="Sections" inert={isInert}>
      <p className="menuTitle">Domino Poker</p>
      {SECTION_GROUPS.map(({ name, sections }) => (
        <div key={name ?? "first"}>
          {name === null ? null : <p className="menuGroup">{name}</p>}
          <ul>
            {sections.map((section) => (
              <li key={section.href}>
                <Link href={section.href} aria-current={section === current ? "page" : undefined} onClick={onPick}>
                  {section.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <button type="button" className="menuOut" onClick={onSignOut}>
        Sign out
      </button>
    </nav>
  );
}
