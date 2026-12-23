/** Where the stylesheet names pictures that no code knows: the tables of each theme (`tokens.css`), and what is engraved on tiles (`tiles.css`). */
const DRAWN: readonly { readonly className: string; readonly vault?: string; readonly variable: string }[] = [
  { className: "gameShell spRoomBg", variable: "--bg-sp-room" },
  { className: "gameShell mpRoomBg", variable: "--bg-mp-room" },
  { className: "mpLobby", variable: "--bg-mp-lobby" },
  ...["1", "2", "3"].map((vault) => ({ className: "", vault, variable: "--v-art" }))
];

/** The addresses the stylesheet would draw now: of the theme that is on, and its still picture where the device is slow. */
export function drawnPictures(): readonly string[] {
  return DRAWN.flatMap(({ className, vault, variable }) => {
    const place = document.createElement("div");
    place.className = className;
    if (vault !== undefined) place.dataset.vault = vault;
    place.hidden = true;
    document.body.append(place);
    const drawn = getComputedStyle(place).getPropertyValue(variable);
    place.remove();
    return /url\(["']?([^"')]+)["']?\)/u.exec(drawn)?.[1] ?? [];
  });
}
