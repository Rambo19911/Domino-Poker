// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

describe("a dialog that came in the place of another", () => {
  const openSecond = (whileLeaving: () => void = () => undefined) => {
    const view = render(<Page open={false} />);
    button("way in").focus();
    view.rerender(<Page open />);
    whileLeaving();
    view.rerender(<Page open next />);
    view.rerender(<Page open={false} next />);
    expect(document.activeElement).toBe(button("second"));
    return view;
  };

  it("gives the focus back to the way into the first one", () => {
    openSecond().rerender(<Page open={false} />);
    expect(document.activeElement).toBe(button("way in"));
  });

  it("does so too when the first one, on its way out, had let go of the focus already", () => {
    const view = openSecond(() => {
      const leaving = screen.getByRole("dialog");
      leaving.inert = true;
      (document.activeElement as HTMLElement).blur();
    });
    view.rerender(<Page open={false} />);
    expect(document.activeElement).toBe(button("way in"));
  });

  it("takes nobody away from what they have gone to meanwhile", () => {
    const view = openSecond();
    const elsewhere = document.body.appendChild(document.createElement("button"));
    elsewhere.focus();
    view.rerender(<Page open={false} />);
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});

describe("a dialog that asks for the focus on one of its buttons", () => {
  const Asked = ({ open, react = false }: { readonly open: boolean; readonly react?: boolean }) => (
    <>
      <button type="button">way in</button>
      {open ? (
        <Dialog ariaLabelledBy="asked" className="">
          <button type="button">Cancel</button>
          <button type="button" {...(react ? { autoFocus: true } : { "data-autofocus": "" })}>Register</button>
        </Dialog>
      ) : null}
    </>
  );

  it.each([false, true])("has it there and not on the first, and gives it back to the way in (React's autoFocus: %s)", (react) => {
    const view = render(<Asked open={false} react={react} />);
    button("way in").focus();
    view.rerender(<Asked open react={react} />);
    expect(document.activeElement).toBe(button("Register"));
    view.rerender(<Asked open={false} react={react} />);
    expect(document.activeElement).toBe(button("way in"));
  });
});

describe("a dialog over another", () => {
  const tab = () => fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  const Card = ({ failed, onClose }: { readonly failed: boolean; readonly onClose?: () => void }) => (
    <>
      <Dialog ariaLabelledBy="bid" className="">
        <button type="button">bid 0</button>
      </Dialog>
      <Dialog ariaLabelledBy="card" className="" {...(onClose === undefined ? {} : { onEscape: onClose })}>
        <button type="button">Close</button>
        {failed ? <button type="button">Try again</button> : null}
      </Dialog>
    </>
  );

  it("keeps the Tab key to itself, so what came into it since is reached", () => {
    const view = render(<Card failed={false} />);
    view.rerender(<Card failed />);
    expect(document.activeElement).toBe(button("Close"));
    // Between its first and its last the browser moves the focus: no dialog may stop it or move it elsewhere.
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(button("Close"));
    button("Try again").focus();
    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(button("Close"));
  });

  it("gives the keys back to the one under it when it goes", () => {
    const closeUnder = vi.fn();
    const closeOver = vi.fn();
    const Two = ({ over }: { readonly over: boolean }) => (
      <>
        <Dialog ariaLabelledBy="under" className="" onEscape={closeUnder}><button type="button">under</button></Dialog>
        {over ? <Dialog ariaLabelledBy="over" className="" onEscape={closeOver}><button type="button">over</button></Dialog> : null}
      </>
    );
    const view = render(<Two over />);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect([closeUnder.mock.calls.length, closeOver.mock.calls.length]).toEqual([0, 1]);
    view.rerender(<Two over={false} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect([closeUnder.mock.calls.length, closeOver.mock.calls.length]).toEqual([1, 1]);
  });
});

it("a dialog's first focus passes by what the keyboard does not stop at, such as a closed tab", () => {
  render(
    <Dialog ariaLabelledBy="tabs" className="">
      <button type="button" tabIndex={-1}>closed tab</button>
      <button type="button">open tab</button>
      <button type="button">last</button>
    </Dialog>
  );
  expect(document.activeElement).toBe(button("open tab"));
  fireEvent.keyDown(button("open tab"), { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(button("last"));
});
