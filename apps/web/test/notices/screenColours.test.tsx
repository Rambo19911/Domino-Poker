// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { SCREEN_COLOURS, useScreenColours } from "../../lib/notices/useScreenColours";

/** What stands beside the screens (the update's bar, a friend's call, the notices, a question of the shell) has the colours of the screen under it. */

const settle = (): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve))));

function Page({ screen }: { readonly screen: string }) {
  useScreenColours();
  return <main key={screen} className={screen} />;
}
/** The page as it is: its screen lies right in `<body>`. */
const page = (screen: string) => render(<Page screen={screen} />, { container: document.body });
const beside = (name: string): string => getComputedStyle(document.body).getPropertyValue(name).trim();

const sheet = document.head.appendChild(document.createElement("style"));
sheet.textContent = `
  .lobbyShell { --primary: green; --surface: darkgreen }
  .mpLobby { --primary: violet; --surface: indigo }
  [data-theme="winter"] .mpLobby { --primary: skyblue }
`;
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
});

it("are those of the screen, of the next one, and of another look", async () => {
  const { rerender } = page("lobbyShell");
  expect([beside("--primary"), beside("--surface")]).toEqual(["green", "darkgreen"]);
  rerender(<Page screen="mpLobby" />);
  await settle();
  expect([beside("--primary"), beside("--surface")]).toEqual(["violet", "indigo"]);
  document.documentElement.dataset.theme = "winter";
  await settle();
  expect([beside("--primary"), beside("--surface")]).toEqual(["skyblue", "indigo"]);
});

it("are said by every screen in every look: one that left a colour out would have that of the screen before it", () => {
  const styles = join(import.meta.dirname, "../../styles");
  const css = ["tokens.css", ...readdirSync(join(styles, "seasons")).filter((file) => file !== "every.css").map((file) => `seasons/${file}`)].map((file) => readFileSync(join(styles, file), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "")).join("\n");
  const blocks = [...css.matchAll(/([^{};]+)\{([^{}]*--primary:[^{}]*)\}/gu)].map(([, selectors, body]) => ({ selectors: selectors!.split(",").map((one) => one.trim()), body: body! }));
  const looks = [...new Set([...css.matchAll(/\[data-theme="(\w[\w-]*)"\]/gu)].map(([, look]) => look!))];
  expect(looks.length).toBe(11);
  const screens = [".lobbyShell", ".mpLobby", ".gameShell.spRoomBg", ".gameShell.mpRoomBg"];
  const said = (selector: string): readonly string[] => blocks.filter(({ selectors }) => selectors.includes(selector)).flatMap(({ body }) => [...body.matchAll(/(--[\w-]+)\s*:/gu)].map(([, name]) => name!));
  // No colour that all of them have is left behind.
  expect(said(".lobbyShell").filter((name) => screens.every((screen) => said(screen).includes(name))).sort()).toEqual([...SCREEN_COLOURS].sort());
  for (const look of ["", ...looks.map((one) => `[data-theme="${one}"] `)])
    for (const screen of screens) expect(SCREEN_COLOURS.filter((name) => !said(`${look}${screen}`).includes(name)), `${look}${screen}`).toEqual([]);
});
