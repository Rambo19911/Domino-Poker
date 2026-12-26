import type { ReactNode } from "react";

import { AdminShell } from "./AdminShell";

export default function PanelLayout({ children }: { readonly children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
