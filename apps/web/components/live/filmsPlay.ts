import { picturesMove } from "../../lib/live/clips";

const PHONE = "(max-width: 820px), (max-height: 500px)";

/** However it is held. */
export const isPhoneEitherWay = (): boolean => window.matchMedia(PHONE).matches;

/** Films are shown here: pictures move, and it is no phone. */
export const filmsPlay = (): boolean => picturesMove() && !isPhoneEitherWay();
