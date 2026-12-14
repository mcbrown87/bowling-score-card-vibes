import { useEffect, useState } from 'react';
import { getEstimateEnd } from '@/utils/estimateTiming';
import type { EstimateProgress } from '@/types/stored-image';

export function EstimateStatus({ progress }: { progress?: EstimateProgress | null }) {
  const [now, setNow] = useState(Date.now);
  const end = getEstimateEnd(progress);
  const remaining = end === null ? null : Math.max(0, Math.ceil((end - now) / 1000));

  useEffect(() => {
    if (end === null || remaining === 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [end, now, remaining]);

  if (progress && !progress.startedAt) return <>Waiting in the queue for AI scoring.</>;
  if (remaining === null || end === null || !progress?.expectedDurationMs) {
    return <>AI scoring is in progress. This view updates automatically.</>;
  }

  const percent = Math.min(99, Math.max(0,
    Math.floor((1 - (end - now) / progress.expectedDurationMs) * 100)
  ));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const time = minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;

  return (
    <>
      <div>
        {remaining > 0
          ? <>AI scoring is in progress. About <strong>{time}</strong> left.</>
          : 'AI scoring is taking longer than usual. Still working.'}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
        <progress
          aria-label="Estimated scoring progress"
          value={percent}
          max={100}
          style={{ flex: 1, minWidth: 0, height: '8px', accentColor: '#60a5fa' }}
        />
        <span aria-hidden="true">{percent}%</span>
      </div>
    </>
  );
}
