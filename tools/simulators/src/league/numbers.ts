export const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
export const mean = (values: readonly number[]): number => sum(values) / values.length;

/** The standard deviation: how far one value lies from the mean, as a rule. */
export function swingOf(values: readonly number[]): number {
  const middle = mean(values);
  return Math.sqrt(sum(values.map((value) => (value - middle) ** 2)) / (values.length - 1));
}

/** The standard error of the mean. */
export const errorOf = (values: readonly number[]): number => swingOf(values) / Math.sqrt(values.length);

/** The value that half of them do not pass. */
export function median(values: readonly number[]): number {
  return [...values].sort((one, other) => one - other)[Math.ceil(values.length / 2) - 1]!;
}
