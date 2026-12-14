import { getEstimatePollDelay } from './estimateTiming';

const now = Date.parse('2026-12-14T12:00:00Z');

const finishingIn = (remainingMs: number) => ({
  startedAt: new Date(now + remainingMs - 90_000).toISOString(),
  expectedDurationMs: 90_000
});

it.each([
  ['queued', [{ startedAt: null, expectedDurationMs: null }], 4000],
  ['unknown duration', [{ startedAt: new Date(now).toISOString(), expectedDurationMs: null }], 4000],
  ['early in the estimate', [finishingIn(60_000)], 10_000],
  ['approaching the faster polling window', [finishingIn(20_000)], 5000],
  ['near completion', [finishingIn(10_000)], 2000],
  ['recently overdue', [finishingIn(-10_000)], 2000],
  ['well overdue', [finishingIn(-20_000)], 4000],
  ['multiple estimates', [finishingIn(60_000), finishingIn(2500)], 2000]
] as const)('polls at the expected rate when %s', (_state, pending, delay) => {
  expect(getEstimatePollDelay([...pending], now)).toBe(delay);
});
