// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorScreen } from "../components/ErrorScreen";

describe("ErrorScreen (what the player sees when rendering crashes)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("explains the failure, offers a retry, and reports the error to the server", () => {
    const reset = vi.fn();
    render(<ErrorScreen error={new Error("render exploded")} reset={reset} />);

    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Reload the page" })).toBeDefined();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith("/stats/client-error")).toBe(true);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toMatchObject({ kind: "render", message: "render exploded" });
  });
});
