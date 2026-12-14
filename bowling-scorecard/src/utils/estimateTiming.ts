import type { EstimateProgress } from '@/types/stored-image';

export function getEstimateEnd(progress?: EstimateProgress | null) {
  if (!progress?.startedAt || !progress.expectedDurationMs || progress.expectedDurationMs < 0) {
    return null;
  }
  const end = Date.parse(progress.startedAt) + progress.expectedDurationMs;
  return Number.isFinite(end) ? end : null;
}

export function getEstimatePollDelay(
  pending: (EstimateProgress | null | undefined)[],
  now = Date.now()
) {
  return pending.reduce((delay, progress) => {
    const end = getEstimateEnd(progress);
    if (end === null || end < now - 15_000) return Math.min(delay, 4000);
    if (end <= now + 15_000) return Math.min(delay, 2000);
    return Math.min(delay, Math.max(2000, end - now - 15_000));
  }, 10_000);
}
