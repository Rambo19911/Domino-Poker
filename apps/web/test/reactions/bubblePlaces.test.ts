import { describe, expect, it } from "vitest";

import { phonePlaces, stackRects, type Rect } from "../../lib/classic/tableLayout";
import { classicPhoneBubbles, fivesPhoneBubbles, type BubblePlaces } from "../../lib/reactions/bubblePlaces";
import { classicPhoneButton } from "../../lib/reactions/buttonPlaces";

const own = ({ size, at }: BubblePlaces): Rect => ({ ...at[0], w: size, h: size });
const meet = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("the player's own reaction on a phone at a table of All Fives", () => {
  it.each([
    [390, 844],
    [320, 568],
    [430, 932]
  ])("covers neither the sum of the ends, nor the avatar, nor the tiles open beside it at a round's end, and is on the screen: %i x %i", (width, height) => {
    const places = phonePlaces(width, height);
    const { me, pill } = places;
    const bubble = own(fivesPhoneBubbles(places));
    // From the screen's edge to the reactions' button, from under "Your turn" down (`EndsSum`).
    const sum = { x: 0, y: pill.y + pill.h, w: classicPhoneButton(places).x, h: height };
    for (const taken of [sum, me, ...stackRects(places.myOpen, 7)]) expect(meet(bubble, taken)).toBe(false);
    expect(bubble.x + bubble.w).toBeLessThanOrEqual(width);
    expect(bubble.y + bubble.h).toBeLessThanOrEqual(height);
    expect(meet(own(classicPhoneBubbles(places)), sum)).toBe(true);
  });
});
