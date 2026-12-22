// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "../components/Dialog";

/** Where the focus is after a dialog has gone. */

function Page({ open, next = false }: { readonly open: boolean; readonly next?: boolean }) {
  return (
    <>
      <button type="button">way in</button>
      {open ? (
        <Dialog ariaLabelledBy="one" className="">
          <button type="button">first</button>
        </Dialog>
      ) : null}
      {next ? (
        <Dialog ariaLabelledBy="two" className="">
          <button type="button">second</button>
        </Dialog>
      ) : null}
    </>
  );
}
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a dialog that goes", () => {
  it("gives the focus back to the way in", () => {
    const view = render(<Page open={false} />);
    button("way in").focus();
    view.rerender(<Page open />);
    expect(document.activeElement).toBe(button("first"));
    view.rerender(<Page open={false} />);
    expect(document.activeElement).toBe(button("way in"));
  });

  it("leaves it to the dialog that came in its place while it was still leaving", () => {
    const view = render(<Page open={false} />);
    button("way in").focus();
    view.rerender(<Page open />);
    view.rerender(<Page open next />);
    expect(document.activeElement).toBe(button("second"));
    view.rerender(<Page open={false} next />);
    expect(document.activeElement).toBe(button("second"));
  });
});
