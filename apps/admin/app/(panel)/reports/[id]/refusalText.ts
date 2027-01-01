/** A closed report is deleted after some time. */
export const refusalText = (code: string): string => (code === "not_found" ? "There is no such report any more." : `Refused by the server: ${code}.`);
