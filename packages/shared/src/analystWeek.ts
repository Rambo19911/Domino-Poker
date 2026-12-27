/** The numbers of the Analyst's weekly ranking. */
export const ANALYST_CONFIG = {
  /** Fewer judged rounds in a week have no place in the table. */
  leastRounds: 35,
  /** So many rounds as everybody plays them on average are added to one's own, so that a short lucky week does not win. */
  pullRounds: 20
} as const;
