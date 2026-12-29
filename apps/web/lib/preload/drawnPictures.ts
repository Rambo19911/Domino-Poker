import { drawnTheme, isSoldTheme } from "../theme";

/** Where the stylesheet names pictures that no code knows: the tables of each theme (`tokens.css`), and what is engraved on tiles (`tiles.css`). */
const DRAWN: readonly { readonly className: string; readonly vault?: string; readonly variable: string }[] = [
  { className: "gameShell spRoomBg", variable: "--bg-sp-room" },
  { className: "gameShell mpRoomBg", variable: "--bg-mp-room" },
  { className: "mpLobby", variable: "--bg-mp-lobby" },
  ...["1", "2", "3"].map((vault) => ({ className: "", vault, variable: "--v-art" }))
];

/** The first picture in a value of the stylesheet. */
const pictureIn = (value: string): string | readonly [] => /url\(["']?([^"')]+)["']?\)/u.exec(value)?.[1] ?? [];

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
    return pictureIn(drawn);
  });
}

/** The hall of Teams in the look that is on, or the stand alone in one that is all colour; and the mask that colours its marble. */
export function hallPictures(): readonly string[] {
  const layer = document.createElement("div");
  layer.className = "teamsLayer";
  layer.dataset.ground = isSoldTheme(drawnTheme()) ? "lobby" : "hall";
  layer.hidden = true;
  const hall = document.createElement("div");
  hall.className = "tmHall";
  layer.append(hall);
  document.body.append(layer);
  const drawn = [getComputedStyle(layer).getPropertyValue("--tm-hall"), getComputedStyle(hall, "::after").getPropertyValue("mask-image")];
  layer.remove();
  return drawn.flatMap(pictureIn);
}
