// Everything is in UTC, the same as the dates in the database.

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export const longDate = (date: Date) =>
  date.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

export const shortDate = (date: Date) =>
  date.toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });

export function monthsAgo(months: number): string {
  const date = new Date();
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() - months);
  // Feb 31 rolls over into March, so step back to the last day of the month we wanted.
  if (date.getUTCDate() !== day) date.setUTCDate(0);
  return isoDay(date);
}
