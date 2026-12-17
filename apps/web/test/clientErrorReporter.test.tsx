// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import {
  buildClientErrorReport,
  createClientErrorReporter,
  installClientErrorReporting,
  type ClientErrorReport
} from "../lib/errors/clientErrorReporter";

const context = { path: "/", version: "7.6" };

describe("buildClientErrorReport", () => {
  it("takes message and stack from an Error", () => {
    const error = new TypeError("tiles is undefined");
    expect(buildClientErrorReport("error", error, context)).toEqual({
      kind: "error",
      message: "tiles is undefined",
      stack: error.stack,
      path: "/",
      version: "7.6"
    });
  });

  it("describes non-Error reasons without a stack", () => {
    expect(buildClientErrorReport("unhandledrejection", "plain text", context)).toMatchObject({
      message: "plain text"
    });
    expect(buildClientErrorReport("unhandledrejection", { code: 7 }, context).message).toBe('{"code":7}');
    expect(buildClientErrorReport("unhandledrejection", undefined, context).message).toBe("Unknown error");
    expect(buildClientErrorReport("error", "", context).message).toBe("Unknown error");
    expect(buildClientErrorReport("error", "x", context)).not.toHaveProperty("stack");
  });

  it("keeps the report inside what the server accepts", () => {
    const error = new Error("m".repeat(900));
    error.stack = "s".repeat(9000);
    const report = buildClientErrorReport("render", error, { path: "/" + "p".repeat(400), version: "7.6" });
    expect(report.message).toHaveLength(500);
    expect(report.stack).toHaveLength(4000);
    expect(report.path).toHaveLength(200);
  });

  it("never sends the query string or hash of the page", () => {
    const report = buildClientErrorReport("error", "x", { path: "/en/rules?token=secret#frag" });
    expect(report.path).toBe("/en/rules");
    expect(report).not.toHaveProperty("version");
  });
});

describe("createClientErrorReporter", () => {
  function setup(limit?: number) {
    const sent: ClientErrorReport[] = [];
    const report = createClientErrorReporter({
      send: (entry) => sent.push(entry),
      context: () => context,
      ...(limit === undefined ? {} : { limit })
    });
    return { sent, report };
  }

  it("sends each distinct error once", () => {
    const { sent, report } = setup();
    report("error", new Error("a"));
    report("error", new Error("a"));
    report("error", new Error("b"));
    expect(sent.map((entry) => entry.message)).toEqual(["a", "b"]);
  });

  it("stops after the per-page limit, so an error loop cannot flood the server", () => {
    const { sent, report } = setup(3);
    for (let i = 0; i < 10; i += 1) report("error", new Error(`e${i}`));
    expect(sent).toHaveLength(3);
  });

  it("never throws, even when sending fails", () => {
    const report = createClientErrorReporter({
      send: () => {
        throw new Error("network down");
      },
      context: () => context
    });
    expect(() => report("error", new Error("a"))).not.toThrow();
  });
});

describe("installClientErrorReporting", () => {
  it("reports uncaught errors and unhandled rejections until uninstalled", () => {
    const seen: [string, unknown][] = [];
    const uninstall = installClientErrorReporting(window, (kind, reason) => seen.push([kind, reason]));
    const error = new Error("boom");

    window.dispatchEvent(new ErrorEvent("error", { error, message: "boom" }));
    window.dispatchEvent(new ErrorEvent("error", { message: "Script error." }));
    const rejection = new Event("unhandledrejection") as Event & { reason?: unknown };
    rejection.reason = "rejected";
    window.dispatchEvent(rejection);

    expect(seen).toEqual([
      ["error", error],
      ["error", "Script error."],
      ["unhandledrejection", "rejected"]
    ]);

    uninstall();
    window.dispatchEvent(new ErrorEvent("error", { error, message: "boom" }));
    expect(seen).toHaveLength(3);
  });
});
