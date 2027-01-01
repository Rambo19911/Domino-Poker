import type { ReactNode } from "react";

/** A part of the list under a heading of its own. */
export function ListPart({ title, className, children }: { readonly title: string; readonly className?: string; readonly children: ReactNode }) {
  return (
    <section className={className} aria-label={title}>
      <div className="friendsCount">
        <h3>{title}</h3>
      </div>
      {children}
    </section>
  );
}
