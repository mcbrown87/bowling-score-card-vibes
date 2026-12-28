export const leagueTimeZone = 'America/New_York';

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: leagueTimeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const offsetFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: leagueTimeZone,
  timeZoneName: 'longOffset'
});

export function leagueDay(timestamp: Date) {
  const parts = Object.fromEntries(dayFormatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return [parts.year.padStart(4, '0'), parts.month, parts.day].join('-');
}

export function leagueDayStart(calendarDate: Date, dayOffset = 0) {
  const date = new Date(calendarDate);
  date.setUTCDate(date.getUTCDate() + dayOffset);
  // UTC midnight is the previous evening in Eastern time. Its offset still
  // applies at Eastern midnight because DST transitions occur later.
  const offset = offsetFormatter.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value;
  if (!offset) throw new Error('Unable to determine the Eastern time offset.');
  return new Date(date.toISOString().replace('Z', offset.slice(3)));
}

const sessionDateFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatLeagueRange({ startDate, endDate }: { startDate: Date; endDate: Date | null }) {
  return endDate
    ? sessionDateFormatter.formatRange(startDate, endDate)
    : sessionDateFormatter.format(startDate) + ' onward';
}
