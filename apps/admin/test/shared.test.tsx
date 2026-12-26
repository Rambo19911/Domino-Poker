import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AuditTable } from "../app/(panel)/audit/AuditTable";
import { BansTable } from "../app/(panel)/bans/BansTable";
import { DayBars } from "../app/(panel)/DayBars";
import { StackTable } from "../app/(panel)/StackTable";

/** The rows of the markup: each cell with the label it has on a phone. */
const rows = (html: string) =>
  [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gu)].map((row) => [...row[1]!.matchAll(/<td data-label="(.*?)"[^>]*>(.*?)<\/td>/gu)].map(([, label, text]) => [label, text!.replace(/<[^>]+>/gu, "")])).filter((row) => row.length > 0);

describe("a table that is stacked on a phone", () => {
  it("names each cell by its column, and shows what belongs under a row", () => {
    const html = renderToStaticMarkup(
      <StackTable
        columns={[
          { label: "Name", cell: (row: { name: string; age: number }) => row.name },
          { label: "Age", cell: (row) => row.age }
        ]}
        rows={[{ name: "Ann", age: 30 }]}
        keyOf={(row) => row.name}
        under={(row) => `more of ${row.name}`}
      />
    );
    expect(rows(html)).toEqual([[["Name", "Ann"], ["Age", "30"]]]);
    expect(html).toContain("more of Ann");
  });
});

describe("the audit log and the bans", () => {
  const entry = { id: "e1", action: "player.coins.adjust", targetType: "player", targetId: "u1", summary: "+100", createdAt: 0 };

  it("name the player, with a link to the page", () => {
    const html = renderToStaticMarkup(<AuditTable entries={[{ ...entry, targetName: "Ann" }]} />);
    expect(html).toMatch(/<a href="\/players\/u1">Ann<\/a>/u);
    expect(html).not.toContain(">u1<");
    const ban = { id: "b1", userId: "u1", username: "Ann", reason: "x", kind: "permanent" as const, durationLabel: "Permanent", createdAt: 0, createdBy: "admin" };
    expect(renderToStaticMarkup(<BansTable bans={[ban]} now={1} onRevoke={() => undefined} />)).toMatch(/<a href="\/players\/u1">Ann<\/a>/u);
  });

  it("show the id of an account that is gone, without a link, and an address as it is", () => {
    const html = renderToStaticMarkup(<AuditTable entries={[entry, { ...entry, id: "e2", targetType: "ip", targetId: "203.0.113.7" }, { id: "e3", action: "admin.login", summary: "in", createdAt: 0 }]} />);
    expect(rows(html).map((cells) => cells.find(([label]) => label === "Target")![1])).toEqual(["player u1", "ip 203.0.113.7", "—"]);
    expect(html).not.toContain("<a ");
  });

  it("offer to end only a ban that holds", () => {
    const ban = { id: "b1", ip: "203.0.113.7", reason: "x", kind: "temporary" as const, durationLabel: "7 days", createdAt: 0, createdBy: "admin" };
    const html = renderToStaticMarkup(<BansTable bans={[{ ...ban, expiresAt: 100 }, { ...ban, id: "b2", expiresAt: 10 }, { ...ban, id: "b3", expiresAt: 100, revokedAt: 5 }]} now={50} onRevoke={() => undefined} />);
    expect(rows(html).map((cells) => cells.find(([label]) => label === "Status")![1])).toEqual(["active", "expired", "revoked"]);
    expect(html.match(/Revoke</gu)).toHaveLength(1);
  });
});

describe("the bars of days", () => {
  it("are as high as their part of the highest, and are said in words", () => {
    const html = renderToStaticMarkup(<DayBars label="Visits by day" days={[{ day: "2026-12-25", value: 5 }, { day: "2026-12-26", value: 20 }]} />);
    expect([...html.matchAll(/height:(\d+)%/gu)].map(([, height]) => Number(height))).toEqual([25, 100]);
    expect(html).toContain('aria-label="Visits by day: 25 in 2 days, most on 2026-12-26 (20)"');
  });

  it("stand at zero when there is nothing", () => {
    expect(renderToStaticMarkup(<DayBars label="Visits by day" days={[{ day: "2026-12-26", value: 0 }]} />)).toContain("height:0%");
  });
});
