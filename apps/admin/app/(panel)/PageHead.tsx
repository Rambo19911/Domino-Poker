import type { ReactNode } from "react";

export function PageHead({ title, children }: { readonly title: string; readonly children?: ReactNode }) {
  return (
    <header className="pageHead">
      <h1>{title}</h1>
      {children === undefined ? null : <p className="muted">{children}</p>}
    </header>
  );
}
