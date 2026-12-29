import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResendEmailSender } from "../../src/auth/EmailSender.js";

const post = vi.fn<typeof fetch>();
const sender = new ResendEmailSender("key-1", "no-reply@example.com");

beforeEach(() => {
  post.mockReset().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", post);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mails: readonly (readonly [string, () => Promise<void>, Record<string, unknown>])[] = [
  ["a password reset", () => sender.sendPasswordReset("a@x.lv", "https://reset", "en"), { subject: "Domino Poker — password reset", text: expect.stringContaining("https://reset") }],
  ["a contact message", () => sender.sendContactMessage("a@x.lv", "b@y.lv", "hello", "en"), { subject: "Domino Poker — new contact message", reply_to: "b@y.lv", text: expect.stringContaining("hello") }],
  ["an admin's code", () => sender.sendAdminLoginCode("a@x.lv", "123456"), { subject: "Domino Poker Admin — login code", text: expect.stringContaining("123456") }],
  ["a ban", () => sender.sendBanNotice("a@x.lv", "spam", "7 days", "en"), { subject: "Domino Poker — account ban", text: expect.stringContaining("Reason: spam") }],
  ["a notice to the admin", () => sender.sendAdminNotice("a@x.lv", "Update failed", "why"), { subject: "Update failed", text: "why" }],
  ["a word to the leader of a team", () => sender.sendLeaderMail("a@x.lv", { subject: "Your team", text: "Hello" }), { subject: "Your team", text: "Hello" }]
];

describe("ResendEmailSender", () => {
  it.each(mails)("%s goes to Resend with the key and the sender's address", async (_name, send, mail) => {
    await send();

    const [url, request] = post.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(request).toMatchObject({ method: "POST", headers: { Authorization: "Bearer key-1", "Content-Type": "application/json" } });
    expect(JSON.parse(request!.body as string)).toEqual({ from: "no-reply@example.com", to: "a@x.lv", ...mail });
  });

  it.each(mails)("%s that Resend refuses is a failure, with a short reason", async (_name, send) => {
    post.mockResolvedValue(new Response("x".repeat(500), { status: 422 }));
    await expect(send()).rejects.toThrow(`Resend API error 422: ${"x".repeat(200)}`);
  });

  it.each(mails)("%s does not wait for a service that never answers", async (_name, send) => {
    const limits: number[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      limits.push(ms);
      return AbortSignal.abort(new DOMException("too late", "TimeoutError"));
    });
    post.mockImplementation((_url, request) => new Promise((resolve, reject) => (request?.signal?.aborted ? reject(request.signal.reason as Error) : setTimeout(() => resolve(new Response("{}")), 50))));
    await expect(send()).rejects.toMatchObject({ name: "TimeoutError" });
    // Shorter than the server has to stop in.
    expect(limits).toEqual([8_000]);
  });
});
