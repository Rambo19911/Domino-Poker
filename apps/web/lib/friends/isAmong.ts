import type { social } from "@domino-poker/shared";

export const isAmong = (list: readonly social.Person[], { u }: social.Person): boolean => list.some((one) => one.u === u);
