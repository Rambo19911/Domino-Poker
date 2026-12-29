// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { filmsPlay, isPhoneEitherWay } from "../../components/live/filmsPlay";

const { innerWidth, innerHeight } = window;
const { happyDOM } = window as unknown as { readonly happyDOM: { setViewport(size: { readonly width: number; readonly height: number }): void } };

beforeEach(() => {
  // happy-dom takes a comma for "and"; a browser takes it for "or".
  const ofOne = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.split(",").some((one) => ofOne(one).matches) }) as MediaQueryList);
});
afterEach(() => {
  vi.restoreAllMocks();
  happyDOM.setViewport({ width: innerWidth, height: innerHeight });
});

it.each([
  { width: 390, height: 844, isPhone: true },
  { width: 844, height: 390, isPhone: true },
  { width: 1_366, height: 768, isPhone: false }
])("a screen of $width x $height is a phone: $isPhone; there no film plays", ({ isPhone, ...size }) => {
  happyDOM.setViewport(size);
  expect([isPhoneEitherWay(), filmsPlay()]).toEqual([isPhone, !isPhone]);
});
