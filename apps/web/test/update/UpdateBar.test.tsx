// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UpdateBar } from "../../components/UpdateBar";
import type { Stage } from "../../lib/update/watch";

afterEach(cleanup);

const button = () => screen.queryByRole("button", { name: "What's new" });

describe("the update's bar and what's new", () => {
  it("offers what the update brought once it is done, where that can be shown", () => {
    const open = vi.fn();
    render(<UpdateBar stage={{ kind: "updated", version: "8.5" }} locale="en" onWhatsNew={open} />);
    expect(screen.getByRole("status").textContent).toBe("Updated to 8.5");
    fireEvent.click(button()!);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("does not offer it over a game, nor before the update is done", () => {
    render(<UpdateBar stage={{ kind: "updated", version: "8.5" }} locale="en" onWhatsNew={null} />);
    expect(button()).toBeNull();
    const before: Stage[] = [{ kind: "none" }, { kind: "updating" }, { kind: "countdown", version: "8.5", deadline: Date.now() + 60_000 }];
    for (const stage of before) {
      cleanup();
      render(<UpdateBar stage={stage} locale="en" onWhatsNew={vi.fn()} />);
      expect(button(), stage.kind).toBeNull();
    }
  });
});
