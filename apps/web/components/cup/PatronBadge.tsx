import { PATRON_SEAL } from "../../lib/store/shopArt";
import { patronText } from "../../lib/store/texts";

/** The seal beside the name of who gave to the cup that is on, wherever that name stands. `localeCode`: as the app's labels carry it. */
export function PatronBadge({ localeCode }: { readonly localeCode: string }) {
  const name = patronText(localeCode);
  return <img className="patronBadge" src={PATRON_SEAL} alt={name} title={name} width={16} height={16} draggable={false} />;
}
