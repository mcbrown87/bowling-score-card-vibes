import { leagueDay, leagueDayStart } from './leagueDates';

describe('Eastern league dates', () => {
  it.each([
    ['2026-07-07T00:00:00Z', '2026-07-07T03:30:00Z', '2026-07-06'],
    ['2026-12-09T01:00:00Z', '2026-12-09T04:30:00Z', '2026-12-08']
  ])('keeps late-night uploads on their Eastern game day', (first, last, expected) => {
    expect(leagueDay(new Date(first))).toBe(expected);
    expect(leagueDay(new Date(last))).toBe(expected);
  });

  it.each([
    ['2026-03-08', '2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z'],
    ['2026-11-01', '2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z']
  ])('uses Eastern midnight on both sides of a DST transition', (day, start, next) => {
    expect(leagueDayStart(new Date(day)).toISOString()).toBe(start);
    expect(leagueDayStart(new Date(day), 1).toISOString()).toBe(next);
  });
});
