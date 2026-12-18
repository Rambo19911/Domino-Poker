// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CupLastOutcome } from "../../components/cup/CupOverview";
import { cupTexts } from "../../lib/cup/texts";

const t = cupTexts("en");

afterEach(cleanup);

describe("CupLastOutcome: the place kept for the last cup's outcome", () => {
  it("draws nothing while the server sends none", () => {
    const { container } = render(<CupLastOutcome outcome={null} t={t} locale="en" />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the champion, and the viewer's own place and prize", () => {
    render(<CupLastOutcome outcome={{ week: 50, champion: "domino_wolf", myPlace: 3, myPrize: 96_000 }} t={t} locale="en" />);
    expect(screen.getByRole("region", { name: /Last cup/u }).textContent).toContain("Week 50");
    expect(screen.getByText("domino_wolf")).toBeTruthy();
    expect(screen.getByText("Your place").nextElementSibling?.textContent).toBe("3");
    expect(screen.getByText("Your prize").nextElementSibling?.textContent).toBe("96,000");
  });

  it("leaves out the place and the prize of a viewer who was not in the final", () => {
    render(<CupLastOutcome outcome={{ week: null, champion: "domino_wolf", myPlace: null, myPrize: null }} t={t} locale="en" />);
    expect(screen.getByText("domino_wolf")).toBeTruthy();
    expect(screen.queryByText("Your place")).toBeNull();
    expect(screen.queryByText("Your prize")).toBeNull();
    expect(screen.queryByText(/Week/u)).toBeNull();
  });
});
