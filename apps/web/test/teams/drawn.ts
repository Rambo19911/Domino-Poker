import { render } from "@testing-library/react";
import type { ReactElement } from "react";

/** What of a view is on the page. Nothing of it stays there. */
export function htmlOf(view: ReactElement): string {
  const { container, unmount } = render(view);
  const drawn = container.innerHTML;
  unmount();
  return drawn;
}
