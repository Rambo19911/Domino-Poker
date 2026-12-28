import { SITE_URL } from "../site";

/** The link that makes a friend of who comes by it. */
export const ownLink = (code: string): string => new URL(`/i/${code}`, SITE_URL).href;
